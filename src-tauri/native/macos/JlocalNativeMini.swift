// JlocalMusic macOS 原生 Mini 播放器（SwiftUI）
//
// 阶段 2：透明无边框面板 + 可缩放（240–800）/ 位置与尺寸记忆 + 专辑封面 +
// 悬停歌名/歌手/完整标题提示 + 播放模式/上一首/播放暂停/下一首/喜欢 +
// 进度线（点击/拖动 seek）+ 三行歌词 + 正在播放列表 + 右键复用前端菜单 +
// 双击退出 + 原生快捷键 + 原生过渡动画。
//
// 所有业务状态由前端/Rust 推送（JSON 快照 + 轻量进度更新）；Swift 侧只负责
// 原生展示、窗口交互与回传操作意图，不维护第二套播放状态。
// 通过 C ABI 由 Rust `native_mini.rs` 调用，必须保证导出函数在主线程执行。

import AppKit
import SwiftUI
import Foundation

public typealias JlocalActionCallback = @convention(c) (UnsafePointer<CChar>?) -> Void

private let kMiniDefaultSide: CGFloat = 320
private let kMiniMinSide: CGFloat = 240
private let kMiniMaxSide: CGFloat = 800
private let kMiniCornerRadius: CGFloat = 18
private let kMiniQueuePanelHeight: CGFloat = 260
private let kMiniQueueGap: CGFloat = 8
private let kMiniQueueExtent: CGFloat = kMiniQueuePanelHeight + kMiniQueueGap
private let kMiniExitHintDelay: TimeInterval = 2.5
private let kMiniTitleTipDelay: TimeInterval = 0.3

private let kSideDefaultsKey = "jlocal.nativeMini.side"
private let kPositionXDefaultsKey = "jlocal.nativeMini.positionX"
private let kPositionTopDefaultsKey = "jlocal.nativeMini.positionTop"

private func miniLog(_ message: String) {
    NSLog("[native-mini] %@", message)
}

private struct MiniQueueItem: Decodable {
    let title: String
    let artist: String?
}

private struct MiniSnapshot: Decodable {
    let title: String?
    let artist: String?
    let isPlaying: Bool?
    let coverDataUrl: String?
    let accentColor: String?
    let isLiked: Bool?
    let playMode: String?
    let showLyrics: Bool?
    let lyrics: [String]?
    let activeLyricIndex: Int?
    let hasLyrics: Bool?
    let showQueue: Bool?
    let queue: [MiniQueueItem]?
    let queueIndex: Int?
    let duration: Double?
}

private extension Color {
    init?(hex: String?) {
        guard let hex else { return nil }
        let cleaned = hex.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "#", with: "")
        guard cleaned.count == 6 || cleaned.count == 8,
              let value = UInt64(cleaned, radix: 16) else { return nil }
        let r, g, b, a: Double
        if cleaned.count == 8 {
            r = Double((value >> 24) & 0xFF) / 255.0
            g = Double((value >> 16) & 0xFF) / 255.0
            b = Double((value >> 8) & 0xFF) / 255.0
            a = Double(value & 0xFF) / 255.0
        } else {
            r = Double((value >> 16) & 0xFF) / 255.0
            g = Double((value >> 8) & 0xFF) / 255.0
            b = Double(value & 0xFF) / 255.0
            a = 1.0
        }
        self.init(.sRGB, red: r, green: g, blue: b, opacity: a)
    }
}

private final class NativeMiniModel: ObservableObject {
    @Published var title: String = "未在播放"
    @Published var artist: String = ""
    @Published var isPlaying: Bool = false
    @Published var coverImage: NSImage?
    @Published var accentColor: Color = Color(red: 0.27, green: 0.52, blue: 0.98)
    @Published var isLiked: Bool = false
    @Published var playMode: String = "list"
    @Published var showLyrics: Bool = false
    @Published var lyrics: [String] = []
    @Published var activeLyricIndex: Int = -1
    @Published var hasLyrics: Bool = false
    @Published var showQueue: Bool = false
    @Published var queue: [MiniQueueItem] = []
    @Published var queueIndex: Int = -1
    @Published var duration: Double = 0
    @Published var position: Double = 0
    @Published var side: CGFloat = kMiniDefaultSide

    private var lastCoverDataUrl: String?
    private var hasAppliedCover = false

    var totalHeight: CGFloat {
        side + (showQueue ? kMiniQueueExtent : 0)
    }

    var progressFraction: Double {
        guard duration > 0, duration.isFinite, position.isFinite else { return 0 }
        return min(1, max(0, position / duration))
    }

    func apply(_ snapshot: MiniSnapshot) {
        let nextTitle = snapshot.title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        title = nextTitle.isEmpty ? "未在播放" : nextTitle
        artist = snapshot.artist ?? ""
        isPlaying = snapshot.isPlaying ?? false
        if let parsed = Color(hex: snapshot.accentColor) {
            accentColor = parsed
        }
        isLiked = snapshot.isLiked ?? false
        playMode = snapshot.playMode ?? "list"
        showLyrics = snapshot.showLyrics ?? false
        lyrics = snapshot.lyrics ?? []
        activeLyricIndex = snapshot.activeLyricIndex ?? -1
        hasLyrics = snapshot.hasLyrics ?? !(lyrics.isEmpty)
        showQueue = snapshot.showQueue ?? false
        queue = snapshot.queue ?? []
        queueIndex = snapshot.queueIndex ?? -1
        if let nextDuration = snapshot.duration, nextDuration.isFinite, nextDuration >= 0 {
            if abs(duration - nextDuration) >= 0.05 || nextDuration == 0 {
                duration = nextDuration
            }
        }
        let nextCover = snapshot.coverDataUrl
        if !hasAppliedCover || nextCover != lastCoverDataUrl {
            hasAppliedCover = true
            lastCoverDataUrl = nextCover
            coverImage = Self.decodeCover(nextCover)
        }
    }

    func applyProgress(position nextPosition: Double, duration nextDuration: Double) {
        if nextDuration.isFinite, nextDuration >= 0,
           abs(duration - nextDuration) >= 0.05 || (nextDuration == 0 && duration != 0) {
            duration = nextDuration
        }
        if nextPosition.isFinite, nextPosition >= 0, abs(position - nextPosition) >= 0.01 {
            position = nextPosition
        }
    }

    func setSide(_ next: CGFloat) {
        let clamped = min(kMiniMaxSide, max(kMiniMinSide, next.rounded()))
        if abs(side - clamped) >= 0.5 {
            side = clamped
        }
    }

    private static func decodeCover(_ dataUrl: String?) -> NSImage? {
        guard let dataUrl, let comma = dataUrl.firstIndex(of: ",") else { return nil }
        let base64 = String(dataUrl[dataUrl.index(after: comma)...])
        guard let data = Data(base64Encoded: base64, options: [.ignoreUnknownCharacters]) else {
            return nil
        }
        return NSImage(data: data)
    }
}

private final class MiniUIState: ObservableObject {
    @Published var hovering = false
    @Published var showExitHint = false
    @Published var showFullTitleTip = false

    private var exitHintWorkItem: DispatchWorkItem?
    private var titleTipWorkItem: DispatchWorkItem?
    private var titleHovered = false

    func setHover(_ inside: Bool, delay: TimeInterval) {
        hovering = inside
        exitHintWorkItem?.cancel()
        exitHintWorkItem = nil
        if inside {
            let item = DispatchWorkItem { [weak self] in
                guard let self, self.hovering else { return }
                self.showExitHint = true
            }
            exitHintWorkItem = item
            DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: item)
        } else {
            showExitHint = false
            clearTitleTip()
        }
    }

    func setTitleHover(_ inside: Bool, truncated: Bool) {
        titleHovered = inside
        titleTipWorkItem?.cancel()
        titleTipWorkItem = nil
        if inside && truncated {
            scheduleTitleTip()
        } else {
            showFullTitleTip = false
        }
    }

    func refreshTitleTruncation(_ truncated: Bool) {
        titleTipWorkItem?.cancel()
        titleTipWorkItem = nil
        if titleHovered && truncated {
            if !showFullTitleTip {
                scheduleTitleTip()
            }
        } else {
            showFullTitleTip = false
        }
    }

    func reset() {
        hovering = false
        showExitHint = false
        titleHovered = false
        exitHintWorkItem?.cancel()
        exitHintWorkItem = nil
        clearTitleTip()
    }

    private func scheduleTitleTip() {
        let item = DispatchWorkItem { [weak self] in
            guard let self, self.hovering, self.titleHovered else { return }
            self.showFullTitleTip = true
        }
        titleTipWorkItem = item
        DispatchQueue.main.asyncAfter(deadline: .now() + kMiniTitleTipDelay, execute: item)
    }

    private func clearTitleTip() {
        titleHovered = false
        titleTipWorkItem?.cancel()
        titleTipWorkItem = nil
        showFullTitleTip = false
    }
}

private struct MiniActions {
    let onExit: () -> Void
    let onTogglePlay: () -> Void
    let onPlayPrev: () -> Void
    let onPlayNext: () -> Void
    let onCyclePlayMode: () -> Void
    let onToggleLike: () -> Void
    let onSeek: (Double) -> Void
    let onQueueSelect: (Int) -> Void
    let onHideQueue: () -> Void
    let onDragChanged: () -> Void
    let onDragEnded: () -> Void
    let onResizeChanged: (MiniResizeHandle) -> Void
    let onResizeEnded: () -> Void
}

private struct GlassCircle: ViewModifier {
    let size: CGFloat
    var activeColor: Color? = nil

    @ViewBuilder
    func body(content: Content) -> some View {
        if #available(macOS 26.0, *) {
            let glass: Glass = {
                if let activeColor {
                    return Glass.regular.tint(activeColor.opacity(0.30)).interactive()
                }
                return Glass.regular.interactive()
            }()
            content
                .frame(width: size, height: size)
                .glassEffect(glass, in: Circle())
                .contentShape(Circle())
        } else {
            content
                .frame(width: size, height: size)
                .background(
                    ZStack {
                        Circle().fill(.ultraThinMaterial)
                        if let activeColor {
                            Circle().fill(activeColor.opacity(0.30))
                        }
                    }
                )
                .overlay(
                    Circle()
                        .stroke(
                            LinearGradient(
                                colors: [Color.white.opacity(0.36), Color.white.opacity(0.08)],
                                startPoint: .top,
                                endPoint: .bottom
                            ),
                            lineWidth: 1
                        )
                )
                .shadow(color: Color.black.opacity(0.38), radius: 10, x: 0, y: 5)
                .contentShape(Circle())
        }
    }
}

/// macOS 26+ 使用系统原生 Liquid Glass；旧系统保留原有材质/描边/阴影实现。
private struct MiniGlassPanel: ViewModifier {
    let cornerRadius: CGFloat
    let fallbackFill: Color
    let usesMaterial: Bool
    let fallbackStroke: Color
    var fallbackShadowColor: Color? = nil
    var fallbackShadowRadius: CGFloat = 0
    var fallbackShadowY: CGFloat = 0

    @ViewBuilder
    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        if #available(macOS 26.0, *) {
            content.glassEffect(.regular, in: shape)
        } else {
            content
                .background(
                    ZStack {
                        if usesMaterial {
                            shape.fill(.ultraThinMaterial)
                        }
                        shape.fill(fallbackFill)
                    }
                )
                .overlay(shape.stroke(fallbackStroke, lineWidth: 1))
                .clipShape(shape)
                .shadow(color: fallbackShadowColor ?? .clear, radius: fallbackShadowRadius, x: 0, y: fallbackShadowY)
        }
    }
}

private enum MiniResizeHandle: String, CaseIterable {
    case n, s, e, w, ne, nw, se, sw

    var usesWest: Bool { rawValue.contains("w") }
    var usesNorth: Bool { rawValue.contains("n") }

    func cursor() -> NSCursor {
        switch self {
        case .n, .s:
            return .resizeUpDown
        case .e, .w:
            return .resizeLeftRight
        case .ne, .nw, .se, .sw:
            return .crosshair
        }
    }
}

private struct ResizeHandleView: View {
    let handle: MiniResizeHandle
    let onDrag: () -> Void
    let onEnd: () -> Void

    var body: some View {
        Rectangle()
            .fill(Color.white.opacity(0.001))
            .contentShape(Rectangle())
            .onHover { inside in
                if inside {
                    handle.cursor().set()
                } else {
                    NSCursor.arrow.set()
                }
            }
            .gesture(
                DragGesture(minimumDistance: 0, coordinateSpace: .global)
                    .onChanged { _ in onDrag() }
                    .onEnded { _ in onEnd() }
            )
    }
}

private struct ResizeHandlesOverlay: View {
    let side: CGFloat
    let onDrag: (MiniResizeHandle) -> Void
    let onEnd: () -> Void

    private var edgeSize: CGFloat { max(8, min(12, side * 0.03)) }
    private var cornerSize: CGFloat { max(12, min(16, side * 0.045)) }

    var body: some View {
        ZStack {
            handle(.n)
                .frame(width: max(0, side - cornerSize * 2), height: edgeSize)
                .position(x: side / 2, y: edgeSize / 2)
            handle(.s)
                .frame(width: max(0, side - cornerSize * 2), height: edgeSize)
                .position(x: side / 2, y: side - edgeSize / 2)
            handle(.w)
                .frame(width: edgeSize, height: max(0, side - cornerSize * 2))
                .position(x: edgeSize / 2, y: side / 2)
            handle(.e)
                .frame(width: edgeSize, height: max(0, side - cornerSize * 2))
                .position(x: side - edgeSize / 2, y: side / 2)
            handle(.nw)
                .frame(width: cornerSize, height: cornerSize)
                .position(x: cornerSize / 2, y: cornerSize / 2)
            handle(.ne)
                .frame(width: cornerSize, height: cornerSize)
                .position(x: side - cornerSize / 2, y: cornerSize / 2)
            handle(.sw)
                .frame(width: cornerSize, height: cornerSize)
                .position(x: cornerSize / 2, y: side - cornerSize / 2)
            handle(.se)
                .frame(width: cornerSize, height: cornerSize)
                .position(x: side - cornerSize / 2, y: side - cornerSize / 2)
        }
        .frame(width: side, height: side)
    }

    private func handle(_ handle: MiniResizeHandle) -> some View {
        ResizeHandleView(
            handle: handle,
            onDrag: { onDrag(handle) },
            onEnd: onEnd
        )
    }
}

private struct TitleHoverArea: View {
    @ObservedObject var model: NativeMiniModel
    @ObservedObject var ui: MiniUIState
    let onExit: () -> Void

    private var maxTextWidth: CGFloat {
        max(40, model.side - 60)
    }

    private var isTruncated: Bool {
        Self.measure(model.title, size: 12, weight: .semibold, maxWidth: maxTextWidth)
            || Self.measure(model.artist, size: 11, weight: .regular, maxWidth: maxTextWidth)
    }

    private static func measure(
        _ text: String,
        size: CGFloat,
        weight: NSFont.Weight,
        maxWidth: CGFloat
    ) -> Bool {
        guard !text.isEmpty else { return false }
        let font = NSFont.systemFont(ofSize: size, weight: weight)
        let width = (text as NSString).size(withAttributes: [.font: font]).width
        return width > maxWidth + 0.5
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(model.title)
                .font(.system(size: 12, weight: .semibold))
                .foregroundColor(.white)
                .lineLimit(1)
                .truncationMode(.tail)
            if !model.artist.isEmpty {
                Text(model.artist)
                    .font(.system(size: 11, weight: .regular))
                    .foregroundColor(Color.white.opacity(0.72))
                    .lineLimit(1)
                    .truncationMode(.tail)
            }
            if ui.showExitHint {
                Text("双击返回")
                    .font(.system(size: 10, weight: .medium))
                    .foregroundColor(Color.white.opacity(0.76))
                    .lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
        .onHover { inside in
            ui.setTitleHover(inside, truncated: isTruncated)
        }
        .onChange(of: isTruncated) { newValue in
            ui.refreshTitleTruncation(newValue)
        }
        .onTapGesture(count: 2) {
            onExit()
        }
        .accessibilityLabel("歌名与歌手")
    }
}

private struct MiniLyricsOverlay: View {
    let lines: [String]
    let activeIndex: Int
    let hasLyrics: Bool

    var body: some View {
        VStack(spacing: 4) {
            if !hasLyrics || lines.isEmpty {
                Text("暂无歌词")
                    .font(.system(size: 12, weight: .medium))
                    .foregroundColor(Color.white.opacity(0.92))
                    .lineLimit(1)
            } else {
                ForEach(Array(lines.enumerated()), id: \.offset) { index, line in
                    let active = index == activeIndex
                    Text(line)
                        .font(.system(size: active ? 12.5 : 11.5, weight: active ? .semibold : .medium))
                        .foregroundColor(active ? .white : Color.white.opacity(0.85))
                        .multilineTextAlignment(.center)
                        .lineLimit(2)
                        .fixedSize(horizontal: false, vertical: true)
                        .shadow(color: Color.black.opacity(0.98), radius: 4, x: 0, y: 1)
                        .shadow(color: Color.black.opacity(0.85), radius: 12, x: 0, y: 0)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .center)
        .padding(.horizontal, 16)
        .padding(.top, 56)
        .padding(.bottom, 14)
        .background(
            LinearGradient(
                colors: [
                    Color.clear,
                    Color.black.opacity(0.62),
                    Color.black.opacity(0.95)
                ],
                startPoint: .top,
                endPoint: .bottom
            )
        )
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
        .allowsHitTesting(false)
    }
}

private struct MiniProgressBarView: View {
    let fraction: Double
    let hovering: Bool
    let onSeek: (Double) -> Void

    var body: some View {
        GeometryReader { geo in
            let width = geo.size.width
            let usable = max(1, width - 24)
            ZStack(alignment: .bottomLeading) {
                Capsule()
                    .fill(Color.white.opacity(0.10))
                    .frame(width: usable, height: 3)
                Capsule()
                    .fill(Color.white.opacity(hovering ? 0.90 : 0.75))
                    .frame(width: usable * CGFloat(min(1, max(0, fraction))), height: 3)
            }
            .padding(.horizontal, 12)
            .padding(.bottom, 8)
            .frame(width: width, height: geo.size.height, alignment: .bottom)
            .contentShape(Rectangle())
            .opacity(hovering ? 1 : 0.4)
            .animation(.easeOut(duration: 0.2), value: hovering)
            .gesture(
                DragGesture(minimumDistance: 0, coordinateSpace: .local)
                    .onEnded { value in
                        let x = min(max(0, value.location.x - 12), usable)
                        onSeek(Double(x / usable))
                    }
            )
        }
        .frame(height: 16)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
    }
}

private struct MiniQueuePanelView: View {
    @ObservedObject var model: NativeMiniModel
    let onSelect: (Int) -> Void
    let onHide: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 6) {
                Image(systemName: "music.note.list")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundColor(Color.white.opacity(0.60))
                Text("正在播放列表")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundColor(Color.white.opacity(0.85))
                    .lineLimit(1)
                Text("\(model.queue.count) 首")
                    .font(.system(size: 10, weight: .medium))
                    .foregroundColor(Color.white.opacity(0.58))
                    .monospacedDigit()
                Spacer(minLength: 4)
                Button(action: onHide) {
                    Image(systemName: "xmark")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundColor(Color.white.opacity(0.65))
                        .frame(width: 24, height: 24)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .help("隐藏正在播放列表")
                .accessibilityLabel("隐藏正在播放列表")
            }
            .padding(.horizontal, 12)
            .frame(height: 36)

            ScrollViewReader { proxy in
                ScrollView(.vertical, showsIndicators: false) {
                    LazyVStack(alignment: .leading, spacing: 0) {
                        if model.queue.isEmpty {
                            Text("播放队列为空")
                                .font(.system(size: 11, weight: .regular))
                                .foregroundColor(Color.white.opacity(0.62))
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 20)
                        } else {
                            ForEach(Array(model.queue.enumerated()), id: \.offset) { index, item in
                                queueRow(index: index, item: item)
                                    .id(index)
                            }
                        }
                    }
                    .padding(.horizontal, 6)
                    .padding(.bottom, 8)
                }
                .onAppear {
                    scrollToCurrent(proxy, animated: false)
                }
                .onChange(of: model.queueIndex) { _ in
                    scrollToCurrent(proxy, animated: true)
                }
                .onChange(of: model.queue.count) { _ in
                    scrollToCurrent(proxy, animated: false)
                }
            }
        }
        .frame(width: model.side, height: kMiniQueuePanelHeight)
        .modifier(
            MiniGlassPanel(
                cornerRadius: 16,
                fallbackFill: Color.black.opacity(0.58),
                usesMaterial: true,
                fallbackStroke: Color.white.opacity(0.10)
            )
        )
    }

    private func artistLabel(_ item: MiniQueueItem) -> String {
        let value = item.artist?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return value.isEmpty ? "未知歌手" : value
    }

    private func queueRow(index: Int, item: MiniQueueItem) -> some View {
        let active = index == model.queueIndex
        return Button(action: { onSelect(index) }) {
            HStack(spacing: 8) {
                ZStack {
                    if active {
                        Image(systemName: "play.fill")
                            .font(.system(size: 8, weight: .semibold))
                            .foregroundColor(model.accentColor)
                    } else {
                        Text("\(index + 1)")
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundColor(Color.white.opacity(0.58))
                            .monospacedDigit()
                    }
                }
                .frame(width: 16, height: 16)

                VStack(alignment: .leading, spacing: 1) {
                    Text(item.title.isEmpty ? "未知歌曲" : item.title)
                        .font(.system(size: 11.5, weight: active ? .semibold : .medium))
                        .foregroundColor(active ? .white : Color.white.opacity(0.80))
                        .lineLimit(1)
                        .truncationMode(.tail)
                    Text(artistLabel(item))
                        .font(.system(size: 10, weight: .regular))
                        .foregroundColor(Color.white.opacity(0.58))
                        .lineLimit(1)
                        .truncationMode(.tail)
                }

                Spacer(minLength: 4)

                if active {
                    Text("播放中")
                        .font(.system(size: 9, weight: .bold))
                        .foregroundColor(model.accentColor)
                }
            }
            .padding(.horizontal, 6)
            .padding(.vertical, 6)
            .background(
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .fill(active ? model.accentColor.opacity(0.20) : Color.clear)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help(item.title)
    }

    private func scrollToCurrent(_ proxy: ScrollViewProxy, animated: Bool) {
        guard model.queueIndex >= 0, model.queueIndex < model.queue.count else { return }
        let target = model.queueIndex
        DispatchQueue.main.async {
            if animated {
                withAnimation(.easeOut(duration: 0.18)) {
                    proxy.scrollTo(target, anchor: .center)
                }
            } else {
                proxy.scrollTo(target, anchor: .center)
            }
        }
    }
}

private struct NativeMiniRootView: View {
    @ObservedObject var model: NativeMiniModel
    @ObservedObject var ui: MiniUIState
    let actions: MiniActions

    var body: some View {
        VStack(spacing: kMiniQueueGap) {
            albumFrame
            if model.showQueue {
                MiniQueuePanelView(
                    model: model,
                    onSelect: { actions.onQueueSelect($0) },
                    onHide: actions.onHideQueue
                )
                .transition(.opacity)
            }
        }
        .frame(width: model.side, height: model.totalHeight, alignment: .top)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(Color.clear)
        .environment(\.colorScheme, .dark)
        .preferredColorScheme(.dark)
        .animation(.easeOut(duration: 0.22), value: ui.hovering)
        .animation(.easeOut(duration: 0.16), value: ui.showExitHint)
        .animation(.easeOut(duration: 0.16), value: ui.showFullTitleTip)
        .animation(.easeOut(duration: 0.20), value: model.showQueue)
    }

    private var albumFrame: some View {
        ZStack {
            coverLayer
            ResizeHandlesOverlay(
                side: model.side,
                onDrag: actions.onResizeChanged,
                onEnd: actions.onResizeEnded
            )
            if model.showLyrics {
                MiniLyricsOverlay(
                    lines: model.lyrics,
                    activeIndex: model.activeLyricIndex,
                    hasLyrics: model.hasLyrics
                )
            }
            MiniProgressBarView(
                fraction: model.progressFraction,
                hovering: ui.hovering,
                onSeek: actions.onSeek
            )
            if ui.hovering {
                hoverOverlay
                    .transition(.opacity)
            }
        }
        .frame(width: model.side, height: model.side)
        .background(Color.clear)
        .clipShape(RoundedRectangle(cornerRadius: kMiniCornerRadius, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: kMiniCornerRadius, style: .continuous)
                .stroke(Color.white.opacity(0.08), lineWidth: 1)
        )
        .onHover { inside in
            ui.setHover(inside, delay: kMiniExitHintDelay)
        }
    }

    private var coverLayer: some View {
        ZStack {
            if let cover = model.coverImage {
                Image(nsImage: cover)
                    .resizable()
                    .interpolation(.high)
                    .aspectRatio(contentMode: .fill)
                    .frame(width: model.side, height: model.side)
                    .clipped()
            } else {
                placeholder
            }
        }
        .frame(width: model.side, height: model.side)
        .contentShape(Rectangle())
        .onTapGesture(count: 2) {
            actions.onExit()
        }
        .gesture(
            DragGesture(minimumDistance: 3, coordinateSpace: .global)
                .onChanged { _ in actions.onDragChanged() }
                .onEnded { _ in actions.onDragEnded() }
        )
        .accessibilityLabel("双击专辑封面返回正常模式")
    }

    private var placeholder: some View {
        ZStack {
            LinearGradient(
                colors: [
                    model.accentColor.opacity(0.42),
                    Color(red: 0.11, green: 0.11, blue: 0.13)
                ],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            Image(systemName: "opticaldisc")
                .font(.system(size: max(42, model.side * 0.21), weight: .light))
                .foregroundColor(Color.white.opacity(0.72))
        }
        .frame(width: model.side, height: model.side)
    }

    private var hoverOverlay: some View {
        ZStack {
            LinearGradient(
                colors: [
                    Color.black.opacity(0.58),
                    Color.black.opacity(0.10),
                    Color.black.opacity(0.68)
                ],
                startPoint: .top,
                endPoint: .bottom
            )
            .allowsHitTesting(false)

            VStack(spacing: 0) {
                HStack(alignment: .top, spacing: 8) {
                    TitleHoverArea(model: model, ui: ui, onExit: actions.onExit)
                    Button(action: actions.onExit) {
                        Image(systemName: "arrow.up.left.and.arrow.down.right")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundColor(.white)
                            .modifier(GlassCircle(size: 28))
                    }
                    .buttonStyle(.plain)
                    .help("返回正常模式")
                    .accessibilityLabel("返回正常模式")
                }
                .padding(12)

                Spacer()

                controlsRow
                    .padding(.bottom, model.showLyrics ? 96 : 16)
            }

            if ui.showFullTitleTip {
                VStack(spacing: 0) {
                    fullTitleTip
                    Spacer()
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                .padding(.top, 56)
                .allowsHitTesting(false)
                .transition(.opacity)
            }
        }
    }

    private var fullTitleTip: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(model.title)
                .font(.system(size: 11, weight: .semibold))
                .foregroundColor(.white)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
            if !model.artist.isEmpty {
                Text(model.artist)
                    .font(.system(size: 10, weight: .regular))
                    .foregroundColor(Color.white.opacity(0.70))
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .frame(maxWidth: max(80, model.side - 24), alignment: .leading)
        .modifier(
            MiniGlassPanel(
                cornerRadius: 12,
                fallbackFill: Color.black.opacity(0.80),
                usesMaterial: false,
                fallbackStroke: Color.white.opacity(0.10),
                fallbackShadowColor: Color.black.opacity(0.60),
                fallbackShadowRadius: 12,
                fallbackShadowY: 8
            )
        )
    }

    private var controlsRow: some View {
        HStack(spacing: 8) {
            Button(action: actions.onCyclePlayMode) {
                modeIcon(model.playMode)
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundColor(model.playMode == "list" ? .white : model.accentColor)
                    .modifier(
                        GlassCircle(
                            size: 36,
                            activeColor: model.playMode == "list" ? nil : model.accentColor
                        )
                    )
            }
            .buttonStyle(.plain)
            .help(playModeLabel(model.playMode))
            .accessibilityLabel(playModeLabel(model.playMode))

            Button(action: actions.onPlayPrev) {
                Image(systemName: "backward.end.fill")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundColor(.white)
                    .modifier(GlassCircle(size: 36))
            }
            .buttonStyle(.plain)
            .help("上一首")
            .accessibilityLabel("上一首")

            Button(action: actions.onTogglePlay) {
                Image(systemName: model.isPlaying ? "pause.fill" : "play.fill")
                    .font(.system(size: 19, weight: .semibold))
                    .foregroundColor(.white)
                    .offset(x: model.isPlaying ? 0 : 1.5)
                    .modifier(GlassCircle(size: 44))
            }
            .buttonStyle(.plain)
            .help(model.isPlaying ? "暂停" : "播放")
            .accessibilityLabel(model.isPlaying ? "暂停" : "播放")

            Button(action: actions.onPlayNext) {
                Image(systemName: "forward.end.fill")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundColor(.white)
                    .modifier(GlassCircle(size: 36))
            }
            .buttonStyle(.plain)
            .help("下一首")
            .accessibilityLabel("下一首")

            Button(action: actions.onToggleLike) {
                Image(systemName: model.isLiked ? "heart.fill" : "heart")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundColor(model.isLiked ? model.accentColor : .white)
                    .modifier(
                        GlassCircle(
                            size: 36,
                            activeColor: model.isLiked ? model.accentColor : nil
                        )
                    )
            }
            .buttonStyle(.plain)
            .help(model.isLiked ? "取消喜欢" : "添加到喜欢")
            .accessibilityLabel(model.isLiked ? "取消喜欢" : "添加到喜欢")
        }
    }

    private func modeIcon(_ mode: String) -> Image {
        let name: String
        switch mode {
        case "loop":
            name = "repeat.1"
        case "shuffle":
            name = "shuffle"
        case "hot":
            name = "flame.fill"
        default:
            name = "list.bullet"
        }
        return Image(systemName: name)
    }

    private func playModeLabel(_ mode: String) -> String {
        switch mode {
        case "loop":
            return "单曲循环"
        case "shuffle":
            return "随机播放"
        case "hot":
            return "随机热播"
        default:
            return "顺序播放"
        }
    }
}

private final class MiniPanelWindow: NSWindow {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

/// 只拦截右键的透明覆盖层：左键/滚轮/悬停仍交给 SwiftUI，右键直接回传前端复用现有歌曲菜单。
private final class RightClickOverlayView: NSView {
    var onRightClick: ((NSPoint) -> Void)?

    override func hitTest(_ point: NSPoint) -> NSView? {
        guard let event = NSApp.currentEvent else { return nil }
        switch event.type {
        case .rightMouseDown, .rightMouseUp, .rightMouseDragged:
            return self
        default:
            return nil
        }
    }

    override func rightMouseDown(with event: NSEvent) {
        let point = convert(event.locationInWindow, from: nil)
        onRightClick?(NSPoint(x: point.x, y: bounds.height - point.y))
    }
}

private final class NativeMiniController {
    static let shared = NativeMiniController()

    private var window: MiniPanelWindow?
    private var didPlaceWindow = false
    private let model = NativeMiniModel()
    private let ui = MiniUIState()
    private var callback: JlocalActionCallback?

    // 拖动 / 缩放使用 NSEvent.mouseLocation（屏幕全局坐标，y 向上）计算位移，
    // 不再使用 SwiftUI 局部坐标系 translation，避免窗口移动改变坐标系形成抖动反馈环。
    private var dragStartMouse: NSPoint?
    private var dragStartOrigin: NSPoint?
    private var resizeStartMouse: NSPoint?
    private var resizeStartFrame: NSRect?
    private var resizeStartSide: CGFloat?
    private var activeResizeHandle: MiniResizeHandle?
    private var keyMonitor: Any?

    private init() {
        model.setSide(loadSide())
        installKeyMonitor()
    }

    deinit {
        if let keyMonitor {
            NSEvent.removeMonitor(keyMonitor)
        }
    }

    func setCallback(_ cb: JlocalActionCallback?) {
        callback = cb
    }

    func show(json: String) -> Int32 {
        guard let snapshot = decode(json) else { return 0 }
        model.apply(snapshot)
        ui.reset()
        clearDragState()
        clearResizeState()
        let panel = ensureWindow()
        if !didPlaceWindow {
            didPlaceWindow = true
            placeWindowInitially(panel)
        } else {
            resizeWindowToContent(panel, animated: false)
            let adjusted = keepFrameReachable(panel.frame)
            if adjusted != panel.frame {
                panel.setFrame(adjusted, display: false)
                saveTopLeft(adjusted)
            }
        }
        panel.alphaValue = 0
        panel.orderFrontRegardless()
        panel.makeKey()
        activateApp()
        NSAnimationContext.runAnimationGroup { context in
            context.duration = 0.18
            context.timingFunction = CAMediaTimingFunction(name: .easeOut)
            panel.animator().alphaValue = 1
        }
        miniLog("show side=\(Int(model.side)) queue=\(model.showQueue) lyrics=\(model.showLyrics) title=\(model.title)")
        return 1
    }

    func update(json: String) -> Int32 {
        guard let snapshot = decode(json) else { return 0 }
        let wasShowingQueue = model.showQueue
        model.apply(snapshot)
        if let panel = window, wasShowingQueue != model.showQueue {
            resizeWindowToContent(panel, animated: panel.isVisible)
        }
        return 1
    }

    func progress(position: Double, duration: Double) -> Int32 {
        model.applyProgress(position: position, duration: duration)
        return 1
    }

    func hide() -> Int32 {
        guard let panel = window else { return 1 }
        ui.reset()
        clearDragState()
        clearResizeState()
        if panel.isVisible {
            saveTopLeft(panel.frame)
            miniLog("hide")
        }
        panel.orderOut(nil)
        panel.alphaValue = 1
        return 1
    }

    func isVisible() -> Int32 {
        (window?.isVisible == true) ? 1 : 0
    }

    func dragWindow() {
        guard let panel = window else { return }
        let mouse = NSEvent.mouseLocation
        if dragStartMouse == nil {
            dragStartMouse = mouse
            dragStartOrigin = panel.frame.origin
        }
        guard let startMouse = dragStartMouse, let startOrigin = dragStartOrigin else { return }
        let dx = mouse.x - startMouse.x
        let dy = mouse.y - startMouse.y
        panel.setFrameOrigin(NSPoint(x: startOrigin.x + dx, y: startOrigin.y + dy))
    }

    func endWindowDrag() {
        guard dragStartMouse != nil || dragStartOrigin != nil else { return }
        clearDragState()
        guard let panel = window else { return }
        let adjusted = keepFrameReachable(panel.frame)
        if adjusted != panel.frame {
            panel.setFrame(adjusted, display: true)
        }
        saveTopLeft(panel.frame)
        sendDebugLog("dragEnd x=\(Int(panel.frame.minX.rounded())) top=\(Int(panel.frame.maxY.rounded())) side=\(Int(model.side)) queue=\(model.showQueue)")
    }

    func resizeWindow(handle: MiniResizeHandle) {
        guard let panel = window else { return }
        let mouse = NSEvent.mouseLocation
        if resizeStartMouse == nil {
            activeResizeHandle = handle
            resizeStartMouse = mouse
            resizeStartFrame = panel.frame
            resizeStartSide = model.side
        }
        guard let activeHandle = activeResizeHandle,
              let startMouse = resizeStartMouse,
              let startFrame = resizeStartFrame,
              let startSide = resizeStartSide else { return }

        let dx = mouse.x - startMouse.x
        let dy = mouse.y - startMouse.y
        let rawDelta = rawSideDelta(handle: activeHandle, dx: dx, dy: dy)
        let newSide = min(
            kMiniMaxSide,
            max(kMiniMinSide, (startSide + rawDelta).rounded())
        )
        let extent: CGFloat = model.showQueue ? kMiniQueueExtent : 0
        let startLeft = startFrame.minX
        let startRight = startLeft + startSide
        let startAlbumTop = startFrame.maxY

        let newOriginX: CGFloat
        if activeHandle.usesWest {
            newOriginX = startRight - newSide
        } else {
            newOriginX = startLeft
        }

        let newOriginY: CGFloat
        if activeHandle.usesNorth {
            // 顶边拖动：专辑底边与列表保持不动，窗口向上长高
            newOriginY = startFrame.minY
        } else {
            // 底边/左右边：专辑顶边固定，向下/侧边伸缩
            let newAlbumBottom = startAlbumTop - newSide
            newOriginY = newAlbumBottom - extent
        }

        let newFrame = NSRect(
            x: newOriginX,
            y: newOriginY,
            width: newSide,
            height: newSide + extent
        )
        model.setSide(newSide)
        panel.setFrame(newFrame, display: true)
    }

    func endWindowResize() {
        guard resizeStartMouse != nil || activeResizeHandle != nil else { return }
        clearResizeState()
        guard let panel = window else { return }
        let adjusted = keepFrameReachable(panel.frame)
        if adjusted != panel.frame {
            panel.setFrame(adjusted, display: true)
        }
        saveSide(model.side)
        saveTopLeft(panel.frame)
        miniLog("resize side=\(Int(model.side))")
        sendDebugLog("resizeEnd side=\(Int(model.side)) queue=\(model.showQueue) x=\(Int(panel.frame.minX.rounded())) top=\(Int(panel.frame.maxY.rounded()))")
    }

    private func rawSideDelta(handle: MiniResizeHandle, dx: CGFloat, dy: CGFloat) -> CGFloat {
        switch handle {
        case .e:
            return dx
        case .w:
            return -dx
        case .s:
            return -dy
        case .n:
            return dy
        case .se:
            return abs(dx) >= abs(dy) ? dx : -dy
        case .sw:
            return abs(dx) >= abs(dy) ? -dx : -dy
        case .ne:
            return abs(dx) >= abs(dy) ? dx : dy
        case .nw:
            return abs(dx) >= abs(dy) ? -dx : dy
        }
    }

    private func clearDragState() {
        dragStartMouse = nil
        dragStartOrigin = nil
    }

    private func clearResizeState() {
        resizeStartMouse = nil
        resizeStartFrame = nil
        resizeStartSide = nil
        activeResizeHandle = nil
    }

    private func decode(_ json: String) -> MiniSnapshot? {
        guard let data = json.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(MiniSnapshot.self, from: data)
    }

    private func makeActions() -> MiniActions {
        MiniActions(
            onExit: { [weak self] in self?.sendExit() },
            onTogglePlay: { [weak self] in self?.sendAction("toggle_play") },
            onPlayPrev: { [weak self] in self?.sendAction("play_prev") },
            onPlayNext: { [weak self] in self?.sendAction("play_next") },
            onCyclePlayMode: { [weak self] in self?.sendAction("cycle_play_mode") },
            onToggleLike: { [weak self] in self?.sendAction("toggle_like") },
            onSeek: { [weak self] fraction in
                self?.sendAction("seek", extra: ["fraction": fraction])
            },
            onQueueSelect: { [weak self] index in
                self?.sendAction("play_queue_index", extra: ["index": index])
            },
            onHideQueue: { [weak self] in self?.sendAction("hide_queue") },
            onDragChanged: { [weak self] in self?.dragWindow() },
            onDragEnded: { [weak self] in self?.endWindowDrag() },
            onResizeChanged: { [weak self] handle in self?.resizeWindow(handle: handle) },
            onResizeEnded: { [weak self] in self?.endWindowResize() }
        )
    }

    private func ensureWindow() -> MiniPanelWindow {
        if let existing = window { return existing }

        let initialSize = NSSize(width: model.side, height: model.totalHeight)
        let panel = MiniPanelWindow(
            contentRect: NSRect(origin: .zero, size: initialSize),
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.isMovableByWindowBackground = false
        panel.isReleasedWhenClosed = false
        panel.acceptsMouseMovedEvents = true
        panel.hidesOnDeactivate = false
        panel.level = .normal
        panel.collectionBehavior = [.fullScreenAuxiliary]

        let container = NSView(frame: NSRect(origin: .zero, size: initialSize))
        container.autoresizingMask = [.width, .height]
        container.wantsLayer = true
        container.layer?.backgroundColor = NSColor.clear.cgColor

        let root = NativeMiniRootView(model: model, ui: ui, actions: makeActions())
        let host = NSHostingView(rootView: root)
        host.frame = container.bounds
        host.autoresizingMask = [.width, .height]
        host.wantsLayer = true
        host.layer?.backgroundColor = NSColor.clear.cgColor
        container.addSubview(host)

        let rightClick = RightClickOverlayView(frame: container.bounds)
        rightClick.autoresizingMask = [.width, .height]
        rightClick.onRightClick = { [weak self] point in
            self?.handleRightClick(point)
        }
        container.addSubview(rightClick)

        panel.contentView = container
        window = panel
        return panel
    }

    private func handleRightClick(_ point: NSPoint) {
        sendAction("context_menu", extra: ["x": Double(point.x), "y": Double(point.y)])
    }

    private func placeWindowInitially(_ panel: NSWindow) {
        let size = NSSize(width: model.side, height: model.totalHeight)
        if let saved = loadSavedTopLeft() {
            let frame = NSRect(
                x: saved.x,
                y: saved.top - size.height,
                width: size.width,
                height: size.height
            )
            if isFrameReachable(frame) {
                panel.setFrame(frame, display: false)
                return
            }
        }
        let screen = NSScreen.main ?? NSScreen.screens.first
        let visible = screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
        let x = (visible.midX - size.width / 2).rounded()
        let y = (visible.midY - size.height / 2).rounded()
        panel.setFrame(NSRect(x: x, y: y, width: size.width, height: size.height), display: false)
    }

    private func resizeWindowToContent(_ panel: NSWindow, animated: Bool) {
        let size = NSSize(width: model.side, height: model.totalHeight)
        if panel.frame.size == size { return }
        let top = panel.frame.maxY
        let x = panel.frame.minX
        var frame = NSRect(x: x, y: top - size.height, width: size.width, height: size.height)
        frame = clampFrameForQueue(frame)
        if animated && panel.isVisible {
            panel.setFrame(frame, display: true, animate: true)
        } else {
            panel.setFrame(frame, display: true)
        }
        saveTopLeft(frame)
    }

    private func keepFrameReachable(_ frame: NSRect) -> NSRect {
        if isFrameReachable(frame) { return frame }
        let size = frame.size
        let screen = NSScreen.main ?? NSScreen.screens.first
        let visible = screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
        return NSRect(
            x: (visible.midX - size.width / 2).rounded(),
            y: (visible.midY - size.height / 2).rounded(),
            width: size.width,
            height: size.height
        )
    }

    private func isFrameReachable(_ frame: NSRect) -> Bool {
        for screen in NSScreen.screens {
            let intersection = frame.intersection(screen.visibleFrame)
            if !intersection.isNull && intersection.width >= 48 && intersection.height >= 48 {
                return true
            }
        }
        return false
    }

    private func clampFrameForQueue(_ frame: NSRect) -> NSRect {
        var result = frame
        guard let screen = screenForFrame(frame) else { return result }
        let visible = screen.visibleFrame
        if result.width <= visible.width {
            result.origin.x = min(max(result.minX, visible.minX), visible.maxX - result.width)
        } else {
            result.origin.x = visible.minX
        }
        if result.height <= visible.height {
            result.origin.y = min(max(result.minY, visible.minY), visible.maxY - result.height)
        } else {
            // 窗口比屏幕高时优先保证专辑顶部（标题与返回按钮）可见，队列底部允许超出
            result.origin.y = visible.maxY - result.height
        }
        return result
    }

    private func screenForFrame(_ frame: NSRect) -> NSScreen? {
        let anchor = NSPoint(x: frame.midX, y: max(frame.minY, frame.maxY - 2))
        if let containing = NSScreen.screens.first(where: { $0.visibleFrame.contains(anchor) }) {
            return containing
        }
        if let intersecting = NSScreen.screens.first(where: { $0.visibleFrame.intersects(frame) }) {
            return intersecting
        }
        return NSScreen.main ?? NSScreen.screens.first
    }

    private func loadSide() -> CGFloat {
        let stored = UserDefaults.standard.double(forKey: kSideDefaultsKey)
        guard stored > 0 else { return kMiniDefaultSide }
        return min(kMiniMaxSide, max(kMiniMinSide, CGFloat(stored).rounded()))
    }

    private func saveSide(_ side: CGFloat) {
        UserDefaults.standard.set(Double(side), forKey: kSideDefaultsKey)
    }

    private func loadSavedTopLeft() -> (x: CGFloat, top: CGFloat)? {
        let defaults = UserDefaults.standard
        guard defaults.object(forKey: kPositionXDefaultsKey) != nil,
              defaults.object(forKey: kPositionTopDefaultsKey) != nil else {
            return nil
        }
        let x = CGFloat(defaults.double(forKey: kPositionXDefaultsKey))
        let top = CGFloat(defaults.double(forKey: kPositionTopDefaultsKey))
        guard x.isFinite, top.isFinite else { return nil }
        return (x, top)
    }

    private func saveTopLeft(_ frame: NSRect) {
        let defaults = UserDefaults.standard
        defaults.set(Double(frame.minX.rounded()), forKey: kPositionXDefaultsKey)
        defaults.set(Double(frame.maxY.rounded()), forKey: kPositionTopDefaultsKey)
    }

    private func installKeyMonitor() {
        keyMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            guard let self, let panel = self.window, panel.isVisible, NSApp.isActive else {
                return event
            }
            let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
            let hasCommand = flags.contains(.command)
            let hasShift = flags.contains(.shift)
            let hasOption = flags.contains(.option)
            let hasControl = flags.contains(.control)

            if hasCommand && hasShift && !hasOption && !hasControl,
               event.charactersIgnoringModifiers?.lowercased() == "m" {
                self.sendExit()
                return nil
            }
            if !hasCommand && !hasShift && !hasOption && !hasControl {
                if event.keyCode == 49 {
                    self.sendAction("toggle_play")
                    return nil
                }
            }
            if hasCommand && !hasShift && !hasOption && !hasControl {
                if event.keyCode == 123 {
                    self.sendAction("play_prev")
                    return nil
                }
                if event.keyCode == 124 {
                    self.sendAction("play_next")
                    return nil
                }
            }
            return event
        }
    }

    private func activateApp() {
        if #available(macOS 14.0, *) {
            NSApp.activate()
        } else {
            NSApp.activate(ignoringOtherApps: true)
        }
    }

    private func sendExit() {
        ui.reset()
        clearDragState()
        clearResizeState()
        guard let panel = window else {
            sendAction("exit")
            return
        }
        saveTopLeft(panel.frame)
        miniLog("exit")
        NSAnimationContext.runAnimationGroup({ context in
            context.duration = 0.14
            context.timingFunction = CAMediaTimingFunction(name: .easeIn)
            panel.animator().alphaValue = 0
        }, completionHandler: {
            panel.orderOut(nil)
            panel.alphaValue = 1
        })
        sendAction("exit")
    }

    private func sendAction(_ action: String, extra: [String: Any] = [:]) {
        guard let callback else { return }
        var payload: [String: Any] = ["action": action]
        for (key, value) in extra {
            payload[key] = value
        }
        guard let data = try? JSONSerialization.data(withJSONObject: payload),
              let json = String(data: data, encoding: .utf8) else { return }
        json.withCString { pointer in
            callback(pointer)
        }
    }

    private func sendDebugLog(_ message: String) {
        sendAction("log", extra: ["message": message])
    }
}

// MARK: - C ABI exports (called from Rust on the main thread)

@_cdecl("jlocal_native_mini_abi_version")
public func jlocal_native_mini_abi_version() -> Int32 {
    2
}

@_cdecl("jlocal_native_mini_init")
public func jlocal_native_mini_init(_ callback: JlocalActionCallback?) -> Int32 {
    NativeMiniController.shared.setCallback(callback)
    return 1
}

@_cdecl("jlocal_native_mini_show")
public func jlocal_native_mini_show(_ json: UnsafePointer<CChar>?) -> Int32 {
    guard let json else { return 0 }
    return NativeMiniController.shared.show(json: String(cString: json))
}

@_cdecl("jlocal_native_mini_update")
public func jlocal_native_mini_update(_ json: UnsafePointer<CChar>?) -> Int32 {
    guard let json else { return 0 }
    return NativeMiniController.shared.update(json: String(cString: json))
}

@_cdecl("jlocal_native_mini_progress")
public func jlocal_native_mini_progress(_ position: Double, _ duration: Double) -> Int32 {
    NativeMiniController.shared.progress(position: position, duration: duration)
}

@_cdecl("jlocal_native_mini_hide")
public func jlocal_native_mini_hide() -> Int32 {
    NativeMiniController.shared.hide()
}

@_cdecl("jlocal_native_mini_is_visible")
public func jlocal_native_mini_is_visible() -> Int32 {
    NativeMiniController.shared.isVisible()
}