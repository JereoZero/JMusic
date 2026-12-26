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

private struct MiniHexColor {
    let r: Double
    let g: Double
    let b: Double
    let a: Double

    init?(hex: String?) {
        guard let hex else { return nil }
        let cleaned = hex.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "#", with: "")
        guard cleaned.count == 6 || cleaned.count == 8,
              let value = UInt64(cleaned, radix: 16) else { return nil }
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
    }

    var color: Color {
        Color(.sRGB, red: r, green: g, blue: b, opacity: a)
    }

    private static func linearize(_ channel: Double) -> Double {
        channel <= 0.04045 ? channel / 12.92 : pow((channel + 0.055) / 1.055, 2.4)
    }

    /// sRGB 相对亮度（WCAG 定义），用于判断强调色在深色玻璃上是否偏暗。
    var relativeLuminance: Double {
        let lr = Self.linearize(r)
        let lg = Self.linearize(g)
        let lb = Self.linearize(b)
        return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
    }

    /// 对深色背景做最小亮度提升：偏暗的强调色（例如珊瑚橙 #fc554c）与白色混合，
    /// 直到达到最低相对亮度；本身足够亮的颜色保持原值不变。
    func liftedForDarkSurface(minLuminance: Double = 0.365) -> MiniHexColor {
        if relativeLuminance >= minLuminance { return self }
        func mixed(_ t: Double) -> MiniHexColor {
            MiniHexColor(
                r: r + (1 - r) * t,
                g: g + (1 - g) * t,
                b: b + (1 - b) * t,
                a: a
            )
        }
        var low = 0.0
        var high = 0.5
        for _ in 0..<14 {
            let mid = (low + high) / 2
            if mixed(mid).relativeLuminance < minLuminance {
                low = mid
            } else {
                high = mid
            }
        }
        return mixed(high)
    }

    private init(r: Double, g: Double, b: Double, a: Double) {
        self.r = r
        self.g = g
        self.b = b
        self.a = a
    }
}

private extension Color {
    init?(hex: String?) {
        guard let parsed = MiniHexColor(hex: hex) else { return nil }
        self = parsed.color
    }
}

private final class NativeMiniModel: ObservableObject {
    @Published var title: String = "未在播放"
    @Published var artist: String = ""
    @Published var isPlaying: Bool = false
    @Published var coverImage: NSImage?
    @Published var accentColor: Color = Color(red: 0.27, green: 0.52, blue: 0.98)
    /// 前景强调色：对偏暗的强调色做最小亮度提升，避免“播放中”和激活图标在深色玻璃上发暗。
    @Published var accentForegroundColor: Color = Color(red: 0.27, green: 0.52, blue: 0.98)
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
    /// 播放列表自绘滚动条状态，独立于主 UIState，滚动时只刷新滚动条本身。
    let queueScroll = QueueScrollModel()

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
        if let readable = MiniHexColor(hex: snapshot.accentColor)?.liftedForDarkSurface().color {
            accentForegroundColor = readable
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
    @Published var hoveredControl: String? = nil

    private var exitHintWorkItem: DispatchWorkItem?
    private var titleTipWorkItem: DispatchWorkItem?
    private var titleHovered = false

    func setHover(_ inside: Bool, delay: TimeInterval) {
        hovering = inside
        if !inside {
            hoveredControl = nil
        }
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

    func setControlHover(_ id: String, inside: Bool) {
        if inside {
            hoveredControl = id
        } else if hoveredControl == id {
            hoveredControl = nil
        }
    }

    func reset() {
        hovering = false
        showExitHint = false
        titleHovered = false
        hoveredControl = nil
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

/// 播放列表自绘滚动条：默认隐藏，仅在滚动/滚动位置变化时出现，停止约 0.85s 后淡出；
/// 位置与高度由弹簧动画驱动，越界拉伸时轻微加长，形成“Q 弹”的跟手感。
private final class QueueScrollModel: ObservableObject {
    @Published var thumbVisible = false
    @Published var thumbOffsetY: CGFloat = 0
    @Published var thumbHeight: CGFloat = 32

    private var hideWorkItem: DispatchWorkItem?
    private var lastOffset: CGFloat?
    private var lastContentHeight: CGFloat = 0
    private var lastViewportHeight: CGFloat = 0

    func update(offset: CGFloat, contentHeight: CGFloat, viewportHeight: CGFloat) {
        guard contentHeight > 0, viewportHeight > 1 else { return }
        let maxOffset = max(0, contentHeight - viewportHeight)
        guard maxOffset > 2 else {
            lastOffset = nil
            lastContentHeight = contentHeight
            lastViewportHeight = viewportHeight
            hideWorkItem?.cancel()
            hideWorkItem = nil
            if thumbVisible { thumbVisible = false }
            return
        }

        let overscroll = offset < 0 ? -offset : max(0, offset - maxOffset)
        let clamped = min(max(0, offset), maxOffset)
        let trackInset: CGFloat = 8
        let trackHeight = max(1, viewportHeight - trackInset * 2)
        let baseHeight = max(28, min(trackHeight, trackHeight * viewportHeight / contentHeight))
        let stretch = min(10, overscroll * 0.18)
        let nextHeight = min(trackHeight, baseHeight + stretch)
        let progress = maxOffset > 0 ? clamped / maxOffset : 0
        let nextOffsetY = trackInset + (trackHeight - nextHeight) * progress

        let hadBaseline = lastOffset != nil
        let offsetChanged = hadBaseline && abs((lastOffset ?? offset) - offset) > 0.35
        lastOffset = offset
        lastContentHeight = contentHeight
        lastViewportHeight = viewportHeight

        if thumbVisible {
            thumbHeight = nextHeight
            thumbOffsetY = nextOffsetY
            scheduleHide()
        } else if offsetChanged {
            thumbHeight = nextHeight
            thumbOffsetY = nextOffsetY
            thumbVisible = true
            scheduleHide()
        } else {
            // 初始布局或静态内容变化：只更新几何，不显示滚动条。
            thumbHeight = nextHeight
            thumbOffsetY = nextOffsetY
        }
    }

    func reset() {
        hideWorkItem?.cancel()
        hideWorkItem = nil
        lastOffset = nil
        lastContentHeight = 0
        lastViewportHeight = 0
        if thumbVisible { thumbVisible = false }
    }

    private func scheduleHide() {
        hideWorkItem?.cancel()
        let item = DispatchWorkItem { [weak self] in
            guard let self else { return }
            self.thumbVisible = false
        }
        hideWorkItem = item
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.85, execute: item)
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
    let onDragEnded: () -> Void
    let onResizeChanged: (MiniResizeHandle) -> Void
    let onResizeEnded: () -> Void
}

/// 与主界面 PlayModeIcon 对齐的 Lucide 24×24 描边图标（stroke 2，随尺寸缩放），
/// 顺序播放保留 Mini 原有 SF Symbol `list.bullet` 样式。
private struct RepeatOneIcon: View {
    var size: CGFloat = 17

    var body: some View {
        RepeatOneShape()
            .stroke(
                style: StrokeStyle(
                    lineWidth: max(1.1, size * 2.0 / 24.0),
                    lineCap: .round,
                    lineJoin: .round
                )
            )
            .frame(width: size, height: size)
    }
}

private struct RepeatOneShape: Shape {
    func path(in rect: CGRect) -> Path {
        let scale = min(rect.width, rect.height) / 24
        let origin = CGPoint(x: rect.midX - 12 * scale, y: rect.midY - 12 * scale)
        func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
            CGPoint(x: origin.x + x * scale, y: origin.y + y * scale)
        }

        var path = Path()
        // 右上箭头
        path.move(to: p(17, 2))
        path.addLine(to: p(21, 6))
        path.addLine(to: p(17, 10))
        // 上方横线 + 左上圆角
        path.move(to: p(3, 11))
        path.addLine(to: p(3, 10))
        path.addArc(
            center: p(7, 10),
            radius: 4 * scale,
            startAngle: .degrees(180),
            endAngle: .degrees(270),
            clockwise: false
        )
        path.addLine(to: p(21, 6))
        // 左下箭头
        path.move(to: p(7, 22))
        path.addLine(to: p(3, 18))
        path.addLine(to: p(7, 14))
        // 下方横线 + 右下圆角
        path.move(to: p(21, 13))
        path.addLine(to: p(21, 14))
        path.addArc(
            center: p(17, 14),
            radius: 4 * scale,
            startAngle: .degrees(0),
            endAngle: .degrees(90),
            clockwise: false
        )
        path.addLine(to: p(3, 18))
        // 居中的「1」
        path.move(to: p(11, 10))
        path.addLine(to: p(12, 10))
        path.addLine(to: p(12, 14))
        return path
    }
}

/// 辅助：把 SVG 圆弧按角度采样成折线并接到当前路径。图标尺寸很小，24 段足够平滑，
/// 同时避免 SwiftUI/AppKit 坐标系翻转导致的 clockwise 语义差异。
private func appendIconArc(
    to path: inout Path,
    center: CGPoint,
    radius: CGFloat,
    startDegrees: CGFloat,
    endDegrees: CGFloat,
    segments: Int = 24
) {
    guard segments > 0 else { return }
    for step in 1...segments {
        let t = CGFloat(step) / CGFloat(segments)
        let degrees = startDegrees + (endDegrees - startDegrees) * t
        let radians = degrees * .pi / 180
        path.addLine(
            to: CGPoint(
                x: center.x + cos(radians) * radius,
                y: center.y + sin(radians) * radius
            )
        )
    }
}

/// Lucide Shuffle 路径（与主界面 `Shuffle` 一致）。
private struct ShuffleIcon: View {
    var size: CGFloat = 17

    var body: some View {
        ShuffleShape()
            .stroke(
                style: StrokeStyle(
                    lineWidth: max(1.1, size * 2.0 / 24.0),
                    lineCap: .round,
                    lineJoin: .round
                )
            )
            .frame(width: size, height: size)
    }
}

private struct ShuffleShape: Shape {
    func path(in rect: CGRect) -> Path {
        let scale = min(rect.width, rect.height) / 24
        let origin = CGPoint(x: rect.midX - 12 * scale, y: rect.midY - 12 * scale)
        func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
            CGPoint(x: origin.x + x * scale, y: origin.y + y * scale)
        }
        func arc(
            _ path: inout Path,
            centerX: CGFloat,
            centerY: CGFloat,
            from start: CGFloat,
            to end: CGFloat
        ) {
            appendIconArc(
                to: &path,
                center: p(centerX, centerY),
                radius: 4 * scale,
                startDegrees: start,
                endDegrees: end
            )
        }

        var path = Path()
        // 右侧上下两组箭头
        path.move(to: p(18, 14))
        path.addLine(to: p(22, 18))
        path.addLine(to: p(18, 22))
        path.move(to: p(18, 2))
        path.addLine(to: p(22, 6))
        path.addLine(to: p(18, 10))

        // 主交叉路径：左下 → 右上
        path.move(to: p(2, 18))
        path.addLine(to: p(3.973, 18))
        arc(&path, centerX: 4, centerY: 14, from: 90.43, to: 35.1)
        path.addLine(to: p(12.727, 7.7))
        arc(&path, centerX: 16, centerY: 10, from: 215.1, to: 270.4)
        path.addLine(to: p(22, 6))

        // 左上起笔的短交叉路径
        path.move(to: p(2, 6))
        path.addLine(to: p(3.972, 6))
        arc(&path, centerX: 4, centerY: 10, from: -90.43, to: -26.75)

        // 右下收尾的短交叉路径
        path.move(to: p(22, 18))
        path.addLine(to: p(15.959, 18))
        arc(&path, centerX: 16, centerY: 14, from: 90.59, to: 146.62)
        path.addLine(to: p(12.3, 15.75))
        return path
    }
}

/// Lucide Flame 路径（主界面为 fill + stroke 2.2）。
private struct FlameIcon: View {
    var size: CGFloat = 17

    var body: some View {
        ZStack {
            FlameShape()
                .fill()
            FlameShape()
                .stroke(
                    style: StrokeStyle(
                        lineWidth: max(1.15, size * 2.2 / 24.0),
                        lineCap: .round,
                        lineJoin: .round
                    )
                )
        }
        .frame(width: size, height: size)
    }
}

private struct FlameShape: Shape {
    func path(in rect: CGRect) -> Path {
        let scale = min(rect.width, rect.height) / 24
        let origin = CGPoint(x: rect.midX - 12 * scale, y: rect.midY - 12 * scale)
        func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
            CGPoint(x: origin.x + x * scale, y: origin.y + y * scale)
        }

        var path = Path()
        // M12 3 q1 4 4 6.5 t3 5.5
        path.move(to: p(12, 3))
        path.addQuadCurve(to: p(16, 9.5), control: p(13, 7))
        path.addQuadCurve(to: p(19, 15), control: p(19, 12))
        // a1 1 0 0 1 -14 0（半径按 SVG 规则放大为 7，底部半圆）
        appendIconArc(to: &path, center: p(12, 15), radius: 7 * scale, startDegrees: 0, endDegrees: 180, segments: 28)
        // a5 5 0 0 1 1 -3（中心 (10,15)，5 半径小圆弧）
        path.addLine(to: p(5, 15))
        appendIconArc(to: &path, center: p(10, 15), radius: 5 * scale, startDegrees: 180, endDegrees: 216.87, segments: 12)
        // a1 1 0 0 0 5 0（半径放大为 2.5，朝下的内凹小弧）
        path.addLine(to: p(6, 12))
        appendIconArc(to: &path, center: p(8.5, 12), radius: 2.5 * scale, startDegrees: 180, endDegrees: 0, segments: 14)
        // c0 -2 -1.5 -3 -1.5 -5 q0 -2 2.5 -4
        path.addCurve(to: p(9.5, 7), control1: p(11, 10), control2: p(9.5, 9))
        path.addQuadCurve(to: p(12, 3), control: p(9.5, 5))
        path.closeSubpath()
        return path
    }
}

private struct PlayModeGlyph: View {
    let mode: String

    var body: some View {
        Group {
            switch mode {
            case "loop":
                RepeatOneIcon(size: 17)
            case "shuffle":
                ShuffleIcon(size: 17)
            case "hot":
                FlameIcon(size: 17)
            default:
                Image(systemName: "list.bullet")
                    .font(.system(size: 17, weight: .semibold))
            }
        }
        .frame(width: 17, height: 17)
    }
}

/// 点击时的轻微按压反馈：缩小到 92%，松手回弹；不放大、不喧宾夺主。
private struct MiniPressButtonStyle: ButtonStyle {
    var pressedScale: CGFloat = 0.92

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? pressedScale : 1)
            .brightness(configuration.isPressed ? -0.04 : 0)
            .animation(
                .spring(response: 0.22, dampingFraction: 0.72),
                value: configuration.isPressed
            )
    }
}

/// Mini 控制键：未激活时保持克制（纯图标），鼠标悬停立即出现原生玻璃圆底；
/// 激活态常驻带主题色的玻璃圆底。所有按钮点击都有轻微按压反馈。
private struct MiniControlButton<Content: View>: View {
    @ObservedObject var ui: MiniUIState
    let hoverId: String
    let help: String
    let accessibilityLabel: String
    let size: CGFloat
    let activeColor: Color?
    let alwaysGlass: Bool
    let action: () -> Void
    let content: Content

    init(
        ui: MiniUIState,
        hoverId: String,
        help: String,
        accessibilityLabel: String,
        size: CGFloat = 36,
        activeColor: Color? = nil,
        alwaysGlass: Bool = false,
        action: @escaping () -> Void,
        @ViewBuilder content: () -> Content
    ) {
        self.ui = ui
        self.hoverId = hoverId
        self.help = help
        self.accessibilityLabel = accessibilityLabel
        self.size = size
        self.activeColor = activeColor
        self.alwaysGlass = alwaysGlass
        self.action = action
        self.content = content()
    }

    private var isHovered: Bool {
        ui.hoveredControl == hoverId
    }

    private var showsGlass: Bool {
        alwaysGlass || activeColor != nil || isHovered
    }

    private var foregroundColor: Color {
        activeColor ?? .white
    }

    var body: some View {
        Button(action: action) {
            ZStack {
                if showsGlass {
                    content
                        .foregroundColor(foregroundColor)
                        .modifier(GlassCircle(size: size, activeColor: activeColor))
                        .transition(.scale(scale: 0.84).combined(with: .opacity))
                } else {
                    content
                        .foregroundColor(.white)
                        .frame(width: size, height: size)
                        .contentShape(Circle())
                        .transition(.opacity)
                }
            }
            .frame(width: size, height: size)
            .contentShape(Circle())
            .animation(.easeOut(duration: 0.12), value: showsGlass)
        }
        .buttonStyle(MiniPressButtonStyle())
        .onHover { inside in
            ui.setControlHover(hoverId, inside: inside)
        }
        .help(help)
        .accessibilityLabel(accessibilityLabel)
    }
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
            // glassEffect 本身不裁切内容：必须按圆角形状裁切，否则 ScrollView 等
            // 子视图会按矩形边界透出一圈类似外框的暗边。
            content
                .clipShape(shape)
                .glassEffect(.regular, in: shape)
                .clipShape(shape)
                .contentShape(shape)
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

private final class ResizeHandleNSView: NSView {
    var handle: MiniResizeHandle = .n
    var onDrag: (() -> Void)?
    var onEnd: (() -> Void)?
    private var trackingArea: NSTrackingArea?
    private var hovering = false {
        didSet { updateHighlight() }
    }

    override var acceptsFirstResponder: Bool { false }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let trackingArea {
            removeTrackingArea(trackingArea)
        }
        let area = NSTrackingArea(
            rect: bounds,
            options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect],
            owner: self,
            userInfo: nil
        )
        addTrackingArea(area)
        trackingArea = area
        window?.invalidateCursorRects(for: self)
    }

    override func resetCursorRects() {
        addCursorRect(bounds, cursor: handle.cursor())
    }

    override func mouseEntered(with event: NSEvent) {
        hovering = true
        handle.cursor().set()
    }

    override func mouseExited(with event: NSEvent) {
        hovering = false
    }

    override func mouseDown(with event: NSEvent) {
        guard event.buttonNumber == 0 else { return }
        hovering = true
        onDrag?()
    }

    override func mouseDragged(with event: NSEvent) {
        onDrag?()
    }

    override func mouseUp(with event: NSEvent) {
        onEnd?()
    }

    private func updateHighlight() {
        wantsLayer = true
        layer?.backgroundColor = hovering
            ? NSColor.white.withAlphaComponent(0.16).cgColor
            : NSColor.clear.cgColor
        layer?.cornerRadius = 4
    }
}

private struct ResizeHandleView: NSViewRepresentable {
    let handle: MiniResizeHandle
    let onDrag: () -> Void
    let onEnd: () -> Void

    func makeNSView(context: Context) -> ResizeHandleNSView {
        let view = ResizeHandleNSView()
        view.handle = handle
        view.onDrag = onDrag
        view.onEnd = onEnd
        view.wantsLayer = true
        return view
    }

    func updateNSView(_ nsView: ResizeHandleNSView, context: Context) {
        nsView.handle = handle
        nsView.onDrag = onDrag
        nsView.onEnd = onEnd
    }
}

private struct ResizeHandlesOverlay: View {
    let side: CGFloat
    let onDrag: (MiniResizeHandle) -> Void
    let onEnd: () -> Void

    private var edgeSize: CGFloat { max(10, min(12, side * 0.035)) }
    private var cornerSize: CGFloat { max(16, min(18, side * 0.05)) }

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
        // 只保留悬停截断提示（用于完整歌名浮层），不拦截点击/拖动：
        // 单击拖动与双击返回统一交给底层 MiniWindowDragArea，标题区域也能顺畅拖动窗口。
        .onHover { inside in
            ui.setTitleHover(inside, truncated: isTruncated)
        }
        .onChange(of: isTruncated) { newValue in
            ui.refreshTitleTruncation(newValue)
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

private struct QueueScrollMetrics: Equatable {
    var offset: CGFloat = 0
    var contentHeight: CGFloat = 0
}

private struct QueueScrollMetricsKey: PreferenceKey {
    static var defaultValue = QueueScrollMetrics()

    static func reduce(value: inout QueueScrollMetrics, nextValue: () -> QueueScrollMetrics) {
        let next = nextValue()
        if next.contentHeight > 0 {
            value = next
        }
    }
}

/// 自绘滚动条：默认隐藏；1）滚动时带弹簧跟随出现；2）停止 0.85s 后淡出；3）细窄胶囊，不显示系统双箭头粗条。
private struct QueueScrollIndicator: View {
    @ObservedObject var scrollState: QueueScrollModel

    var body: some View {
        ZStack(alignment: .topTrailing) {
            if scrollState.thumbVisible {
                Capsule(style: .continuous)
                    .fill(
                        LinearGradient(
                            colors: [
                                Color.white.opacity(0.64),
                                Color.white.opacity(0.40)
                            ],
                            startPoint: .top,
                            endPoint: .bottom
                        )
                    )
                    .frame(width: 4, height: scrollState.thumbHeight)
                    .shadow(color: Color.black.opacity(0.28), radius: 2, x: 0, y: 1)
                    .padding(.trailing, 4)
                    .offset(y: scrollState.thumbOffsetY)
                    .transition(
                        .asymmetric(
                            insertion: .opacity.combined(with: .scale(scale: 0.55, anchor: .trailing)),
                            removal: .opacity.combined(with: .scale(scale: 0.82, anchor: .trailing))
                        )
                    )
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
        .animation(.interactiveSpring(response: 0.26, dampingFraction: 0.70, blendDuration: 0.04), value: scrollState.thumbOffsetY)
        .animation(.interactiveSpring(response: 0.26, dampingFraction: 0.70, blendDuration: 0.04), value: scrollState.thumbHeight)
        .animation(.spring(response: 0.34, dampingFraction: 0.60), value: scrollState.thumbVisible)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

private struct MiniQueuePanelView: View {
    @ObservedObject var model: NativeMiniModel
    let scrollState: QueueScrollModel
    let onSelect: (Int) -> Void
    let onHide: () -> Void

    /// 序号列按当前队列最大位数动态加宽，三位数（如 707）不再被截成「7…」。
    private var indexColumnWidth: CGFloat {
        let digits = max(1, String(max(model.queue.count, 1)).count)
        return max(18, CGFloat(digits) * 6.5 + 4)
    }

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
                .buttonStyle(MiniPressButtonStyle(pressedScale: 0.88))
                .help("隐藏正在播放列表")
                .accessibilityLabel("隐藏正在播放列表")
            }
            .padding(.horizontal, 12)
            .frame(height: 36)

            ScrollViewReader { proxy in
                GeometryReader { viewport in
                    ZStack(alignment: .topTrailing) {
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
                            .padding(.leading, 6)
                            .padding(.trailing, 10)
                            .padding(.bottom, 8)
                            .background(
                                GeometryReader { content in
                                    Color.clear.preference(
                                        key: QueueScrollMetricsKey.self,
                                        value: QueueScrollMetrics(
                                            offset: -content.frame(in: .named("miniQueueScroll")).minY,
                                            contentHeight: content.size.height
                                        )
                                    )
                                }
                            )
                        }
                        .coordinateSpace(name: "miniQueueScroll")
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .onPreferenceChange(QueueScrollMetricsKey.self) { metrics in
                            scrollState.update(
                                offset: metrics.offset,
                                contentHeight: metrics.contentHeight,
                                viewportHeight: viewport.size.height
                            )
                        }

                        QueueScrollIndicator(scrollState: scrollState)
                    }
                }
                .onAppear {
                    scrollState.reset()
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
        .onDisappear {
            scrollState.reset()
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
                            .foregroundColor(model.accentForegroundColor)
                    } else {
                        Text("\(index + 1)")
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundColor(Color.white.opacity(0.58))
                            .monospacedDigit()
                            .lineLimit(1)
                            .fixedSize(horizontal: true, vertical: false)
                    }
                }
                .frame(width: indexColumnWidth, height: 16)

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
                        .foregroundColor(model.accentForegroundColor)
                        .lineLimit(1)
                        .fixedSize(horizontal: true, vertical: false)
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
        .buttonStyle(MiniPressButtonStyle(pressedScale: 0.985))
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

/// 原生 AppKit 拖动区域：用 NSWindow.performDrag(with:) 接管封面空白区域拖动，
/// 不再依赖 SwiftUI DragGesture，窗口跟随光标移动时不会因坐标系变化而失步卡顿。
private final class MiniWindowDragNSView: NSView {
    var onDoubleClick: (() -> Void)?
    var onDragEnded: (() -> Void)?

    override var acceptsFirstResponder: Bool { false }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func mouseDown(with event: NSEvent) {
        guard event.buttonNumber == 0 else { return }
        if event.clickCount >= 2 {
            onDoubleClick?()
            return
        }
        window?.performDrag(with: event)
        onDragEnded?()
    }
}

private struct MiniWindowDragArea: NSViewRepresentable {
    let onDoubleClick: () -> Void
    let onDragEnded: () -> Void

    func makeNSView(context: Context) -> MiniWindowDragNSView {
        let view = MiniWindowDragNSView()
        view.onDoubleClick = onDoubleClick
        view.onDragEnded = onDragEnded
        return view
    }

    func updateNSView(_ nsView: MiniWindowDragNSView, context: Context) {
        nsView.onDoubleClick = onDoubleClick
        nsView.onDragEnded = onDragEnded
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
                    scrollState: model.queueScroll,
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
            MiniWindowDragArea(
                onDoubleClick: actions.onExit,
                onDragEnded: actions.onDragEnded
            )
            .frame(width: model.side, height: model.side)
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
            // 缩放热区必须位于悬浮控制层与进度条之上，边缘/角落永远优先响应缩放。
            ResizeHandlesOverlay(
                side: model.side,
                onDrag: actions.onResizeChanged,
                onEnd: actions.onResizeEnded
            )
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
        .allowsHitTesting(false)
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
                    MiniControlButton(
                        ui: ui,
                        hoverId: "return",
                        help: "返回正常模式",
                        accessibilityLabel: "返回正常模式",
                        size: 28,
                        alwaysGlass: true,
                        action: actions.onExit
                    ) {
                        Image(systemName: "arrow.up.left.and.arrow.down.right")
                            .font(.system(size: 12, weight: .semibold))
                    }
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
            MiniControlButton(
                ui: ui,
                hoverId: "playMode",
                help: playModeLabel(model.playMode),
                accessibilityLabel: playModeLabel(model.playMode),
                activeColor: model.playMode == "list" ? nil : model.accentForegroundColor,
                alwaysGlass: model.playMode != "list",
                action: actions.onCyclePlayMode
            ) {
                PlayModeGlyph(mode: model.playMode)
            }

            MiniControlButton(
                ui: ui,
                hoverId: "prev",
                help: "上一首",
                accessibilityLabel: "上一首",
                action: actions.onPlayPrev
            ) {
                Image(systemName: "backward.end.fill")
                    .font(.system(size: 17, weight: .semibold))
            }

            MiniControlButton(
                ui: ui,
                hoverId: "play",
                help: model.isPlaying ? "暂停" : "播放",
                accessibilityLabel: model.isPlaying ? "暂停" : "播放",
                size: 44,
                alwaysGlass: true,
                action: actions.onTogglePlay
            ) {
                Image(systemName: model.isPlaying ? "pause.fill" : "play.fill")
                    .font(.system(size: 19, weight: .semibold))
                    .offset(x: model.isPlaying ? 0 : 1.5)
            }

            MiniControlButton(
                ui: ui,
                hoverId: "next",
                help: "下一首",
                accessibilityLabel: "下一首",
                action: actions.onPlayNext
            ) {
                Image(systemName: "forward.end.fill")
                    .font(.system(size: 17, weight: .semibold))
            }

            MiniControlButton(
                ui: ui,
                hoverId: "like",
                help: model.isLiked ? "取消喜欢" : "添加到喜欢",
                accessibilityLabel: model.isLiked ? "取消喜欢" : "添加到喜欢",
                activeColor: model.isLiked ? model.accentForegroundColor : nil,
                alwaysGlass: model.isLiked,
                action: actions.onToggleLike
            ) {
                Image(systemName: model.isLiked ? "heart.fill" : "heart")
                    .font(.system(size: 17, weight: .semibold))
            }
        }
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

    // 缩放使用 NSEvent.mouseLocation（屏幕全局坐标，y 向上）计算位移，
    // 由 AppKit 鼠标事件驱动，不再依赖窗口移动时会失步的 SwiftUI DragGesture。
    private var resizeStartMouse: NSPoint?
    private var resizeStartFrame: NSRect?
    private var resizeStartSide: CGFloat?
    private var activeResizeHandle: MiniResizeHandle?
    private var keyMonitor: Any?
    /// 无边框面板调用 miniaturize 后若系统未真正进入最小化（部分窗口状态/系统版本），
    /// 延迟退化为隐藏面板，仍可通过托盘 / Dock「显示界面」恢复。
    private var minimizeFallbackWorkItem: DispatchWorkItem?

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
        clearResizeState()
        cancelMinimizeFallback()
        let panel = ensureWindow()
        if panel.isMiniaturized {
            panel.deminiaturize(nil)
        }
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

    /// 托盘 / Dock / 点 Dock 图标唤回当前界面时，恢复已被主窗口隐藏流程让出前台的原生 Mini：
    /// 不重建面板、不重置状态，只把现有面板置前并聚焦。
    func present() -> Int32 {
        guard let panel = window else { return 0 }
        cancelMinimizeFallback()
        if panel.isMiniaturized {
            panel.deminiaturize(nil)
        }
        panel.alphaValue = 1
        panel.orderFrontRegardless()
        panel.makeKey()
        activateApp()
        miniLog("present")
        return 1
    }

    /// 右键菜单「最小化」：优先把面板真正最小化到 Dock；若系统未接受（无边框窗口
    /// 在部分状态下不会进入最小化），短暂后改为 orderOut 隐藏，由托盘 / Dock
    /// 「显示界面」或点 Dock 图标经 present() 恢复。
    func minimize() -> Int32 {
        guard let panel = window else { return 0 }
        saveTopLeft(panel.frame)
        clearResizeState()
        ui.reset()
        cancelMinimizeFallback()
        panel.miniaturize(nil)
        let fallback = DispatchWorkItem { [weak self, weak panel] in
            guard let self, let panel, self.window === panel else { return }
            self.minimizeFallbackWorkItem = nil
            if !panel.isMiniaturized && panel.isVisible {
                panel.orderOut(nil)
                miniLog("minimize fallback-hide")
            }
        }
        minimizeFallbackWorkItem = fallback
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6, execute: fallback)
        miniLog("minimize requested")
        return 1
    }

    private func cancelMinimizeFallback() {
        minimizeFallbackWorkItem?.cancel()
        minimizeFallbackWorkItem = nil
    }

    func hide() -> Int32 {
        guard let panel = window else { return 1 }
        cancelMinimizeFallback()
        ui.reset()
        clearResizeState()
        if panel.isMiniaturized {
            panel.deminiaturize(nil)
        }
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

    /// 原生 NSWindow.performDrag 结束后的收尾：把窗口拉回可触达范围并记住新位置。
    func endWindowDrag() {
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
            // 保留无边框外观，同时允许右键「最小化」把面板收进 Dock
            styleMask: [.borderless, .miniaturizable],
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
        cancelMinimizeFallback()
        ui.reset()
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
    4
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

@_cdecl("jlocal_native_mini_present")
public func jlocal_native_mini_present() -> Int32 {
    NativeMiniController.shared.present()
}

@_cdecl("jlocal_native_mini_minimize")
public func jlocal_native_mini_minimize() -> Int32 {
    NativeMiniController.shared.minimize()
}