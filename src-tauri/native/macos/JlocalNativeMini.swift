// JlocalMusic macOS 原生 Mini 播放器（SwiftUI）
//
// 阶段 2：透明无边框面板 + 可缩放（240–800）/ 位置与尺寸记忆 + 专辑封面 +
// 悬停歌名/歌手/完整标题提示 + 播放模式/上一首/播放暂停/下一首/喜欢 +
// 进度线（只读展示）+ 专辑框内滚轮调进度 + 三行歌词 + 正在播放列表 + 右键复用前端菜单 +
// 双击退出 + 原生快捷键 + 原生过渡动画。
//
// 所有业务状态由前端/Rust 推送（JSON 快照 + 轻量进度更新）；Swift 侧只负责
// 原生展示、窗口交互与回传操作意图，不维护第二套播放状态。
// 通过 C ABI 由 Rust `native_mini.rs` 调用，必须保证导出函数在主线程执行。

import AppKit
import SwiftUI
import Foundation

public typealias JlocalActionCallback = @convention(c) (UnsafePointer<CChar>?) -> Void

private let kMiniMinSide: CGFloat = 240
/// 每次进入 Mini 模式的默认尺寸：直接从最小形态开始，用户可再自行向右下角拉大。
private let kMiniDefaultSide: CGFloat = kMiniMinSide
private let kMiniMaxSide: CGFloat = 800
private let kMiniCornerRadius: CGFloat = 18
/// 视觉内容外圈的无形命中缓冲：窗口实际 frame 比可见卡片每边大 10px，
/// 用来接住贴着边缘 / 圆角 / 阴影的点击与缩放，避免落空点穿到后面的窗口。
private let kMiniHitSlop: CGFloat = 10
private let kMiniQueuePanelHeight: CGFloat = 260
private let kMiniQueueGap: CGFloat = 8
private let kMiniQueueExtent: CGFloat = kMiniQueuePanelHeight + kMiniQueueGap
private let kMiniExitHintDelay: TimeInterval = 2.5
private let kMiniTitleTipDelay: TimeInterval = 0.3
private let kMiniWheelSeekStepSeconds: Double = 0.5
private let kMiniWheelSeekDelay: TimeInterval = 0.2
private let kMiniWheelSeekReleaseDelay: TimeInterval = 0.45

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

    /// sRGB 相对亮度（WCAG 定义），用于判断强调色在深色玻璃上是否需要提亮。
    var relativeLuminance: Double {
        let lr = Self.linearize(r)
        let lg = Self.linearize(g)
        let lb = Self.linearize(b)
        return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
    }

    /// 封面 / 深色表面上的前景强调色：与主界面使用同一主题强调色，只向白色轻微混合 12%，
    /// 比主界面稍微亮一点、白一点，但不明显漂白或发灰。
    /// 仅对接近纯黑的极暗强调色兜底：若相对亮度仍低于 0.18，继续混白到约 0.24，避免黑投影下看不清。
    func vividForDarkSurface(minLuminance: Double = 0.46) -> MiniHexColor {
        func mixedWhite(_ base: MiniHexColor, _ t: Double) -> MiniHexColor {
            MiniHexColor(
                r: base.r + (1 - base.r) * t,
                g: base.g + (1 - base.g) * t,
                b: base.b + (1 - base.b) * t,
                a: base.a
            )
        }
        let slightlyWhiter = mixedWhite(self, 0.12)
        guard slightlyWhiter.relativeLuminance < 0.18 else { return slightlyWhiter }
        var low = 0.12
        var high = 0.70
        for _ in 0..<14 {
            let mid = (low + high) / 2
            if mixedWhite(self, mid).relativeLuminance < 0.24 {
                low = mid
            } else {
                high = mid
            }
        }
        return mixedWhite(self, high)
    }

    private init(hue: Double, saturation: Double, value: Double, alpha: Double) {
        let normalizedHue = ((hue.truncatingRemainder(dividingBy: 1)) + 1)
            .truncatingRemainder(dividingBy: 1)
        let scaled = normalizedHue * 6
        let sector = Int(floor(scaled)) % 6
        let fraction = scaled - floor(scaled)
        let p = value * (1 - saturation)
        let q = value * (1 - fraction * saturation)
        let t = value * (1 - (1 - fraction) * saturation)
        switch sector {
        case 0: r = value; g = t; b = p
        case 1: r = q; g = value; b = p
        case 2: r = p; g = value; b = t
        case 3: r = p; g = q; b = value
        case 4: r = t; g = p; b = value
        default: r = value; g = p; b = q
        }
        a = alpha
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
    /// 前景强调色：保留主题色色相并提升明度与饱和度，避免“播放中”和激活图标在深色玻璃上发暗、发灰。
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
    /// 正在拖动缩放窗口：封面改用中档插值，避免每一帧高成本重采样拖慢跟手手感。
    @Published var isResizing: Bool = false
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
        if let vivid = MiniHexColor(hex: snapshot.accentColor)?.vividForDarkSurface().color {
            accentForegroundColor = vivid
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

    func applyProgress(position nextPosition: Double, duration nextDuration: Double, preservePosition: Bool = false) {
        if nextDuration.isFinite, nextDuration >= 0,
           abs(duration - nextDuration) >= 0.05 || (nextDuration == 0 && duration != 0) {
            duration = nextDuration
        }
        if !preservePosition,
           nextPosition.isFinite, nextPosition >= 0, abs(position - nextPosition) >= 0.01 {
            position = nextPosition
        }
    }

    /// 滚轮调进度时只预览进度条位置，不立即改后端播放位置。
    func previewPosition(_ next: Double) {
        guard duration.isFinite, duration > 0, next.isFinite else { return }
        let clamped = min(duration, max(0, next))
        if abs(position - clamped) >= 0.001 {
            position = clamped
        }
    }

    func setResizing(_ next: Bool) {
        if isResizing != next {
            isResizing = next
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
    private var titleTruncated = false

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
            if titleTruncated {
                scheduleTitleTip()
            }
        } else {
            showExitHint = false
            clearTitleTip()
        }
    }

    /// 标题文字不再接收鼠标事件（把点按 / 拖动交还给底层窗口拖动视图），
    /// 截断提示改为只要悬停在小窗内且标题确实被截断就延迟弹出。
    func refreshTitleTruncation(_ truncated: Bool) {
        titleTruncated = truncated
        titleTipWorkItem?.cancel()
        titleTipWorkItem = nil
        if hovering && truncated {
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
        titleTruncated = false
        hoveredControl = nil
        exitHintWorkItem?.cancel()
        exitHintWorkItem = nil
        clearTitleTip()
    }

    private func scheduleTitleTip() {
        titleTipWorkItem?.cancel()
        let item = DispatchWorkItem { [weak self] in
            guard let self, self.hovering, self.titleTruncated else { return }
            self.showFullTitleTip = true
        }
        titleTipWorkItem = item
        DispatchQueue.main.asyncAfter(deadline: .now() + kMiniTitleTipDelay, execute: item)
    }

    private func clearTitleTip() {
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
    let onQueueSelect: (Int) -> Void
    let onHideQueue: () -> Void
    let onDragEnded: () -> Void
    let onResizeChanged: (MiniResizeHandle, NSPoint) -> Void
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

/// 与主界面 Lucide `Flame` 相同的 24 网格火焰轮廓（fill + 同色描边，得到主界面同款实心火焰）。
private struct LucideFlameShape: Shape {
    func path(in rect: CGRect) -> Path {
        let scale = min(rect.width, rect.height) / 24
        let origin = CGPoint(x: rect.midX - 12 * scale, y: rect.midY - 12 * scale)
        func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
            CGPoint(x: origin.x + x * scale, y: origin.y + y * scale)
        }

        var path = Path()
        path.move(to: p(12, 3))
        path.addQuadCurve(to: p(16, 9.5), control: p(13, 7))
        path.addQuadCurve(to: p(19, 15), control: p(19, 12))
        // 底部圆弧 (19,15) -> (5,15)，向下鼓出到 (12,22)
        path.addCurve(to: p(12, 22), control1: p(19, 18.866), control2: p(15.866, 22))
        path.addCurve(to: p(5, 15), control1: p(8.134, 22), control2: p(5, 18.866))
        // 左侧外弧 (5,15) -> (6,12)
        path.addCurve(to: p(6, 12), control1: p(5, 13.918), control2: p(5.351, 12.866))
        // 中间内焰凹口 (6,12) -> (8.5,14.5) -> (11,12)
        path.addCurve(to: p(8.5, 14.5), control1: p(6, 13.381), control2: p(7.119, 14.5))
        path.addCurve(to: p(11, 12), control1: p(9.881, 14.5), control2: p(11, 13.381))
        // 内焰向右上收尖
        path.addCurve(to: p(9.5, 7), control1: p(11, 10), control2: p(9.5, 9))
        path.addQuadCurve(to: p(12, 3), control: p(9.5, 5))
        path.closeSubpath()
        return path
    }
}

private struct LucideFlameIcon: View {
    var size: CGFloat = 17

    var body: some View {
        // 用 Canvas 一次画完「先描边、再填充」：填充与描边在同一个即时绘制层里完成，
        // 不会出现两个 SwiftUI Shape 在悬停切换/快速移出时某一帧只渲染出描边、中间发空。
        Canvas { context, canvasSize in
            let rect = CGRect(origin: .zero, size: canvasSize)
            let path = LucideFlameShape().path(in: rect)
            let stroke = StrokeStyle(
                lineWidth: max(1.1, canvasSize.width * 2.2 / 24.0),
                lineCap: .round,
                lineJoin: .round
            )
            context.stroke(path, with: .foreground, style: stroke)
            context.fill(path, with: .foreground)
        }
        .frame(width: size, height: size)
        .compositingGroup()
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
                // 与主界面相同的 Lucide Flame 轮廓，实心填充。
                LucideFlameIcon(size: 17)
            default:
                // 顺序播放的 SF list.bullet 视觉偏宽大，单独收一点，与随机/单曲/热播图标观感齐平。
                Image(systemName: "list.bullet")
                    .font(.system(size: 15, weight: .semibold))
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

/// 控制键悬停反馈：未激活键同时浮现玻璃圆底；常驻玻璃的键（播放 / 返回）与
/// 悬停态键都通过非线性弹性放大给出明确反馈；按下时再缩回。
private struct MiniControlButtonStyle: ButtonStyle {
    let hovered: Bool
    let hoverScale: CGFloat

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.88 : (hovered ? hoverScale : 1))
            .brightness(configuration.isPressed ? -0.04 : (hovered ? 0.05 : 0))
            .animation(
                .spring(response: 0.26, dampingFraction: 0.62),
                value: configuration.isPressed
            )
            .animation(
                .spring(response: 0.26, dampingFraction: 0.62),
                value: hovered
            )
    }
}

/// Mini 控制键：只有播放 / 返回键常驻玻璃圆底；播放模式、喜欢等键无论是否激活，
/// 默认都只显示纯图标（激活图标用鲜亮强调色 + 暗色投影保证封面上可读），
/// 鼠标悬停才浮现玻璃圆底并弹性放大；所有按钮点击都有轻微按压反馈。
private struct MiniControlButton<Content: View>: View {
    @ObservedObject var ui: MiniUIState
    let hoverId: String
    let help: String
    let accessibilityLabel: String
    let size: CGFloat
    let hoverScale: CGFloat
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
        hoverScale: CGFloat = 1.07,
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
        self.hoverScale = hoverScale
        self.activeColor = activeColor
        self.alwaysGlass = alwaysGlass
        self.action = action
        self.content = content()
    }

    private var isHovered: Bool {
        ui.hoveredControl == hoverId
    }

    private var showsGlass: Bool {
        alwaysGlass || isHovered
    }

    private var foregroundColor: Color {
        activeColor ?? .white
    }

    var body: some View {
        Button(action: action) {
            ZStack {
                // 玻璃圆底始终保留在视图树里，只用 opacity / scale 控制显隐：
                // 以前按 hover 条件插入/移除 .glassEffect 并叠加 transition，会偶发只剩阴影、
                // 液态玻璃晚出现或不显示；常驻后 NSGlassEffectView 只创建一次，显隐稳定。
                // 隐藏态保留 0.001 透明度而不是 0：避免系统把常驻的 NSGlassEffectView
                // 从合成树里裁掉，首次 hover 时再去重建底层玻璃。
                GlassCircleBackground(size: size, activeColor: activeColor)
                    .opacity(showsGlass ? 1 : 0.001)
                    .scaleEffect(showsGlass ? 1 : 0.84)
                    .allowsHitTesting(false)

                // 图标内容只保留一份：不要在 showsGlass 分支里各放一份 content，
                // 否则快速移出时 SwiftUI 会销毁重建整棵图标树，火焰等自绘图标可能闪一帧空芯。
                // 只让阴影参数随悬停变化，保持同一视图 identity。
                content
                    .foregroundColor(foregroundColor)
                    .shadow(
                        color: Color.black.opacity(showsGlass ? 0.42 : 0.72),
                        radius: showsGlass ? 2 : 1.5,
                        x: 0,
                        y: 1
                    )
                    .shadow(
                        color: showsGlass ? Color.clear : Color.black.opacity(0.38),
                        radius: showsGlass ? 0 : 5,
                        x: 0,
                        y: 1
                    )
            }
            .frame(width: size, height: size)
            .contentShape(Circle())
            .animation(.easeOut(duration: 0.12), value: showsGlass)
        }
        .buttonStyle(MiniControlButtonStyle(hovered: isHovered, hoverScale: hoverScale))
        .onHover { inside in
            ui.setControlHover(hoverId, inside: inside)
        }
        .help(help)
        .accessibilityLabel(accessibilityLabel)
    }
}

/// 圆形玻璃底（macOS 26+ 系统 Liquid Glass，旧系统退回 ultraThinMaterial + 描边 + 投影）。
/// 始终作为独立底图层挂在按钮里，避免条件插入/转场导致 glassEffect 偶发不渲染。
private struct GlassCircleBackground: View {
    let size: CGFloat
    var activeColor: Color? = nil

    var body: some View {
        if #available(macOS 26.0, *) {
            let glass: Glass = {
                if let activeColor {
                    return Glass.regular.tint(activeColor.opacity(0.36)).interactive()
                }
                return Glass.regular.interactive()
            }()
            Color.clear
                .frame(width: size, height: size)
                .glassEffect(glass, in: Circle())
                .contentShape(Circle())
        } else {
            ZStack {
                Circle().fill(.ultraThinMaterial)
                if let activeColor {
                    Circle().fill(activeColor.opacity(0.36))
                }
            }
            .frame(width: size, height: size)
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
    case e, se

    func cursor() -> NSCursor {
        if #available(macOS 15.0, *) {
            switch self {
            case .e:
                return .frameResize(position: .right, directions: .all)
            case .se:
                return .frameResize(position: .bottomRight, directions: .all)
            }
        }
        switch self {
        case .e, .se:
            return .resizeLeftRight
        }
    }
}

private final class ResizeHandleNSView: NSView {
    var handle: MiniResizeHandle = .e
    var onDrag: ((NSPoint) -> Void)?
    var onEnd: (() -> Void)?
    private var trackingArea: NSTrackingArea?
    private var isDragging = false

    override var acceptsFirstResponder: Bool { false }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let trackingArea {
            removeTrackingArea(trackingArea)
        }
        let area = NSTrackingArea(
            rect: bounds,
            options: [.mouseEnteredAndExited, .cursorUpdate, .activeAlways, .inVisibleRect],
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

    override func cursorUpdate(with event: NSEvent) {
        handle.cursor().set()
    }

    override func mouseEntered(with event: NSEvent) {
        handle.cursor().set()
    }

    override func mouseExited(with event: NSEvent) {
        // 光标由窗口级命中判定统一接管，避免移出内侧手柄到外侧缓冲时被强制改回箭头。
    }

    private func screenPoint(for event: NSEvent) -> NSPoint {
        if let window {
            return window.convertPoint(toScreen: event.locationInWindow)
        }
        return NSEvent.mouseLocation
    }

    override func mouseDown(with event: NSEvent) {
        guard event.buttonNumber == 0 else { return }
        isDragging = true
        handle.cursor().set()
        onDrag?(screenPoint(for: event))
    }

    override func mouseDragged(with event: NSEvent) {
        guard isDragging else { return }
        onDrag?(screenPoint(for: event))
    }

    override func mouseUp(with event: NSEvent) {
        guard isDragging else { return }
        isDragging = false
        onEnd?()
    }
}

private struct ResizeHandleView: NSViewRepresentable {
    let handle: MiniResizeHandle
    let onDrag: (NSPoint) -> Void
    let onEnd: () -> Void

    func makeNSView(context: Context) -> ResizeHandleNSView {
        let view = ResizeHandleNSView()
        view.handle = handle
        view.onDrag = onDrag
        view.onEnd = onEnd
        return view
    }

    func updateNSView(_ nsView: ResizeHandleNSView, context: Context) {
        nsView.handle = handle
        nsView.onDrag = onDrag
        nsView.onEnd = onEnd
        nsView.window?.invalidateCursorRects(for: nsView)
    }
}

/// 缩放热区尺寸：贴合可见右边缘，从内向外靠近时更精确（320 下 24px、240 下 18px）；
/// 右下角 48px / 36px，同时窗口外侧还有 10px 命中缓冲，实际可抓范围继续向外延伸。
private func miniResizeEdgeSize(_ side: CGFloat) -> CGFloat { max(18, min(24, side * 0.075)) }
private func miniResizeCornerSize(_ side: CGFloat) -> CGFloat { max(36, min(48, side * 0.15)) }

/// 控制条底边距：尽量贴近底边（与版本2最小态观感一致），仅在很窄窗口里轻微让开右下角缩放区；
/// 240 下取 24（喜欢键圆形按钮实际底边 28，仍在右下角缩放区中心下方，右下角主区域可正常抓取）。
private func miniControlsBottomPadding(side: CGFloat, showLyrics: Bool) -> CGFloat {
    if showLyrics { return 96 }
    // 最小 240 下由 24 再降到 20（与版本2最小态一致）；更大尺寸也保持统一贴底 20。
    return 20
}

private struct ResizeHandlesOverlay: View {
    let side: CGFloat
    let onDrag: (MiniResizeHandle, NSPoint) -> Void
    let onEnd: () -> Void

    /// 只保留右侧整条与右下角，均位于悬浮控制层之下：返回键 / 底栏按钮永远优先；
    /// 圆角最外沿的透明区域由外层 CornerOverflowResizeHandleView 补命中。
    var body: some View {
        let cornerSize = miniResizeCornerSize(side)
        ZStack {
            ResizeHandleView(
                handle: .e,
                onDrag: { point in onDrag(.e, point) },
                onEnd: onEnd
            )
            .frame(width: miniResizeEdgeSize(side), height: side)
            .position(x: side - miniResizeEdgeSize(side) / 2, y: side / 2)
            ResizeHandleView(
                handle: .se,
                onDrag: { point in onDrag(.se, point) },
                onEnd: onEnd
            )
            .frame(width: cornerSize, height: cornerSize)
            .position(x: side - cornerSize / 2, y: side - cornerSize / 2)
        }
        .frame(width: side, height: side)
    }
}

/// 外层命中缓冲几何：视觉内容在窗口内四边各留 kMiniHitSlop，窗口坐标原点在左下角。
private struct MiniSlopGeometry {
    let side: CGFloat
    let totalHeight: CGFloat
    let showQueue: Bool
    let showLyrics: Bool
}

private func miniRoundedContains(_ point: NSPoint, in rect: CGRect, radius: CGFloat) -> Bool {
    guard rect.contains(point) else { return false }
    let r = min(radius, rect.width / 2, rect.height / 2)
    guard r > 0 else { return true }
    if point.x < rect.minX + r && point.y < rect.minY + r {
        let dx = point.x - (rect.minX + r)
        let dy = point.y - (rect.minY + r)
        return dx * dx + dy * dy <= r * r
    }
    if point.x > rect.maxX - r && point.y < rect.minY + r {
        let dx = point.x - (rect.maxX - r)
        let dy = point.y - (rect.minY + r)
        return dx * dx + dy * dy <= r * r
    }
    if point.x < rect.minX + r && point.y > rect.maxY - r {
        let dx = point.x - (rect.minX + r)
        let dy = point.y - (rect.maxY - r)
        return dx * dx + dy * dy <= r * r
    }
    if point.x > rect.maxX - r && point.y > rect.maxY - r {
        let dx = point.x - (rect.maxX - r)
        let dy = point.y - (rect.maxY - r)
        return dx * dx + dy * dy <= r * r
    }
    return true
}

private func miniWindowAlbumRect(_ geometry: MiniSlopGeometry) -> CGRect {
    CGRect(
        x: kMiniHitSlop,
        y: kMiniHitSlop + geometry.totalHeight - geometry.side,
        width: geometry.side,
        height: geometry.side
    )
}

private func miniWindowQueueRect(_ geometry: MiniSlopGeometry) -> CGRect {
    CGRect(x: kMiniHitSlop, y: kMiniHitSlop, width: geometry.side, height: kMiniQueuePanelHeight)
}

/// 视觉内容之外（外围缓冲、圆角楔形、播放列表上方间隙）的缩放判定：
/// 右侧整条（含外侧缓冲）→ .e；右下角（含右侧与底部缓冲）→ .se；最下边栏其他位置不缩放。
private func miniSlopResizeHandle(at point: NSPoint, geometry: MiniSlopGeometry) -> MiniResizeHandle? {
    let album = miniWindowAlbumRect(geometry)
    let edge = miniResizeEdgeSize(geometry.side)
    let corner = miniResizeCornerSize(geometry.side)
    let cornerBottomLimit: CGFloat = geometry.showQueue ? album.minY - kMiniQueueGap : 0
    if point.x >= album.maxX - corner,
       point.y <= album.minY + corner,
       point.y >= cornerBottomLimit {
        return .se
    }
    if point.x >= album.maxX - edge, point.y >= album.minY + corner {
        return .e
    }
    return nil
}

/// 窗口级缩放光标判定：与真实命中逐项对齐（视觉内右侧/右下角 + 视觉外缓冲 + 圆角楔形），
/// 并排除返回键与喜欢键所在位置，避免光标显示缩放但点击落到按钮上。
private func miniCursorResizeHandle(at point: NSPoint, geometry: MiniSlopGeometry) -> MiniResizeHandle? {
    let album = miniWindowAlbumRect(geometry)
    let insideAlbum = miniRoundedContains(point, in: album, radius: kMiniCornerRadius)
    if !insideAlbum {
        if geometry.showQueue {
            let queue = miniWindowQueueRect(geometry)
            if miniRoundedContains(point, in: queue, radius: 16) { return nil }
        }
        return miniSlopResizeHandle(at: point, geometry: geometry)
    }
    let edge = miniResizeEdgeSize(geometry.side)
    let corner = miniResizeCornerSize(geometry.side)
    // 右上返回键：36×36，距上/右各 12px。
    let returnRect = CGRect(
        x: album.maxX - 12 - 36,
        y: album.maxY - 12 - 36,
        width: 36,
        height: 36
    ).insetBy(dx: -1, dy: -1)
    if returnRect.contains(point) { return nil }
    // 喜欢键：36px 圆形按钮垂直居中在 44px 控制行里（底部内缩 4px）；排除矩形按按钮实际位置计算，
    // 避免底边距收紧后把右下角缩放区顶部也误判成喜欢键热区。
    let bottomPad = miniControlsBottomPadding(side: geometry.side, showLyrics: geometry.showLyrics)
    let likeRect = CGRect(
        x: album.minX + geometry.side / 2 + 74,
        y: album.minY + bottomPad + 4,
        width: 36,
        height: 36
    ).insetBy(dx: -2, dy: -2)
    if likeRect.contains(point) { return nil }
    if point.x >= album.maxX - corner, point.y <= album.minY + corner {
        return .se
    }
    if point.x >= album.maxX - edge {
        return .e
    }
    return nil
}

private struct TitleHoverArea: View {
    @ObservedObject var model: NativeMiniModel
    @ObservedObject var ui: MiniUIState
    let onExit: () -> Void

    private var maxTextWidth: CGFloat {
        max(40, model.side - 72)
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
                HStack(spacing: 6) {
                    Text("双击返回")
                    Rectangle()
                        .fill(Color.white.opacity(0.25))
                        .frame(width: 1, height: 9)
                    Text("滚轮调整进度条")
                }
                .font(.system(size: 10, weight: .medium))
                .foregroundColor(Color.white.opacity(0.76))
                .lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        // 不让标题文字参与命中测试：否则悬浮层出现后点到歌名/歌手上会被 SwiftUI 吞掉，
        // 表现为「点空」且无法拖动/双击返回。悬停截断提示由窗口级 hover 状态驱动。
        .allowsHitTesting(false)
        .animation(.easeOut(duration: 0.16), value: ui.showExitHint)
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
                        .font(.system(size: active ? 12.5 : 11.5, weight: active ? .semibold : .regular))
                        .foregroundColor(active ? .white : Color.white.opacity(0.42))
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
            .opacity(hovering ? 1 : 0.4)
            .animation(.easeOut(duration: 0.2), value: hovering)
        }
        .frame(height: 16)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
        .allowsHitTesting(false)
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
                            .foregroundColor(.white)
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
                        .foregroundColor(.white)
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

/// 原生 AppKit 拖动区域：自己跟踪屏幕坐标移动窗口，而不是调用系统 NSWindow.performDrag。
/// 系统窗口拖动会在桌面小组件、窗口边缘或 macOS 窗口平铺/吸附区域附近出现磁吸占位、弹回或避让；
/// 手动 setFrameOrigin 是 1:1 跟手移动，不与桌面小组件/其他窗口抢位置，也不触发系统平铺。
private class MiniWindowDragNSView: NSView {
    var onDoubleClick: (() -> Void)?
    var onDragEnded: (() -> Void)?

    private var dragStartScreen: NSPoint?
    private var dragStartOrigin: NSPoint?
    private var didMove = false

    override var acceptsFirstResponder: Bool { false }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    func screenPoint(for event: NSEvent) -> NSPoint {
        if let window {
            return window.convertPoint(toScreen: event.locationInWindow)
        }
        return NSEvent.mouseLocation
    }

    override func mouseDown(with event: NSEvent) {
        guard event.buttonNumber == 0 else { return }
        if event.clickCount >= 2 {
            dragStartScreen = nil
            dragStartOrigin = nil
            didMove = false
            onDoubleClick?()
            return
        }
        guard let window else { return }
        dragStartScreen = screenPoint(for: event)
        dragStartOrigin = window.frame.origin
        didMove = false
    }

    override func mouseDragged(with event: NSEvent) {
        guard let window, let startScreen = dragStartScreen, let startOrigin = dragStartOrigin else { return }
        let current = screenPoint(for: event)
        let dx = current.x - startScreen.x
        let dy = current.y - startScreen.y
        if !didMove {
            guard abs(dx) + abs(dy) >= 1.5 else { return }
            didMove = true
        }
        window.setFrameOrigin(NSPoint(
            x: (startOrigin.x + dx).rounded(),
            y: (startOrigin.y + dy).rounded()
        ))
    }

    override func mouseUp(with event: NSEvent) {
        let moved = didMove
        dragStartScreen = nil
        dragStartOrigin = nil
        didMove = false
        if moved {
            onDragEnded?()
        }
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

/// 外层命中缓冲层：盖在宿主视图之上，只认领可见圆角卡片之外的点（四边 10px 缓冲、
/// 圆角外楔形、播放列表上方间隙与右侧缓冲），内部仍全部交给 SwiftUI 与内部缩放手柄。
/// 这些点之前会落到根宿主视图无响应区域甚至窗口外，表现为「点空 / 点穿到背面」。
private final class MiniHitSlopNSView: MiniWindowDragNSView {
    var geometryProvider: (() -> MiniSlopGeometry)?
    var onResizeChanged: ((MiniResizeHandle, NSPoint) -> Void)?
    var onResizeEnded: (() -> Void)?
    private var activeHandle: MiniResizeHandle?

    private func geometry() -> MiniSlopGeometry? {
        geometryProvider?()
    }

    private func insideVisual(_ local: NSPoint) -> Bool {
        guard let geometry = geometry() else { return true }
        if miniRoundedContains(local, in: miniWindowAlbumRect(geometry), radius: kMiniCornerRadius) {
            return true
        }
        if geometry.showQueue,
           miniRoundedContains(local, in: miniWindowQueueRect(geometry), radius: 16) {
            return true
        }
        return false
    }

    override func hitTest(_ point: NSPoint) -> NSView? {
        let local: NSPoint
        if let superview {
            local = convert(point, from: superview)
        } else {
            local = point
        }
        guard bounds.contains(local), !insideVisual(local) else { return nil }
        return self
    }

    override func mouseDown(with event: NSEvent) {
        guard event.buttonNumber == 0 else { return }
        let local = convert(event.locationInWindow, from: nil)
        if let geometry = geometry(),
           let handle = miniSlopResizeHandle(at: local, geometry: geometry) {
            activeHandle = handle
            handle.cursor().set()
            onResizeChanged?(handle, screenPoint(for: event))
            return
        }
        activeHandle = nil
        NSCursor.arrow.set()
        super.mouseDown(with: event)
    }

    override func mouseDragged(with event: NSEvent) {
        if let handle = activeHandle {
            onResizeChanged?(handle, screenPoint(for: event))
            return
        }
        super.mouseDragged(with: event)
    }

    override func mouseUp(with event: NSEvent) {
        if activeHandle != nil {
            activeHandle = nil
            onResizeEnded?()
            return
        }
        super.mouseUp(with: event)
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
        .padding(kMiniHitSlop)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .center)
        .background(Color.clear)
        .environment(\.colorScheme, .dark)
        .preferredColorScheme(.dark)
        // 根视图不再挂 hover / 标题提示动画：根级隐式动画会把封面 Image 和 clipShape
        // 一起纳入动画事务，首次 hover 时偶发封面错位/撕裂一帧。只保留队列显隐动画，
        // 封面层另用 transaction 隔离。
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
                .clipShape(RoundedRectangle(cornerRadius: kMiniCornerRadius, style: .continuous))
            }
            MiniProgressBarView(
                fraction: model.progressFraction,
                hovering: ui.hovering
            )
            // 缩放热区放在悬浮控制层之下：右侧空白边仍优先缩放，
            // 但右上角返回键 / 底部控制键位于更上层，永远不会被缩放热区截走点击。
            ResizeHandlesOverlay(
                side: model.side,
                onDrag: actions.onResizeChanged,
                onEnd: actions.onResizeEnded
            )
            // 悬浮控制层常驻、只切 opacity / hitTesting：玻璃按钮不随 hover 反复销毁重建。
            // 裁切放在动画修饰器外层，悬浮层单独裁切，不和封面共用同一个 clipShape 动画子树。
            hoverOverlay
                .opacity(ui.hovering ? 1 : 0.001)
                .animation(.easeOut(duration: 0.22), value: ui.hovering)
                .clipShape(RoundedRectangle(cornerRadius: kMiniCornerRadius, style: .continuous))
                .allowsHitTesting(ui.hovering)
                .accessibilityHidden(!ui.hovering)
        }
        .frame(width: model.side, height: model.side)
        .background(Color.clear)
        .contentShape(RoundedRectangle(cornerRadius: kMiniCornerRadius, style: .continuous))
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
                    .interpolation(model.isResizing ? .medium : .high)
                    .aspectRatio(contentMode: .fill)
                    .frame(width: model.side, height: model.side)
                    .clipped()
            } else {
                placeholder
            }
        }
        .frame(width: model.side, height: model.side)
        .clipShape(RoundedRectangle(cornerRadius: kMiniCornerRadius, style: .continuous))
        // 封面层显式剥离隐式动画事务：无论 hover / 队列动画如何触发，Image 与圆角裁切都不参与动画插值。
        .transaction { $0.animation = nil }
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
                        size: 36,
                        hoverScale: 1.07,
                        alwaysGlass: true,
                        action: actions.onExit
                    ) {
                        Image(systemName: "arrow.up.left.and.arrow.down.right")
                            .font(.system(size: 16, weight: .semibold))
                    }
                }
                // 返回键与喜欢键同为 36px 圆，距上边与右边都严格保持 12px
                .padding(.top, 12)
                .padding(.leading, 12)
                .padding(.trailing, 12)

                Spacer()

                controlsRow
                    .padding(.bottom, controlsBottomPadding)
            }

            VStack(spacing: 0) {
                fullTitleTip
                Spacer()
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .padding(.top, 56)
            .opacity(ui.showFullTitleTip ? 1 : 0.001)
            .animation(.easeOut(duration: 0.16), value: ui.showFullTitleTip)
            .allowsHitTesting(false)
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

    /// 小尺寸下控制条会横跨到右下角缩放区的正上方，此时把控制条整体抬高到缩放手柄之上，
    /// 保证右下角留出一块完全不被喜欢键遮挡的缩放区域；默认 320 及以上保持底边距 20。
    private var controlsBottomPadding: CGFloat {
        miniControlsBottomPadding(side: model.side, showLyrics: model.showLyrics)
    }

    private var controlsRow: some View {
        HStack(spacing: 8) {
            MiniControlButton(
                ui: ui,
                hoverId: "playMode",
                help: playModeLabel(model.playMode),
                accessibilityLabel: playModeLabel(model.playMode),
                activeColor: model.playMode == "list" ? nil : model.accentForegroundColor,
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
                // 上一首/下一首改用描边符号并略缩一号，降低实心三角的厚重感；外圈玻璃圆尺寸保持不变
                Image(systemName: "backward.end")
                    .font(.system(size: 13, weight: .regular))
            }

            MiniControlButton(
                ui: ui,
                hoverId: "play",
                help: model.isPlaying ? "暂停" : "播放",
                accessibilityLabel: model.isPlaying ? "暂停" : "播放",
                size: 44,
                hoverScale: 1.08,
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
                Image(systemName: "forward.end")
                    .font(.system(size: 13, weight: .regular))
            }

            MiniControlButton(
                ui: ui,
                hoverId: "like",
                help: model.isLiked ? "取消喜欢" : "添加到喜欢",
                accessibilityLabel: model.isLiked ? "取消喜欢" : "添加到喜欢",
                activeColor: model.isLiked ? model.accentForegroundColor : nil,
                action: actions.onToggleLike
            ) {
                // 空心喜欢改用细字重，避免白色描边在封面上看起来过粗；已喜欢仍保留实心强调色
                Image(systemName: model.isLiked ? "heart.fill" : "heart")
                    .font(.system(size: 17, weight: model.isLiked ? .semibold : .light))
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
    var onMouseMoved: ((NSPoint) -> Void)?
    var onScrollWheel: ((NSEvent) -> Bool)?

    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }

    override func sendEvent(_ event: NSEvent) {
        if event.type == .scrollWheel, onScrollWheel?(event) == true {
            return
        }
        super.sendEvent(event)
        if event.type == .mouseMoved {
            onMouseMoved?(event.locationInWindow)
        }
    }
}

/// 宿主视图在非激活窗口下也接受第一下点击，避免切到别的 App 后第一下点按钮被吞掉。
private final class MiniHostingView<Content: View>: NSHostingView<Content> {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

/// 窗口内容容器：用覆盖整窗的 NSTrackingArea 接管鼠标移动 / 进出，
/// 保证贴着窗口最右、最下边缘时也能稳定切到缩放光标。
private final class MiniCursorContainerView: NSView {
    var onPointerMove: ((NSPoint?) -> Void)?
    private var pointerTrackingArea: NSTrackingArea?

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let pointerTrackingArea {
            removeTrackingArea(pointerTrackingArea)
        }
        let area = NSTrackingArea(
            rect: .zero,
            options: [.mouseMoved, .mouseEnteredAndExited, .activeAlways, .inVisibleRect, .enabledDuringMouseDrag],
            owner: self,
            userInfo: nil
        )
        addTrackingArea(area)
        pointerTrackingArea = area
    }

    override func mouseMoved(with event: NSEvent) {
        onPointerMove?(event.locationInWindow)
        super.mouseMoved(with: event)
    }

    override func mouseEntered(with event: NSEvent) {
        onPointerMove?(event.locationInWindow)
        super.mouseEntered(with: event)
    }

    override func mouseExited(with event: NSEvent) {
        onPointerMove?(nil)
        super.mouseExited(with: event)
    }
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
    private var cursorResizeHandle: MiniResizeHandle?
    private var keyMonitor: Any?
    /// 面板显示 / 淡出动画的令牌：新的 show / present 会取消旧的淡出收尾，避免误 orderOut。
    private var visibilityToken = 0
    private var isFadeOutInProgress = false
    // 专辑框内滚轮调进度：先本地预览，停下 200ms 后 seek，等待后端回位期间不被旧进度覆盖
    private var wheelSeekGeneration: UInt = 0
    private var wheelSeekTimer: DispatchWorkItem?
    private var wheelReleaseTimer: DispatchWorkItem?
    private var wheelPreviewPosition: Double?
    private var wheelPreviewDuration: Double = 0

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

    /// 窗口 frame 比可见内容每边大 kMiniHitSlop；模型 side / totalHeight 始终是可见尺寸。
    private var windowSize: NSSize {
        NSSize(
            width: model.side + kMiniHitSlop * 2,
            height: model.totalHeight + kMiniHitSlop * 2
        )
    }

    private func slopGeometry() -> MiniSlopGeometry {
        MiniSlopGeometry(
            side: model.side,
            totalHeight: model.totalHeight,
            showQueue: model.showQueue,
            showLyrics: model.showLyrics
        )
    }

    private func visualTopLeft(of frame: NSRect) -> (x: CGFloat, top: CGFloat) {
        (frame.minX + kMiniHitSlop, frame.maxY - kMiniHitSlop)
    }

    private func resetCursorState() {
        cursorResizeHandle = nil
        NSCursor.arrow.set()
    }

    private func updateCursor(at windowPoint: NSPoint?) {
        guard let panel = window, panel.isVisible, panel.alphaValue > 0.05 else {
            if cursorResizeHandle != nil {
                resetCursorState()
            }
            return
        }
        guard let windowPoint else {
            if cursorResizeHandle != nil {
                resetCursorState()
            }
            return
        }
        let handle = miniCursorResizeHandle(at: windowPoint, geometry: slopGeometry())
        guard handle != cursorResizeHandle else { return }
        cursorResizeHandle = handle
        if let handle {
            handle.cursor().set()
        } else {
            NSCursor.arrow.set()
        }
    }

    func show(json: String) -> Int32 {
        guard let snapshot = decode(json) else { return 0 }
        model.apply(snapshot)
        // 每次重新打开 Mini 都从最小形态开始；本次会话里用户拉大后的尺寸在窗口存续期间保留。
        if model.side != kMiniDefaultSide {
            model.setSide(kMiniDefaultSide)
            saveSide(kMiniDefaultSide)
        }
        ui.reset()
        clearResizeState()
        cancelWheelPreview()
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
        showPanel(panel)
        miniLog("show side=\(Int(model.side)) queue=\(model.showQueue) lyrics=\(model.showLyrics) title=\(model.title)")
        return 1
    }

    func update(json: String) -> Int32 {
        guard let snapshot = decode(json) else { return 0 }
        let wasShowingQueue = model.showQueue
        let previousTitle = model.title
        let previousArtist = model.artist
        model.apply(snapshot)
        if previousTitle != model.title || previousArtist != model.artist {
            cancelWheelPreview()
        }
        if let panel = window, wasShowingQueue != model.showQueue {
            resizeWindowToContent(panel, animated: panel.isVisible)
        }
        return 1
    }

    func progress(position: Double, duration: Double) -> Int32 {
        if wheelPreviewPosition != nil {
            if duration.isFinite, duration > 0, abs(duration - wheelPreviewDuration) >= 0.05 {
                cancelWheelPreview()
                model.applyProgress(position: position, duration: duration)
            } else {
                model.applyProgress(position: position, duration: duration, preservePosition: true)
            }
            return 1
        }
        model.applyProgress(position: position, duration: duration)
        return 1
    }

    private func cancelWheelPreview() {
        wheelSeekGeneration &+= 1
        wheelSeekTimer?.cancel()
        wheelSeekTimer = nil
        wheelReleaseTimer?.cancel()
        wheelReleaseTimer = nil
        wheelPreviewPosition = nil
        wheelPreviewDuration = 0
    }

    /// 专辑框内滚轮：与主界面一致，只按方向每次 ±0.5s 先预览进度条，停下 200ms 后才 seek。
    private func handleScrollWheel(_ event: NSEvent) -> Bool {
        guard let panel = window, panel.isVisible, panel.alphaValue > 0.05 else { return false }
        let local = event.locationInWindow
        let geometry = slopGeometry()
        guard miniRoundedContains(local, in: miniWindowAlbumRect(geometry), radius: kMiniCornerRadius) else {
            return false
        }
        let deltaY = event.scrollingDeltaY != 0 ? event.scrollingDeltaY : event.deltaY
        guard deltaY.isFinite, deltaY != 0 else { return true }
        let total = model.duration
        guard total.isFinite, total > 0 else { return true }
        let step = deltaY > 0 ? -kMiniWheelSeekStepSeconds : kMiniWheelSeekStepSeconds
        let base = wheelPreviewPosition ?? model.position
        let target = min(total, max(0, base + step))
        wheelPreviewPosition = target
        wheelPreviewDuration = total
        model.previewPosition(target)
        wheelSeekGeneration &+= 1
        let generation = wheelSeekGeneration
        wheelSeekTimer?.cancel()
        wheelReleaseTimer?.cancel()
        wheelReleaseTimer = nil
        let item = DispatchWorkItem { [weak self] in
            guard let self, self.wheelSeekGeneration == generation else { return }
            self.wheelSeekTimer = nil
            self.commitWheelSeek(generation: generation)
        }
        wheelSeekTimer = item
        DispatchQueue.main.asyncAfter(deadline: .now() + kMiniWheelSeekDelay, execute: item)
        return true
    }

    private func commitWheelSeek(generation: UInt) {
        guard wheelSeekGeneration == generation, let target = wheelPreviewPosition else { return }
        let total = model.duration > 0 ? model.duration : wheelPreviewDuration
        guard total.isFinite, total > 0 else {
            cancelWheelPreview()
            return
        }
        let fraction = min(1, max(0, target / total))
        sendAction("seek", extra: ["fraction": fraction])
        let item = DispatchWorkItem { [weak self] in
            guard let self, self.wheelSeekGeneration == generation else { return }
            self.wheelReleaseTimer = nil
            self.wheelPreviewPosition = nil
            self.wheelPreviewDuration = 0
        }
        wheelReleaseTimer = item
        DispatchQueue.main.asyncAfter(deadline: .now() + kMiniWheelSeekReleaseDelay, execute: item)
    }

    /// 托盘 / Dock / 点 Dock 图标唤回当前界面时，恢复已被主窗口隐藏流程让出前台的原生 Mini：
    /// 不重建面板、不重置状态，只把现有面板置前并聚焦。
    func present() -> Int32 {
        guard let panel = window else { return 0 }
        showPanel(panel)
        miniLog("present")
        return 1
    }

    /// 右键菜单 / Dock「最小化」：不调用系统 miniaturize（避免台前调度先把面板收进左侧），
    /// 直接淡出并 orderOut 隐藏；托盘 / Dock「显示界面」经 present() 恢复。
    func minimize() -> Int32 {
        guard let panel = window else { return 0 }
        saveTopLeft(panel.frame)
        clearResizeState()
        resetCursorState()
        cancelWheelPreview()
        ui.reset()
        _ = fadeOutPanel(panel, duration: 0.16)
        miniLog("minimize fade-hide")
        return 1
    }

    func hide() -> Int32 {
        guard let panel = window else { return 1 }
        ui.reset()
        clearResizeState()
        resetCursorState()
        cancelWheelPreview()
        if panel.isVisible {
            saveTopLeft(panel.frame)
            miniLog("hide")
            _ = fadeOutPanel(panel, duration: 0.12)
        } else {
            visibilityToken += 1
            isFadeOutInProgress = false
            panel.alphaValue = 1
            panel.orderOut(nil)
        }
        return 1
    }

    /// 显示并聚焦面板：隐藏状态下淡入；从淡出中途唤回时从当前透明度平滑恢复。
    private func showPanel(_ panel: NSWindow) {
        visibilityToken += 1
        isFadeOutInProgress = false
        cursorResizeHandle = nil
        if panel.isMiniaturized {
            panel.deminiaturize(nil)
        }
        if panel.isVisible && panel.alphaValue >= 0.99 {
            panel.alphaValue = 1
            panel.orderFrontRegardless()
            panel.makeKey()
            activateApp()
            return
        }
        if !panel.isVisible || panel.alphaValue <= 0.01 {
            panel.alphaValue = 0
        }
        panel.orderFrontRegardless()
        panel.makeKey()
        activateApp()
        NSAnimationContext.runAnimationGroup { context in
            context.duration = 0.16
            context.timingFunction = CAMediaTimingFunction(name: .easeOut)
            panel.animator().alphaValue = 1
        }
    }

    /// 淡出后隐藏面板；不触发系统最小化动画与台前调度缩略图。
    @discardableResult
    private func fadeOutPanel(_ panel: NSWindow, duration: TimeInterval) -> Bool {
        if !panel.isVisible {
            visibilityToken += 1
            isFadeOutInProgress = false
            panel.alphaValue = 1
            return false
        }
        if isFadeOutInProgress { return true }
        visibilityToken += 1
        let token = visibilityToken
        isFadeOutInProgress = true
        NSAnimationContext.runAnimationGroup({ context in
            context.duration = duration
            context.timingFunction = CAMediaTimingFunction(name: .easeIn)
            panel.animator().alphaValue = 0
        }, completionHandler: { [weak self, weak panel] in
            guard let self, let panel, self.window === panel else { return }
            guard self.visibilityToken == token else { return }
            panel.orderOut(nil)
            panel.alphaValue = 1
            self.isFadeOutInProgress = false
            self.resetCursorState()
        })
        return true
    }

    func isVisible() -> Int32 {
        (window?.isVisible == true) ? 1 : 0
    }

    /// 手动拖动结束后的收尾：只记住位置，不再把窗口拉回/弹到屏幕中央。
    func endWindowDrag() {
        guard let panel = window else { return }
        saveTopLeft(panel.frame)
        let visual = visualTopLeft(of: panel.frame)
        sendDebugLog("dragEnd x=\(Int(visual.x.rounded())) top=\(Int(visual.top.rounded())) side=\(Int(model.side)) queue=\(model.showQueue)")
    }

    func resizeWindow(handle: MiniResizeHandle, mouse: NSPoint) {
        guard let panel = window else { return }
        if resizeStartMouse == nil {
            activeResizeHandle = handle
            resizeStartMouse = mouse
            resizeStartFrame = panel.frame
            resizeStartSide = model.side
            model.setResizing(true)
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
        // 仅右侧 / 右下角可缩放：可见卡片左上角固定，窗口 frame 含四边命中缓冲。
        let newWindowWidth = newSide + kMiniHitSlop * 2
        let newWindowHeight = newSide + extent + kMiniHitSlop * 2
        let newFrame = NSRect(
            x: startFrame.minX,
            y: startFrame.maxY - newWindowHeight,
            width: newWindowWidth,
            height: newWindowHeight
        )
        model.setSide(newSide)
        // display: true —— 拖动过程中每帧即时重绘，避免 display:false 导致窗口卡住、松手才跳变。
        panel.setFrame(newFrame, display: true)
    }

    func endWindowResize() {
        guard resizeStartMouse != nil || activeResizeHandle != nil else { return }
        clearResizeState()
        guard let panel = window else { return }
        panel.displayIfNeeded()
        saveSide(model.side)
        saveTopLeft(panel.frame)
        miniLog("resize side=\(Int(model.side))")
        let visual = visualTopLeft(of: panel.frame)
        sendDebugLog("resizeEnd side=\(Int(model.side)) queue=\(model.showQueue) x=\(Int(visual.x.rounded())) top=\(Int(visual.top.rounded()))")
    }

    private func rawSideDelta(handle: MiniResizeHandle, dx: CGFloat, dy: CGFloat) -> CGFloat {
        switch handle {
        case .e:
            return dx
        case .se:
            // 右下角：只要有一个分量朝外（向右 / 向下）就按较大的朝外分量放大，
            // 只有两个分量都朝内才收缩；避免贴着右边向右拖时稍微上飘就反向缩小。
            let grow = max(dx, -dy)
            if grow >= 0 { return grow }
            return min(dx, -dy)
        }
    }

    private func clearResizeState() {
        resizeStartMouse = nil
        resizeStartFrame = nil
        resizeStartSide = nil
        activeResizeHandle = nil
        model.setResizing(false)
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
            onQueueSelect: { [weak self] index in
                self?.sendAction("play_queue_index", extra: ["index": index])
            },
            onHideQueue: { [weak self] in self?.sendAction("hide_queue") },
            onDragEnded: { [weak self] in self?.endWindowDrag() },
            onResizeChanged: { [weak self] handle, point in self?.resizeWindow(handle: handle, mouse: point) },
            onResizeEnded: { [weak self] in self?.endWindowResize() }
        )
    }

    private func ensureWindow() -> MiniPanelWindow {
        if let existing = window { return existing }

        let initialSize = windowSize
        let panel = MiniPanelWindow(
            contentRect: NSRect(origin: .zero, size: initialSize),
            // 无边框面板；最小化走自身的淡出隐藏，不进入系统最小化 / 台前调度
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
        // 作为独立常驻小窗盖在普通窗口与桌面小组件之上，不参与 Cmd+` 循环；
        // 关闭系统默认帧动画，手动拖动/缩放时直接跟手。
        panel.animationBehavior = .none
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]

        let container = MiniCursorContainerView(frame: NSRect(origin: .zero, size: initialSize))
        container.autoresizingMask = [.width, .height]
        container.wantsLayer = true
        container.layer?.backgroundColor = NSColor.clear.cgColor

        let root = NativeMiniRootView(model: model, ui: ui, actions: makeActions())
        let host = MiniHostingView(rootView: root)
        host.frame = container.bounds
        host.autoresizingMask = [.width, .height]
        host.wantsLayer = true
        host.layer?.backgroundColor = NSColor.clear.cgColor
        container.addSubview(host)

        // 外层命中缓冲层：位于宿主之上、右键层之下，只认领可见圆角卡片之外的点。
        let slop = MiniHitSlopNSView(frame: container.bounds)
        slop.autoresizingMask = [.width, .height]
        slop.geometryProvider = { [weak self] in
            self?.slopGeometry() ?? MiniSlopGeometry(
                side: kMiniDefaultSide,
                totalHeight: kMiniDefaultSide,
                showQueue: false,
                showLyrics: false
            )
        }
        slop.onDoubleClick = { [weak self] in self?.sendExit() }
        slop.onDragEnded = { [weak self] in self?.endWindowDrag() }
        slop.onResizeChanged = { [weak self] handle, point in
            self?.resizeWindow(handle: handle, mouse: point)
        }
        slop.onResizeEnded = { [weak self] in self?.endWindowResize() }
        container.addSubview(slop)

        let rightClick = RightClickOverlayView(frame: container.bounds)
        rightClick.autoresizingMask = [.width, .height]
        rightClick.onRightClick = { [weak self] point in
            self?.handleRightClick(point)
        }
        container.addSubview(rightClick)

        container.onPointerMove = { [weak self] point in
            self?.updateCursor(at: point)
        }
        panel.onMouseMoved = { [weak self] point in
            self?.updateCursor(at: point)
        }
        panel.onScrollWheel = { [weak self] event in
            self?.handleScrollWheel(event) ?? false
        }

        panel.contentView = container
        window = panel
        return panel
    }

    private func handleRightClick(_ point: NSPoint) {
        sendAction("context_menu", extra: ["x": Double(point.x), "y": Double(point.y)])
    }

    private func placeWindowInitially(_ panel: NSWindow) {
        let size = windowSize
        if let saved = loadSavedTopLeft() {
            // 保存的是可见卡片左上角；窗口 frame 向外多出 kMiniHitSlop。
            let frame = NSRect(
                x: saved.x - kMiniHitSlop,
                y: saved.top + kMiniHitSlop - size.height,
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
        let size = windowSize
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
        let screen = screenForFrame(frame) ?? NSScreen.main ?? NSScreen.screens.first
        let visible = screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
        let minVisible: CGFloat = 48
        var x = frame.minX
        var y = frame.minY
        if frame.maxX < visible.minX + minVisible {
            x = visible.minX + minVisible - frame.width
        } else if frame.minX > visible.maxX - minVisible {
            x = visible.maxX - minVisible
        }
        if frame.maxY < visible.minY + minVisible {
            y = visible.minY + minVisible - frame.height
        } else if frame.minY > visible.maxY - minVisible {
            y = visible.maxY - minVisible
        }
        return NSRect(x: x, y: y, width: frame.width, height: frame.height)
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
        let visual = visualTopLeft(of: frame)
        let defaults = UserDefaults.standard
        defaults.set(Double(visual.x.rounded()), forKey: kPositionXDefaultsKey)
        defaults.set(Double(visual.top.rounded()), forKey: kPositionTopDefaultsKey)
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
        clearResizeState()
        resetCursorState()
        cancelWheelPreview()
        guard let panel = window else {
            sendAction("exit")
            return
        }
        saveTopLeft(panel.frame)
        miniLog("exit")
        _ = fadeOutPanel(panel, duration: 0.14)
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