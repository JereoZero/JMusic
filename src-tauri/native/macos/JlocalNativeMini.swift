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
/// 上一首/下一首点击滚动：22px 字形外加 4px 渐隐羽化窗，避免硬裁切把三角切成卡在边缘的竖线。
private let kMiniSkipGlyphSize: CGFloat = 22
private let kMiniSkipMaskFeather: CGFloat = 4
private let kMiniSkipTravel: CGFloat = kMiniSkipGlyphSize + kMiniSkipMaskFeather

// 方向 C：弹性交叉淡入强化。面板内容图层做缩放 + 轻微位移，窗口 alpha 淡入淡出；
// 主窗口由 Rust 侧同时用 NSWindow alphaValue 淡出/淡入。
// 透明度与弹性变换分开计时：主窗先快速让出（easeOut），面板稍后再淡入（延迟 40ms），
// 避免两个窗口在同一位置长时间各占一半透明度造成双重曝光；缩放过冲仍保留可见的弹性落位。
private let kMiniEnterDuration: TimeInterval = 0.34
private let kMiniEnterStartScale: CGFloat = 0.88
private let kMiniEnterStartOffsetY: CGFloat = -8
private let kMiniEnterFadeDelay: TimeInterval = 0.04
private let kMiniEnterFadeDuration: TimeInterval = 0.22
private let kMiniExitDuration: TimeInterval = 0.18
private let kMiniExitEndScale: CGFloat = 0.94
private let kMiniExitEndOffsetY: CGFloat = 6
private let kMiniExitFadeDuration: TimeInterval = 0.14
private let kMiniFadeInDuration: TimeInterval = 0.16
private let kMiniHideDuration: TimeInterval = 0.12
private let kMiniMinimizeDuration: TimeInterval = 0.16
private let kMiniReducedMotionDuration: TimeInterval = 0.16

private struct MiniMotionCurve {
    let x1: Double
    let y1: Double
    let x2: Double
    let y2: Double

    /// 求 cubic-bezier(x1,y1,x2,y2) 在横轴 t 处的纵轴进度；y 允许 >1 形成轻微过冲。
    func value(at t: Double) -> Double {
        let target = min(1, max(0, t))
        var lo = 0.0
        var hi = 1.0
        for _ in 0..<10 {
            let mid = (lo + hi) / 2
            let x = cubic(mid, x1, x2)
            if x < target { lo = mid } else { hi = mid }
        }
        let u = (lo + hi) / 2
        return cubic(u, y1, y2)
    }

    private func cubic(_ u: Double, _ p1: Double, _ p2: Double) -> Double {
        let inv = 1 - u
        return 3 * inv * inv * u * p1 + 3 * inv * u * u * p2 + u * u * u
    }
}

// easeOutBack 弹性曲线：峰值约 1.10（落位时约 +1.2% 缩放过冲），收尾平滑回 1。
private let kMiniEnterCurve = MiniMotionCurve(x1: 0.34, y1: 1.56, x2: 0.64, y2: 1.0)
// 退场缩放/上浮曲线：先缓后急地吸走；透明度另用 easeOut 提前淡出，缩短两窗重叠。
private let kMiniExitCurve = MiniMotionCurve(x1: 0.4, y1: 0.0, x2: 1.0, y2: 1.0)
private let kMiniEaseOutCurve = MiniMotionCurve(x1: 0.0, y1: 0.0, x2: 0.58, y2: 1.0)

private struct PanelMotionState {
    let token: Int
    let startTime: CFTimeInterval
    let duration: TimeInterval
    let fromScale: CGFloat
    let toScale: CGFloat
    let fromOffsetY: CGFloat
    let toOffsetY: CGFloat
    let fromAlpha: CGFloat
    let toAlpha: CGFloat
    let curve: MiniMotionCurve
    let fadeDelay: TimeInterval
    let fadeDuration: TimeInterval
    let fadeCurve: MiniMotionCurve
    let hidesOnEnd: Bool

    /// 变换与透明度分开计时，动画总时长取两者较晚结束的一段。
    var totalDuration: TimeInterval { max(duration, fadeDelay + fadeDuration) }
}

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

    /// 封面 / 深色表面上的前景强调色：保留主题强调色本身，不再统一混白 12%（会把红/粉等颜色漂浅）。
    /// 仅对接近纯黑的极暗强调色兜底：相对亮度低于 0.18 时混白到约 0.24，避免深色背景上难辨认。
    func vividForDarkSurface() -> MiniHexColor {
        guard relativeLuminance < 0.18 else { return self }
        func mixedWhite(_ base: MiniHexColor, _ t: Double) -> MiniHexColor {
            MiniHexColor(
                r: base.r + (1 - base.r) * t,
                g: base.g + (1 - base.g) * t,
                b: base.b + (1 - base.b) * t,
                a: base.a
            )
        }
        var low = 0.0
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
    @Published var coverImage: CGImage?
    @Published var accentColor: Color = Color(red: 0.27, green: 0.52, blue: 0.98)
    /// 前景强调色：保留主题色相与原始饱和度，仅对过暗颜色做最低亮度兜底。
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
    /// 正在拖动缩放窗口（保留状态标记，供其他交互分支使用）。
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

    private static func decodeCover(_ dataUrl: String?) -> CGImage? {
        guard let dataUrl, let comma = dataUrl.firstIndex(of: ",") else { return nil }
        let base64 = String(dataUrl[dataUrl.index(after: comma)...])
        guard let data = Data(base64Encoded: base64, options: [.ignoreUnknownCharacters]),
              let image = NSImage(data: data),
              image.size.width > 0,
              image.size.height > 0 else {
            return nil
        }
        var proposedRect = NSRect(origin: .zero, size: image.size)
        return image.cgImage(forProposedRect: &proposedRect, context: nil, hints: nil)
    }
}

private final class MiniUIState: ObservableObject {
    @Published var hovering = false
    @Published var showExitHint = false
    @Published var showFullTitleTip = false
    @Published var hoveredControl: String? = nil

    // 控制键点击反馈状态（样式 6 关键帧；不依赖 SwiftUI @State 宏，避免 CLT 缺 SwiftUIMacros 插件）。
    @Published var playBounceScale: CGFloat = 1
    /// 右上角返回键：点击后与随机播放键一致的 260ms 轻弹，反馈结束再真正退出
    @Published var exitPopScale: CGFloat = 1
    @Published var modePopScale: CGFloat = 1
    @Published var likePopScale: CGFloat = 1
    @Published var prevOutgoingX: CGFloat = 0
    @Published var prevOutgoingOpacity: Double = 1
    @Published var prevIncomingX: CGFloat = kMiniSkipTravel
    @Published var prevIncomingOpacity: Double = 0
    @Published var nextOutgoingX: CGFloat = 0
    @Published var nextOutgoingOpacity: Double = 1
    @Published var nextIncomingX: CGFloat = -kMiniSkipTravel
    @Published var nextIncomingOpacity: Double = 0

    private var playGeneration = 0
    private var exitActionWorkItem: DispatchWorkItem?
    private var exitGeneration = 0
    private var modeGeneration = 0
    private var likeGeneration = 0
    private var prevGeneration = 0
    private var nextGeneration = 0

    private var reduceMotionEnabled: Bool {
        NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
    }

    private func runBounce(
        spec: MiniBounceSpec,
        isCurrent: @escaping () -> Bool,
        apply: @escaping (CGFloat) -> Void
    ) {
        if reduceMotionEnabled {
            apply(1)
            return
        }
        var reset = Transaction()
        reset.disablesAnimations = true
        withTransaction(reset) {
            apply(1)
        }
        var previousTime = 0.0
        for point in spec.points {
            let start = previousTime
            let duration = max(0.001, point.t - previousTime)
            previousTime = point.t
            DispatchQueue.main.asyncAfter(deadline: .now() + start) {
                guard isCurrent() else { return }
                withAnimation(
                    .timingCurve(
                        spec.curve.0, spec.curve.1, spec.curve.2, spec.curve.3,
                        duration: duration
                    )
                ) {
                    apply(point.scale)
                }
            }
        }
    }

    func pulsePlayBounce() {
        playGeneration += 1
        let gen = playGeneration
        runBounce(
            spec: .playBounce,
            isCurrent: { [weak self] in self?.playGeneration == gen }
        ) { [weak self] scale in
            self?.playBounceScale = scale
        }
    }

    func pulseExitPop(then action: @escaping () -> Void) {
        // 反馈期间重复点击只执行一次退出
        guard exitActionWorkItem == nil else { return }
        exitGeneration += 1
        let gen = exitGeneration
        runBounce(
            spec: .auxPop,
            isCurrent: { [weak self] in self?.exitGeneration == gen }
        ) { [weak self] scale in
            self?.exitPopScale = scale
        }
        let work = DispatchWorkItem { [weak self] in
            self?.exitActionWorkItem = nil
            action()
        }
        exitActionWorkItem = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.26, execute: work)
    }

    func auxPopScale(for hoverId: String) -> CGFloat {
        hoverId == "like" ? likePopScale : modePopScale
    }

    func pulseAuxPop(_ hoverId: String) {
        if hoverId == "like" {
            likeGeneration += 1
            let gen = likeGeneration
            runBounce(
                spec: .auxPop,
                isCurrent: { [weak self] in self?.likeGeneration == gen }
            ) { [weak self] scale in
                self?.likePopScale = scale
            }
        } else {
            modeGeneration += 1
            let gen = modeGeneration
            runBounce(
                spec: .auxPop,
                isCurrent: { [weak self] in self?.modeGeneration == gen }
            ) { [weak self] scale in
                self?.modePopScale = scale
            }
        }
    }

    func rollSkip(_ direction: MiniSkipDirection) {
        let travel = kMiniSkipTravel
        let sign = direction.sign
        if direction == .prev {
            prevGeneration += 1
            runSkipRoll(
                generation: prevGeneration,
                sign: sign,
                travel: travel,
                setOutgoing: { [weak self] x, opacity in
                    self?.prevOutgoingX = x
                    self?.prevOutgoingOpacity = opacity
                },
                setIncoming: { [weak self] x, opacity in
                    self?.prevIncomingX = x
                    self?.prevIncomingOpacity = opacity
                }
            )
        } else {
            nextGeneration += 1
            runSkipRoll(
                generation: nextGeneration,
                sign: sign,
                travel: travel,
                setOutgoing: { [weak self] x, opacity in
                    self?.nextOutgoingX = x
                    self?.nextOutgoingOpacity = opacity
                },
                setIncoming: { [weak self] x, opacity in
                    self?.nextIncomingX = x
                    self?.nextIncomingOpacity = opacity
                }
            )
        }
    }

    private func runSkipRoll(
        generation: Int,
        sign: CGFloat,
        travel: CGFloat,
        setOutgoing: @escaping (CGFloat, Double) -> Void,
        setIncoming: @escaping (CGFloat, Double) -> Void
    ) {
        if reduceMotionEnabled {
            setOutgoing(0, 1)
            setIncoming(-sign * travel, 0)
            return
        }
        var reset = Transaction()
        reset.disablesAnimations = true
        withTransaction(reset) {
            setOutgoing(0, 1)
            setIncoming(-sign * travel, 0)
        }
        DispatchQueue.main.async {
            guard generation == (sign < 0 ? self.prevGeneration : self.nextGeneration) else { return }
            withAnimation(.timingCurve(0.32, 0.72, 0, 1, duration: 0.137)) {
                setOutgoing(sign * travel, 0)
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1404) {
            guard generation == (sign < 0 ? self.prevGeneration : self.nextGeneration) else { return }
            withAnimation(.timingCurve(0.32, 0.72, 0, 1, duration: 0.22)) {
                setIncoming(0, 1)
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.38) {
            guard generation == (sign < 0 ? self.prevGeneration : self.nextGeneration) else { return }
            var done = Transaction()
            done.disablesAnimations = true
            withTransaction(done) {
                setOutgoing(0, 1)
                setIncoming(-sign * travel, 0)
            }
        }
    }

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
        playGeneration += 1
        exitGeneration += 1
        modeGeneration += 1
        likeGeneration += 1
        prevGeneration += 1
        nextGeneration += 1
        playBounceScale = 1
        exitPopScale = 1
        exitActionWorkItem?.cancel()
        exitActionWorkItem = nil
        modePopScale = 1
        likePopScale = 1
        prevOutgoingX = 0
        prevOutgoingOpacity = 1
        prevIncomingX = kMiniSkipTravel
        prevIncomingOpacity = 0
        nextOutgoingX = 0
        nextOutgoingOpacity = 1
        nextIncomingX = -kMiniSkipTravel
        nextIncomingOpacity = 0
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
    var size: CGFloat = 17

    var body: some View {
        Group {
            switch mode {
            case "loop":
                RepeatOneIcon(size: size)
            case "shuffle":
                ShuffleIcon(size: size)
            case "hot":
                // 与主界面相同的 Lucide Flame 轮廓，实心填充。
                LucideFlameIcon(size: size)
            default:
                // 顺序播放的 SF list.bullet 视觉偏宽大，单独收一点，与随机/单曲/热播图标观感齐平。
                Image(systemName: "list.bullet")
                    .font(.system(size: max(11, size - 2), weight: .semibold))
            }
        }
        .frame(width: size, height: size)
    }
}

/// 点击时的轻微按压反馈：缩小到 92%，松手回弹；不放大、不喧宾夺主。
private struct MiniPressButtonStyle: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var pressedScale: CGFloat = 0.92

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(reduceMotion ? 1 : (configuration.isPressed ? pressedScale : 1))
            .brightness(configuration.isPressed ? -0.04 : 0)
            .animation(
                reduceMotion ? nil : .spring(response: 0.22, dampingFraction: 0.72),
                value: configuration.isPressed
            )
    }
}

/// 控制键悬停 / 按压反馈：对齐样式 6 的 dock 缩放手感
/// （进入 260ms / 离开 560ms / 按压 100ms，cubic-bezier(0.22, 1, 0.36, 1)）。
private struct MiniControlButtonStyle: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let hovered: Bool
    let hoverScale: CGFloat
    let pressScale: CGFloat

    func makeBody(configuration: Configuration) -> some View {
        let targetScale: CGFloat = reduceMotion
            ? 1
            : (configuration.isPressed ? pressScale : (hovered ? hoverScale : 1))
        return configuration.label
            .scaleEffect(targetScale)
            .animation(
                reduceMotion
                    ? nil
                    : .timingCurve(
                        0.22, 1, 0.36, 1,
                        duration: configuration.isPressed ? 0.10 : (hovered ? 0.26 : 0.56)
                    ),
                value: configuration.isPressed
            )
            .animation(
                reduceMotion
                    ? nil
                    : .timingCurve(0.22, 1, 0.36, 1, duration: hovered ? 0.26 : 0.56),
                value: hovered
            )
    }
}

private enum MiniControlSurface {
    case glass
    case bare
}

/// Mini 控制键通用底：玻璃圆 / 暗色半透明圆 / 裸图标三种形态。
/// 图标统一单层轻投影；暗圆不做玻璃，保持与歌词 6 的辅助键一致。
private struct MiniControlButton<Content: View>: View {
    @ObservedObject var ui: MiniUIState
    let hoverId: String
    let help: String
    let accessibilityLabel: String
    let size: CGFloat
    let hitExpansion: CGFloat
    let hoverScale: CGFloat
    let pressScale: CGFloat
    let activeColor: Color?
    let surface: MiniControlSurface
    let action: () -> Void
    let content: (Bool) -> Content

    init(
        ui: MiniUIState,
        hoverId: String,
        help: String,
        accessibilityLabel: String,
        size: CGFloat = 38,
        hitExpansion: CGFloat = 0,
        hoverScale: CGFloat = 1.08,
        pressScale: CGFloat = 0.90,
        activeColor: Color? = nil,
        surface: MiniControlSurface = .glass,
        action: @escaping () -> Void,
        @ViewBuilder content: @escaping (Bool) -> Content
    ) {
        self.ui = ui
        self.hoverId = hoverId
        self.help = help
        self.accessibilityLabel = accessibilityLabel
        self.size = size
        self.hitExpansion = hitExpansion
        self.hoverScale = hoverScale
        self.pressScale = pressScale
        self.activeColor = activeColor
        self.surface = surface
        self.action = action
        self.content = content
    }

    private var isHovered: Bool {
        ui.hoveredControl == hoverId
    }

    var body: some View {
        Button(action: action) {
            ZStack {
                background
                content(isHovered)
                    .foregroundColor(activeColor ?? .white)
                    .shadow(
                        color: Color.black.opacity(surface == .glass ? 0.26 : 0.38),
                        radius: 2,
                        x: 0,
                        y: 1
                    )
            }
            .frame(width: size, height: size)
            // 透明命中框可大于视觉圆（右上返回键 36→44pt），但不改变视觉尺寸；
            // 用 Rect 而不是 Circle，方形控件四角与圆缘外侧也能稳定点中，避免漏到下方拖拽/缩放层。
            .frame(width: size + hitExpansion * 2, height: size + hitExpansion * 2)
            .contentShape(Rectangle())
        }
        .buttonStyle(
            MiniControlButtonStyle(
                hovered: isHovered,
                hoverScale: hoverScale,
                pressScale: pressScale
            )
        )
        .onHover { inside in
            ui.setControlHover(hoverId, inside: inside)
        }
        .help(help)
        .accessibilityLabel(accessibilityLabel)
    }

    @ViewBuilder
    private var background: some View {
        switch surface {
        case .glass:
            GlassCircleBackground(size: size)
                .allowsHitTesting(false)
        case .bare:
            EmptyView()
        }
    }
}

/// 一次性弹性缩放反馈（样式 6 的 Bounce / Aux Pop 关键帧曲线）。
private struct MiniBounceSpec {
    let points: [(t: Double, scale: CGFloat)]
    let curve: (Double, Double, Double, Double)

    static let playBounce = MiniBounceSpec(
        points: [
            (0.0756, 0.84),
            (0.2016, 1.14),
            (0.2940, 0.965),
            (0.3612, 1.025),
            (0.4200, 1.0)
        ],
        curve: (0.3, 0.7, 0.4, 1)
    )

    static let auxPop = MiniBounceSpec(
        points: [
            (0.0780, 0.90),
            (0.1768, 1.07),
            (0.2600, 1.0)
        ],
        curve: (0.22, 1, 0.36, 1)
    )
}

private enum MiniSkipDirection {
    case prev
    case next

    var sign: CGFloat {
        self == .prev ? -1 : 1
    }
}

/// 上一首 / 下一首双实心圆角三角（与歌词 6 `AppleSkipIcon` 的 24×24 路径一致）。
private struct MiniAppleSkipIcon: View {
    let direction: MiniSkipDirection

    var body: some View {
        Canvas { context, size in
            let scale = size.width / 24.0
            var path = Path()
            func triangle(_ x1: CGFloat, _ y1: CGFloat, _ x2: CGFloat, _ y2: CGFloat, _ x3: CGFloat, _ y3: CGFloat) {
                path.move(to: CGPoint(x: x1 * scale, y: y1 * scale))
                path.addLine(to: CGPoint(x: x2 * scale, y: y2 * scale))
                path.addLine(to: CGPoint(x: x3 * scale, y: y3 * scale))
                path.closeSubpath()
            }
            if direction == .next {
                triangle(2, 6.8, 11, 12, 2, 17.2)
                triangle(13.2, 6.8, 22.2, 12, 13.2, 17.2)
            } else {
                triangle(22, 6.8, 13, 12, 22, 17.2)
                triangle(10.8, 6.8, 1.8, 12, 10.8, 17.2)
            }
            context.fill(path, with: .color(.white))
            context.stroke(
                path,
                with: .color(.white),
                style: StrokeStyle(
                    lineWidth: 2.5 * scale,
                    lineCap: .round,
                    lineJoin: .round
                )
            )
        }
    }
}

/// 上一首 / 下一首点击滚动：旧图标沿方向滚出，新图标从反侧滚入（总 360ms，样式 6 曲线）。
private struct MiniAppleSkipGlyph: View {
    @ObservedObject var ui: MiniUIState
    let direction: MiniSkipDirection
    let size: CGFloat
    let hovered: Bool

    private var outgoingX: CGFloat {
        direction == .prev ? ui.prevOutgoingX : ui.nextOutgoingX
    }

    private var outgoingOpacity: Double {
        direction == .prev ? ui.prevOutgoingOpacity : ui.nextOutgoingOpacity
    }

    private var incomingX: CGFloat {
        direction == .prev ? ui.prevIncomingX : ui.nextIncomingX
    }

    private var incomingOpacity: Double {
        direction == .prev ? ui.prevIncomingOpacity : ui.nextIncomingOpacity
    }

    var body: some View {
        ZStack {
            MiniAppleSkipIcon(direction: direction)
                .frame(width: size, height: size)
                .offset(x: incomingX)
                .opacity(incomingOpacity)
                .zIndex(0)
            MiniAppleSkipIcon(direction: direction)
                .frame(width: size, height: size)
                .offset(x: outgoingX)
                .opacity(outgoingOpacity)
                .zIndex(1)
        }
        // 滚动窗比 22px 字形左右各宽 4px，并在这 4px 内渐隐到透明；
        // 字形滑到边缘时是淡出而不是被矩形框切出一直贴着边缘的竖线。
        .frame(width: size + kMiniSkipMaskFeather * 2, height: size)
        .mask(
            LinearGradient(
                stops: [
                    .init(color: .clear, location: 0),
                    .init(
                        color: .black,
                        location: kMiniSkipMaskFeather / (size + kMiniSkipMaskFeather * 2)
                    ),
                    .init(
                        color: .black,
                        location: 1 - kMiniSkipMaskFeather / (size + kMiniSkipMaskFeather * 2)
                    ),
                    .init(color: .clear, location: 1),
                ],
                startPoint: .leading,
                endPoint: .trailing
            )
        )
        .frame(width: size, height: size)
        .compositingGroup()
        .opacity(hovered ? 1 : 0.84)
    }
}

/// 播放 / 暂停图标：两片圆角竖条 ↔ 向右圆角三角（与样式 6 clip-path + scaleX 形变一致）。
private struct MiniPlayClipShape: Shape {
    var progress: CGFloat
    let isRight: Bool

    var animatableData: CGFloat {
        get { progress }
        set { progress = newValue }
    }

    func path(in rect: CGRect) -> Path {
        let pausePoints: [(CGFloat, CGFloat)]
        let playPoints: [(CGFloat, CGFloat)]
        if isRight {
            pausePoints = [(0, 0), (1, 0), (1, 0), (1, 1), (1, 1), (1, 1), (0, 1)]
            playPoints = [
                (0, 0.244), (0.834, 0.457), (0.878, 0.477), (0.893, 0.5),
                (0.878, 0.523), (0.834, 0.543), (0, 0.756)
            ]
        } else {
            pausePoints = [(0, 0), (1, 0), (1, 0), (1, 1), (1, 1), (0, 1)]
            playPoints = [(0, 0), (1, 0.295), (1, 0.295), (1, 0.705), (1, 0.705), (0, 1)]
        }
        var path = Path()
        for index in pausePoints.indices {
            let a = pausePoints[index]
            let b = playPoints[index]
            let x = rect.minX + (a.0 + (b.0 - a.0) * progress) * rect.width
            let y = rect.minY + (a.1 + (b.1 - a.1) * progress) * rect.height
            if index == 0 {
                path.move(to: CGPoint(x: x, y: y))
            } else {
                path.addLine(to: CGPoint(x: x, y: y))
            }
        }
        path.closeSubpath()
        return path
    }
}

private struct MiniPlayBar: View {
    let isRight: Bool
    let progress: CGFloat

    var body: some View {
        let pauseOffset: CGFloat = isRight ? 5 : -5
        let playOffset: CGFloat = isRight ? 6.025 : -0.975
        let pauseScale: CGFloat = 1
        let playScale: CGFloat = isRight ? 1.3333 : 1.5333
        RoundedRectangle(cornerRadius: 2.4, style: .continuous)
            .fill(Color.white)
            .frame(width: 6, height: 18)
            .clipShape(MiniPlayClipShape(progress: progress, isRight: isRight))
            .scaleEffect(
                x: pauseScale + (playScale - pauseScale) * progress,
                y: 1,
                anchor: .center
            )
            .offset(x: pauseOffset + (playOffset - pauseOffset) * progress)
    }
}

private struct MiniApplePlayGlyph: View {
    @ObservedObject var ui: MiniUIState
    let isPlaying: Bool

    var body: some View {
        let progress: CGFloat = isPlaying ? 0 : 1
        ZStack {
            MiniPlayBar(isRight: true, progress: progress)
                .zIndex(0)
            MiniPlayBar(isRight: false, progress: progress)
                .zIndex(1)
        }
        .frame(width: 28, height: 28)
        .compositingGroup()
        .scaleEffect(ui.playBounceScale)
        .animation(
            NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
                ? nil
                : .timingCurve(0.32, 0.72, 0, 1, duration: 0.32),
            value: isPlaying
        )
    }
}

/// 退出 / 扩大按钮图标：候选 B5——歌词 6 enter 路径放大到 18pt、线宽 2.0，左下 ↔ 右上 “/” 对角线向外展开。
private struct MiniExpandExitGlyph: View {
    let size: CGFloat

    var body: some View {
        Canvas { context, canvasSize in
            let scale = canvasSize.width / 24.0
            var path = Path()
            func addLine(_ x1: CGFloat, _ y1: CGFloat, _ x2: CGFloat, _ y2: CGFloat) {
                path.move(to: CGPoint(x: x1 * scale, y: y1 * scale))
                path.addLine(to: CGPoint(x: x2 * scale, y: y2 * scale))
            }
            addLine(14.2, 9.8, 20.4, 3.6)
            addLine(20.4, 8.8, 20.4, 3.6)
            addLine(20.4, 3.6, 15.2, 3.6)
            addLine(9.8, 14.2, 3.6, 20.4)
            addLine(3.6, 15.2, 3.6, 20.4)
            addLine(3.6, 20.4, 8.8, 20.4)
            context.stroke(
                path,
                with: .color(.white),
                style: StrokeStyle(
                    lineWidth: 2.0 * scale,
                    lineCap: .round,
                    lineJoin: .round
                )
            )
        }
        .frame(width: size, height: size)
    }
}

/// 模式键 / 喜欢键：与播放/右上角一致的常驻玻璃圆底 + 点击 260ms 微弹。
private struct MiniAuxControl<Glyph: View>: View {
    @ObservedObject var ui: MiniUIState
    let hoverId: String
    let help: String
    let accessibilityLabel: String
    let activeColor: Color?
    let action: () -> Void
    let glyph: Glyph

    init(
        ui: MiniUIState,
        hoverId: String,
        help: String,
        accessibilityLabel: String,
        activeColor: Color? = nil,
        action: @escaping () -> Void,
        @ViewBuilder glyph: () -> Glyph
    ) {
        self.ui = ui
        self.hoverId = hoverId
        self.help = help
        self.accessibilityLabel = accessibilityLabel
        self.activeColor = activeColor
        self.action = action
        self.glyph = glyph()
    }

    var body: some View {
        MiniControlButton(
            ui: ui,
            hoverId: hoverId,
            help: help,
            accessibilityLabel: accessibilityLabel,
            activeColor: activeColor,
            surface: .glass,
            action: {
                ui.pulseAuxPop(hoverId)
                action()
            }
        ) { _ in
            glyph
        }
        .scaleEffect(ui.auxPopScale(for: hoverId))
    }
}

/// 上一首 / 下一首：同为裸双三角，不保留背后的玻璃圆。
private struct MiniSkipControl: View {
    @ObservedObject var ui: MiniUIState
    let hoverId: String
    let direction: MiniSkipDirection
    let action: () -> Void

    var body: some View {
        let label = direction == .prev ? "上一首" : "下一首"
        MiniControlButton(
            ui: ui,
            hoverId: hoverId,
            help: label,
            accessibilityLabel: label,
            surface: .bare,
            action: {
                ui.rollSkip(direction)
                action()
            }
        ) { hovered in
            MiniAppleSkipGlyph(
                ui: ui,
                direction: direction,
                size: 22,
                hovered: hovered
            )
        }
    }
}

/// 播放 / 暂停：常驻玻璃圆 + 双片形变 + 420ms Bounce。
private struct MiniPlayControl: View {
    @ObservedObject var ui: MiniUIState
    let isPlaying: Bool
    let action: () -> Void

    var body: some View {
        MiniControlButton(
            ui: ui,
            hoverId: "play",
            help: isPlaying ? "暂停" : "播放",
            accessibilityLabel: isPlaying ? "暂停" : "播放",
            size: 46,
            hoverScale: 1.05,
            pressScale: 0.92,
            surface: .glass,
            action: {
                ui.pulsePlayBounce()
                action()
            }
        ) { _ in
            MiniApplePlayGlyph(ui: ui, isPlaying: isPlaying)
        }
    }
}

/// 右上角退出 / 扩大：常驻玻璃圆；点击先做与随机播放键一致的 260ms 轻弹反馈，再退出。
private struct MiniExitControl: View {
    @ObservedObject var ui: MiniUIState
    let action: () -> Void

    var body: some View {
        MiniControlButton(
            ui: ui,
            hoverId: "return",
            help: "返回正常模式",
            accessibilityLabel: "返回正常模式",
            size: 36,
            hitExpansion: 4,
            hoverScale: 1,
            pressScale: 1,
            surface: .glass,
            action: {
                ui.pulseExitPop(then: action)
            }
        ) { _ in
            MiniExpandExitGlyph(size: 18)
        }
        .scaleEffect(ui.exitPopScale)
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

/// 队列面板（macOS 26+ 使用系统原生 Liquid Glass；窗口固定深色外观，
/// 常规玻璃呈暗色磨砂；文字不透明度已按亮底最坏情况抬高，保证白底壁纸下可读。
/// 旧系统保留 ultraThinMaterial + 黑色压底 + 描边实现）。
private struct MiniGlassPanel: ViewModifier {
    let cornerRadius: CGFloat
    let fallbackFill: Color
    let fallbackStroke: Color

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
                        shape.fill(.ultraThinMaterial)
                        shape.fill(fallbackFill)
                    }
                )
                .overlay(shape.stroke(fallbackStroke, lineWidth: 1))
                .clipShape(shape)
        }
    }
}

/// 完整标题提示恢复原生玻璃质感：macOS 26+ 直接用 Liquid Glass 采样下方封面与顶部局部遮罩，
/// 旧系统退回 ultraThinMaterial + 轻量暗色底；文字保留白色并补柔和投影，保证亮底可读。
private struct MiniTooltipPanel: ViewModifier {
    let cornerRadius: CGFloat

    @ViewBuilder
    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        if #available(macOS 26.0, *) {
            content
                .clipShape(shape)
                .glassEffect(.regular, in: shape)
                .clipShape(shape)
        } else {
            content
                .background(
                    ZStack {
                        shape.fill(.ultraThinMaterial)
                        shape.fill(Color.black.opacity(0.44))
                    }
                )
                .overlay(shape.stroke(Color.white.opacity(0.16), lineWidth: 1))
                .clipShape(shape)
                .shadow(color: Color.black.opacity(0.48), radius: 12, x: 0, y: 8)
        }
    }
}

private enum MiniResizeHandle: String, CaseIterable {
    case e, se

    func cursor() -> NSCursor {
        switch self {
        case .e:
            if #available(macOS 15.0, *) {
                return .frameResize(position: .right, directions: .all)
            }
            return .resizeLeftRight
        case .se:
            // 右下角固定使用斜向（↖↘）双箭头光标；不随系统版本退回左右箭头。
            return Self.diagonalResizeCursor
        }
    }

    private static let diagonalResizeCursor: NSCursor = {
        let pointSize: CGFloat = 24
        let pixels = 48
        let rep = NSBitmapImageRep(
            bitmapDataPlanes: nil,
            pixelsWide: pixels,
            pixelsHigh: pixels,
            bitsPerSample: 8,
            samplesPerPixel: 4,
            hasAlpha: true,
            isPlanar: false,
            colorSpaceName: .deviceRGB,
            bytesPerRow: 0,
            bitsPerPixel: 0
        )!
        rep.size = NSSize(width: pointSize, height: pointSize)
        NSGraphicsContext.saveGraphicsState()
        if let ctx = NSGraphicsContext(bitmapImageRep: rep) {
            NSGraphicsContext.current = ctx
            let path = NSBezierPath()
            path.lineCapStyle = .round
            path.lineJoinStyle = .round
            // 斜向双箭头：左上 ↖ 与右下 ↘，中点为热点。
            path.move(to: NSPoint(x: 7.5, y: 16.5))
            path.line(to: NSPoint(x: 16.5, y: 7.5))
            path.move(to: NSPoint(x: 7.5, y: 11.0))
            path.line(to: NSPoint(x: 7.5, y: 16.5))
            path.line(to: NSPoint(x: 13.0, y: 16.5))
            path.move(to: NSPoint(x: 11.0, y: 7.5))
            path.line(to: NSPoint(x: 16.5, y: 7.5))
            path.line(to: NSPoint(x: 16.5, y: 13.0))
            NSColor.black.setStroke()
            path.lineWidth = 3.6
            path.stroke()
            let inner = path.copy() as! NSBezierPath
            NSColor.white.setStroke()
            inner.lineWidth = 1.5
            inner.stroke()
        }
        NSGraphicsContext.restoreGraphicsState()
        let image = NSImage(size: NSSize(width: pointSize, height: pointSize))
        image.addRepresentation(rep)
        return NSCursor(image: image, hotSpot: NSPoint(x: pointSize / 2, y: pointSize / 2))
    }()
}

private final class ResizeHandleNSView: NSView {
    var handle: MiniResizeHandle = .e
    var onDrag: ((NSPoint) -> Void)?
    var onEnd: (() -> Void)?
    private var isDragging = false
    private var hasDragged = false

    override var acceptsFirstResponder: Bool { false }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    private func screenPoint(for event: NSEvent) -> NSPoint {
        // 窗口边框在缩放过程中持续变化，不能用窗口坐标反推全局位置；直接读系统鼠标坐标。
        NSEvent.mouseLocation
    }

    override func mouseDown(with event: NSEvent) {
        guard event.buttonNumber == 0 else { return }
        isDragging = true
        hasDragged = false
        onDrag?(screenPoint(for: event))
    }

    override func mouseDragged(with event: NSEvent) {
        guard isDragging else { return }
        // 与产品要求一致：悬停不显示缩放光标，只有按住并开始拖动后才切到缩放箭头。
        if !hasDragged {
            hasDragged = true
            handle.cursor().set()
        }
        onDrag?(screenPoint(for: event))
    }

    override func mouseUp(with event: NSEvent) {
        guard isDragging else { return }
        isDragging = false
        hasDragged = false
        NSCursor.arrow.set()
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

/// 缩放热区尺寸（与 Windows Mini 对齐）：悬停不显示缩放光标，按住拖动才开始缩放；
/// 240 下右侧 28.8px、右下角 57.6px；320 下 36px / 72px。窗口外侧另有 10px 命中缓冲。
private func miniResizeEdgeSize(_ side: CGFloat) -> CGFloat { max(28, min(36, side * 0.12)) }
private func miniResizeCornerSize(_ side: CGFloat) -> CGFloat { max(56, min(72, side * 0.24)) }
private let kMiniControlsRowWidth: CGFloat = 214
private let kMiniControlsBottomGap: CGFloat = 20
private func miniControlsSideGap(_ side: CGFloat) -> CGFloat {
    max(13, (side - kMiniControlsRowWidth) / 2)
}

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

/// 右下角外沿优先级最高：沿底边 / 右边留白做 L 形顶层抓取带（不覆盖喜欢键本体），
/// 圆弧最外沿与按钮外侧留白始终进入右下角斜向缩放，而不是落到双击封面 / 拖动窗口。
private struct CornerPriorityResizeOverlay: View {
    let side: CGFloat
    let onDrag: (MiniResizeHandle, NSPoint) -> Void
    let onEnd: () -> Void

    var body: some View {
        // 单一全幅 NSView，仅 L 形带内通过 hitTest；其余位置返回 nil 让事件穿透到下层按钮/封面，
        // 避免多个 NSViewRepresentable 在 ZStack 里铺满后截走整个窗口的悬停与点击。
        CornerPriorityResizeRepresentable(
            side: side,
            corner: miniResizeCornerSize(side),
            sideGap: miniControlsSideGap(side),
            bottomGap: kMiniControlsBottomGap,
            onDrag: { point in onDrag(.se, point) },
            onEnd: onEnd
        )
        .frame(width: side, height: side)
    }
}

private final class CornerPriorityResizeNSView: NSView {
    var side: CGFloat = 240
    var corner: CGFloat = 57.6
    var sideGap: CGFloat = 13
    var bottomGap: CGFloat = 20
    var onDrag: ((NSPoint) -> Void)?
    var onEnd: (() -> Void)?
    private var isDragging = false
    private var hasDragged = false

    override var acceptsFirstResponder: Bool { false }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    /// 与 SwiftUI 顶边坐标对应：底带（右下角宽 corner、高 bottomGap）与右带（右侧留白宽 sideGap、
    /// 从底边 bottomGap 向上到 corner）；本地坐标原点在左下角。
    private func isPriorityPoint(_ local: NSPoint) -> Bool {
        let x = local.x, y = local.y
        if x >= side - corner, x <= side, y >= 0, y <= bottomGap { return true }
        if x >= side - sideGap, x <= side, y > bottomGap, y <= corner { return true }
        return false
    }

    override func hitTest(_ point: NSPoint) -> NSView? {
        guard !isHidden, alphaValue > 0.01 else { return nil }
        let local = superview.map { convert(point, from: $0) } ?? point
        guard bounds.contains(local), isPriorityPoint(local) else { return nil }
        return self
    }

    override func mouseDown(with event: NSEvent) {
        guard event.buttonNumber == 0 else { return }
        isDragging = true
        hasDragged = false
        onDrag?(NSEvent.mouseLocation)
    }

    override func mouseDragged(with event: NSEvent) {
        guard isDragging else { return }
        if !hasDragged {
            hasDragged = true
            MiniResizeHandle.se.cursor().set()
        }
        onDrag?(NSEvent.mouseLocation)
    }

    override func mouseUp(with event: NSEvent) {
        guard isDragging else { return }
        isDragging = false
        hasDragged = false
        NSCursor.arrow.set()
        onEnd?()
    }
}

private struct CornerPriorityResizeRepresentable: NSViewRepresentable {
    let side: CGFloat
    let corner: CGFloat
    let sideGap: CGFloat
    let bottomGap: CGFloat
    let onDrag: (NSPoint) -> Void
    let onEnd: () -> Void

    func makeNSView(context: Context) -> CornerPriorityResizeNSView {
        let view = CornerPriorityResizeNSView()
        configure(view)
        return view
    }

    func updateNSView(_ nsView: CornerPriorityResizeNSView, context: Context) {
        configure(nsView)
    }

    private func configure(_ view: CornerPriorityResizeNSView) {
        view.side = side
        view.corner = corner
        view.sideGap = sideGap
        view.bottomGap = bottomGap
        view.onDrag = onDrag
        view.onEnd = onEnd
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
                    .foregroundColor(Color.white.opacity(0.80))
                    .lineLimit(1)
                    .truncationMode(.tail)
            }
            if ui.showExitHint {
                HStack(spacing: 6) {
                    Text("双击返回")
                    Rectangle()
                        .fill(Color.white.opacity(0.30))
                        .frame(width: 1, height: 9)
                    Text("滚轮调整进度条")
                }
                .font(.system(size: 10, weight: .medium))
                .foregroundColor(Color.white.opacity(0.84))
                .lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        // 与 Windows Mini 对齐的柔和暗色投影：亮底封面上白字保持可读，同时不形成厚重黑边。
        .shadow(color: Color.black.opacity(0.50), radius: 2, x: 0, y: 1)
        .shadow(color: Color.black.opacity(0.25), radius: 5, x: 0, y: 0)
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
                    .shadow(color: Color.black.opacity(0.44), radius: 9, x: 0, y: 0)
                    .shadow(color: Color.black.opacity(0.72), radius: 3, x: 0, y: 1)
            } else {
                ForEach(Array(lines.enumerated()), id: \.offset) { index, line in
                    let active = index == activeIndex
                    Text(line)
                        .font(.system(size: active ? 12.5 : 11.5, weight: active ? .semibold : .regular))
                        .foregroundColor(active ? .white : Color.white.opacity(0.42))
                        .multilineTextAlignment(.center)
                        .lineLimit(2)
                        .fixedSize(horizontal: false, vertical: true)
                        .shadow(color: Color.black.opacity(0.44), radius: 9, x: 0, y: 0)
                        .shadow(color: Color.black.opacity(0.72), radius: 3, x: 0, y: 1)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .center)
        .padding(.horizontal, 16)
        .padding(.top, 56)
        .padding(.bottom, 14)
        .background(
            // 与 Windows B 稳边方案一致：贴边柔和渐变，底部峰值 0.44 向上渐淡
            LinearGradient(
                stops: [
                    .init(color: Color.clear, location: 0),
                    .init(color: Color.black.opacity(0.015), location: 0.10),
                    .init(color: Color.black.opacity(0.055), location: 0.26),
                    .init(color: Color.black.opacity(0.15), location: 0.48),
                    .init(color: Color.black.opacity(0.27), location: 0.68),
                    .init(color: Color.black.opacity(0.38), location: 0.86),
                    .init(color: Color.black.opacity(0.44), location: 1)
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
                                Color.white.opacity(0.72),
                                Color.white.opacity(0.48)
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
    // 队列文字保留显式白色不透明度：在深色玻璃上改用层级 .secondary 会被系统压到约
    // 40% 白，10px 小字对比反而从约 8.8:1 降到 3.1:1；此处固定不透明度以亮底实测为准。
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
                    .foregroundColor(Color.white.opacity(0.68))
                Text("正在播放列表")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundColor(.white)
                    .lineLimit(1)
                Text("\(model.queue.count) 首")
                    .font(.system(size: 10, weight: .medium))
                    .foregroundColor(Color.white.opacity(0.66))
                    .monospacedDigit()
                Spacer(minLength: 4)
                Button(action: onHide) {
                    Image(systemName: "xmark")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundColor(Color.white.opacity(0.70))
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
                                        .foregroundColor(Color.white.opacity(0.68))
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
                            .foregroundColor(Color.white.opacity(0.66))
                            .monospacedDigit()
                            .lineLimit(1)
                            .fixedSize(horizontal: true, vertical: false)
                    }
                }
                .frame(width: indexColumnWidth, height: 16)

                VStack(alignment: .leading, spacing: 1) {
                    Text(item.title.isEmpty ? "未知歌曲" : item.title)
                        .font(.system(size: 11.5, weight: active ? .semibold : .medium))
                        .foregroundColor(active ? .white : Color.white.opacity(0.86))
                        .lineLimit(1)
                        .truncationMode(.tail)
                    Text(artistLabel(item))
                        .font(.system(size: 10, weight: .regular))
                        .foregroundColor(Color.white.opacity(0.68))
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
    private var lastClickTime: TimeInterval?
    private var lastClickPoint: NSPoint = .zero

    /// 与顶栏双击一致：允许 600ms 内、12pt 内的两下点击，避免手抖或第二下略慢时 clickCount 仍为 1 而漏判。
    private let doubleClickInterval: TimeInterval = 0.6
    private let doubleClickRadius: CGFloat = 12

    func resetDoubleClickTracking() {
        lastClickTime = nil
    }

    override var acceptsFirstResponder: Bool { false }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    func screenPoint(for event: NSEvent) -> NSPoint {
        // 拖动过程中窗口自身在移动，event.locationInWindow 会随窗口 frame 变化而漂移；
        // 统一用系统全局鼠标坐标，保证窗口 1:1 跟手、不出现抖动或跳位。
        NSEvent.mouseLocation
    }

    override func mouseDown(with event: NSEvent) {
        guard event.buttonNumber == 0 else { return }
        let now = event.timestamp
        let point = screenPoint(for: event)
        let withinCustomWindow: Bool = {
            guard let lastClickTime else { return false }
            guard now - lastClickTime <= doubleClickInterval else { return false }
            return hypot(point.x - lastClickPoint.x, point.y - lastClickPoint.y) <= doubleClickRadius
        }()
        if event.clickCount >= 2 || withinCustomWindow {
            dragStartScreen = nil
            dragStartOrigin = nil
            didMove = false
            lastClickTime = nil
            onDoubleClick?()
            return
        }
        guard let window else { return }
        lastClickTime = now
        lastClickPoint = point
        dragStartScreen = point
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
            // 真正开始拖动后，不再把下一次按下和拖动前那一下凑成双击。
            lastClickTime = nil
        }
        window.setFrameOrigin(NSPoint(
            x: startOrigin.x + dx,
            y: startOrigin.y + dy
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
    private var hasDragged = false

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
            resetDoubleClickTracking()
            activeHandle = handle
            hasDragged = false
            onResizeChanged?(handle, screenPoint(for: event))
            return
        }
        activeHandle = nil
        hasDragged = false
        NSCursor.arrow.set()
        super.mouseDown(with: event)
    }

    override func mouseDragged(with event: NSEvent) {
        if let handle = activeHandle {
            if !hasDragged {
                hasDragged = true
                handle.cursor().set()
            }
            onResizeChanged?(handle, screenPoint(for: event))
            return
        }
        super.mouseDragged(with: event)
    }

    override func mouseUp(with event: NSEvent) {
        if activeHandle != nil {
            activeHandle = nil
            hasDragged = false
            NSCursor.arrow.set()
            onResizeEnded?()
            return
        }
        super.mouseUp(with: event)
    }
}

/// 原生封面层：直接用 CALayer.contents 持有不可变 CGImage，圆角由 layer 自己裁切。
/// 不把封面放进 SwiftUI Image + clipShape 子树，避免 macOS 27 在 hover / 布局更新时
/// 重新合成带圆角遮罩的图片层，偶发出现半张、斜切或撕裂帧。
private final class MiniCoverNSView: NSView {
    private var currentImage: CGImage?
    private var currentScale: CGFloat = 0

    override var isOpaque: Bool { false }
    override var acceptsFirstResponder: Bool { false }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { false }
    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        wantsLayer = true
        layer?.masksToBounds = true
        layer?.cornerCurve = .continuous
        layer?.cornerRadius = kMiniCornerRadius
        layer?.contentsGravity = .resizeAspectFill
        layer?.backgroundColor = NSColor.clear.cgColor
        layer?.actions = [
            "contents": NSNull(),
            "bounds": NSNull(),
            "position": NSNull(),
            "cornerRadius": NSNull()
        ]
    }

    required init?(coder: NSCoder) { nil }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        syncContentsScale()
    }

    override func viewDidChangeBackingProperties() {
        super.viewDidChangeBackingProperties()
        syncContentsScale()
    }

    override func layout() {
        super.layout()
        syncLayerGeometry()
    }

    func setImage(_ image: CGImage) {
        guard currentImage !== image else { return }
        currentImage = image
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        layer?.contents = image
        CATransaction.commit()
    }

    private func syncContentsScale() {
        let scale = window?.backingScaleFactor ?? NSScreen.main?.backingScaleFactor ?? 2
        guard abs(currentScale - scale) > 0.001 else { return }
        currentScale = scale
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        layer?.contentsScale = scale
        syncLayerGeometry()
        CATransaction.commit()
    }

    private func syncLayerGeometry() {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        layer?.frame = bounds
        layer?.cornerRadius = kMiniCornerRadius
        CATransaction.commit()
    }
}

private struct MiniCoverLayerView: NSViewRepresentable, Equatable {
    let image: CGImage
    let side: CGFloat

    static func == (lhs: MiniCoverLayerView, rhs: MiniCoverLayerView) -> Bool {
        lhs.side == rhs.side && lhs.image === rhs.image
    }

    func makeNSView(context: Context) -> MiniCoverNSView {
        let view = MiniCoverNSView(frame: NSRect(x: 0, y: 0, width: side, height: side))
        view.setImage(image)
        return view
    }

    func updateNSView(_ nsView: MiniCoverNSView, context: Context) {
        nsView.setImage(image)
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
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(Color.clear)
        .environment(\.colorScheme, .dark)
        .preferredColorScheme(.dark)
        // 根视图不要挂 hover / 标题提示动画；只保留队列显隐动画。
        // 封面已移到独立 CALayer 渲染，不参与任何 SwiftUI 动画与裁切事务。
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
            // 悬浮控制层常驻、只切 opacity：玻璃按钮不随 hover 反复销毁重建。
            // 命中始终开启（与 Windows 按钮常驻 pointer-events:auto 一致），
            // 避免窗口刚切入 / 非激活首点时 hover 状态尚未更新导致第一下点击被拖拽层吞掉。
            // 裁切放在动画修饰器外层，悬浮层单独裁切，不和封面共用同一个 clipShape 动画子树。
            hoverOverlay
                .opacity(ui.hovering ? 1 : 0.001)
                .animation(.easeOut(duration: 0.22), value: ui.hovering)
                .clipShape(RoundedRectangle(cornerRadius: kMiniCornerRadius, style: .continuous))
                .accessibilityHidden(!ui.hovering)
            CornerPriorityResizeOverlay(
                side: model.side,
                onDrag: actions.onResizeChanged,
                onEnd: actions.onResizeEnded
            )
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
                MiniCoverLayerView(image: cover, side: model.side)
                    .equatable()
                    .frame(width: model.side, height: model.side)
            } else {
                placeholder
                    .clipShape(RoundedRectangle(cornerRadius: kMiniCornerRadius, style: .continuous))
            }
        }
        .frame(width: model.side, height: model.side)
        // 封面层显式剥离隐式动画事务；实际图片由 CALayer 直接持有，圆角裁切也在 layer 上完成。
        .transaction { transaction in
            transaction.animation = nil
            transaction.disablesAnimations = true
        }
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
            hoverScrim
                .allowsHitTesting(false)

            VStack(spacing: 0) {
                HStack(alignment: .top, spacing: 8) {
                    TitleHoverArea(model: model, ui: ui, onExit: actions.onExit)
                    MiniExitControl(ui: ui, action: actions.onExit)
                }
                // 返回键视觉仍为 36px、距上边与右边 12px；外框向四周扩 4pt 到 44pt 命中区，
                // 因此容器 padding 由 12 减到 8，视觉圆位置保持不变。
                .padding(.top, 8)
                .padding(.leading, 12)
                .padding(.trailing, 8)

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

    /// 与 Windows B 稳边方案一致：顶部仅托住歌名/歌手/操作提示，底部仅托住控制键；
    /// 中段完全不铺遮罩，歌词打开时隐藏底带，避免和歌词托底叠加压黑。
    private var hoverScrim: some View {
        let topBand = min(max(model.side * 0.20, 46), 60)
        let bottomBand = min(max(model.side * 0.19, 36), 56)
        return ZStack {
            VStack(spacing: 0) {
                LinearGradient(
                    stops: [
                        .init(color: Color.black.opacity(0.35), location: 0),
                        .init(color: Color.black.opacity(0.26), location: 0.30),
                        .init(color: Color.black.opacity(0.11), location: 0.62),
                        .init(color: Color.black.opacity(0.02), location: 0.86),
                        .init(color: Color.clear, location: 1)
                    ],
                    startPoint: .top,
                    endPoint: .bottom
                )
                .frame(height: topBand)
                Spacer(minLength: 0)
            }
            if !model.showLyrics {
                VStack(spacing: 0) {
                    Spacer(minLength: 0)
                    LinearGradient(
                        stops: [
                            .init(color: Color.clear, location: 0),
                            .init(color: Color.black.opacity(0.03), location: 0.14),
                            .init(color: Color.black.opacity(0.14), location: 0.38),
                            .init(color: Color.black.opacity(0.32), location: 0.72),
                            .init(color: Color.black.opacity(0.42), location: 1)
                        ],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                    .frame(height: bottomBand)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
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
                    .foregroundColor(Color.white.opacity(0.80))
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .shadow(color: Color.black.opacity(0.45), radius: 2, x: 0, y: 1)
        .shadow(color: Color.black.opacity(0.22), radius: 5, x: 0, y: 0)
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .frame(maxWidth: max(80, model.side - 24), alignment: .leading)
        .modifier(MiniTooltipPanel(cornerRadius: 12))
    }

    /// 小尺寸下控制条会横跨到右下角缩放区的正上方，此时把控制条整体抬高到缩放手柄之上，
    /// 保证右下角留出一块完全不被喜欢键遮挡的缩放区域；默认 320 及以上保持底边距 20。
    private var controlsBottomPadding: CGFloat {
        miniControlsBottomPadding(side: model.side, showLyrics: model.showLyrics)
    }

    private var controlsRow: some View {
        HStack(spacing: 4) {
            MiniAuxControl(
                ui: ui,
                hoverId: "playMode",
                help: playModeLabel(model.playMode),
                accessibilityLabel: playModeLabel(model.playMode),
                activeColor: model.playMode == "list" ? nil : model.accentForegroundColor,
                action: actions.onCyclePlayMode
            ) {
                PlayModeGlyph(mode: model.playMode, size: 19)
            }

            MiniSkipControl(
                ui: ui,
                hoverId: "prev",
                direction: .prev,
                action: actions.onPlayPrev
            )

            MiniPlayControl(
                ui: ui,
                isPlaying: model.isPlaying,
                action: actions.onTogglePlay
            )

            MiniSkipControl(
                ui: ui,
                hoverId: "next",
                direction: .next,
                action: actions.onPlayNext
            )

            MiniAuxControl(
                ui: ui,
                hoverId: "like",
                help: model.isLiked ? "取消喜欢" : "添加到喜欢",
                accessibilityLabel: model.isLiked ? "取消喜欢" : "添加到喜欢",
                activeColor: model.isLiked ? model.accentForegroundColor : nil,
                action: actions.onToggleLike
            ) {
                Image(systemName: model.isLiked ? "heart.fill" : "heart")
                    .font(.system(size: 19, weight: model.isLiked ? .bold : .semibold))
            }
        }
        // 歌词开启时底部已有歌词自己的渐变遮罩，悬停层不再铺整块底部黑色；
        // 这里只在控制键横条后面加一层局部柔和托底，保证白底封面上按钮清晰且不压黑歌词。
        .background {
            if model.showLyrics {
                LinearGradient(
                    stops: [
                        .init(color: Color.clear, location: 0),
                        .init(color: Color.black.opacity(0.45), location: 0.35),
                        .init(color: Color.black.opacity(0.45), location: 0.65),
                        .init(color: Color.clear, location: 1)
                    ],
                    startPoint: .top,
                    endPoint: .bottom
                )
                .blur(radius: 16)
                .padding(.horizontal, -18)
                .padding(.vertical, -26)
                .allowsHitTesting(false)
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
    /// 面板静止（未缩放、未位移）时的窗口 frame；缩放动画只改内容图层 transform，不反复改窗口 frame。
    private var restingFrame: NSRect = .zero
    private var motion: PanelMotionState?
    private var motionTimer: Timer?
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
        motionTimer?.invalidate()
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
        // 缩放光标只在按住并拖动缩放热区时由手柄自己设置；悬停/移入一律保持普通箭头。
        guard activeResizeHandle == nil else { return }
        if cursorResizeHandle != nil {
            resetCursorState()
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
        settleActiveMotion(panel)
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
        restingFrame = panel.frame
        showPanel(panel, style: .enter)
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
    /// 不重建面板、不重置状态，只把现有面板置前并聚焦；若正在退场则从当前状态平滑唤回。
    func present() -> Int32 {
        guard let panel = window else { return 0 }
        if let state = motion {
            if state.hidesOnEnd {
                let current = sampleMotion(state, at: CACurrentMediaTime())
                stopMotionTimer()
                motion = nil
                isFadeOutInProgress = false
                if restingFrame.width > 0 { panel.setFrame(restingFrame, display: false) }
                bringPanelFront(panel)
                startMotion(
                    panel,
                    fromScale: current.scale,
                    toScale: 1,
                    fromOffsetY: current.offsetY,
                    toOffsetY: 0,
                    fromAlpha: current.alpha,
                    toAlpha: 1,
                    duration: kMiniFadeInDuration,
                    curve: kMiniEaseOutCurve,
                    hidesOnEnd: false
                )
                miniLog("present interrupt-exit")
                return 1
            }
            bringPanelFront(panel)
            miniLog("present")
            return 1
        }
        showPanel(panel, style: .present)
        miniLog("present")
        return 1
    }

    /// 右键菜单 / Dock「最小化」：不调用系统 miniaturize（避免台前调度先把面板收进左侧），
    /// 直接淡出并 orderOut 隐藏；托盘 / Dock「显示界面」经 present() 恢复。
    func minimize() -> Int32 {
        guard let panel = window else { return 0 }
        saveTopLeft(restingFrame.width > 0 ? restingFrame : panel.frame)
        clearResizeState()
        resetCursorState()
        cancelWheelPreview()
        ui.reset()
        _ = startFadeOutMotion(panel, duration: kMiniMinimizeDuration)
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
            saveTopLeft(restingFrame.width > 0 ? restingFrame : panel.frame)
            miniLog("hide")
            _ = startFadeOutMotion(panel, duration: kMiniHideDuration)
        } else {
            stopMotionTimer()
            motion = nil
            visibilityToken += 1
            isFadeOutInProgress = false
            applyContentTransform(panel, scale: 1, offsetY: 0)
            if restingFrame.width > 0 { panel.setFrame(restingFrame, display: false) }
            panel.alphaValue = 1
            panel.orderOut(nil)
        }
        return 1
    }

    private enum PanelShowStyle {
        case enter
        case present
    }

    /// 显示并聚焦面板：进入 Mini 时做 0.88→1 带轻微过冲的缩放 + 上浮入场；
    /// present（托盘 / Dock 唤回）只做 0.16s 淡入，不重播弹跳。
    /// 系统开启「减少动态效果」时只保留 0.16s 纯 alpha 淡入。
    private func showPanel(_ panel: NSWindow, style: PanelShowStyle) {
        stopMotionTimer()
        motion = nil
        visibilityToken += 1
        isFadeOutInProgress = false
        cursorResizeHandle = nil
        if panel.isMiniaturized {
            panel.deminiaturize(nil)
        }
        let target = restingFrame.width > 0 ? restingFrame : panel.frame
        panel.setFrame(target, display: false)
        if panel.isVisible && panel.alphaValue >= 0.99 {
            applyContentTransform(panel, scale: 1, offsetY: 0)
            panel.alphaValue = 1
            panel.orderFrontRegardless()
            panel.makeKey()
            activateApp()
            return
        }
        let reduceMotion = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        let startScale: CGFloat
        let startOffset: CGFloat
        let duration: TimeInterval
        let curve: MiniMotionCurve
        let fadeDelay: TimeInterval
        let fadeDuration: TimeInterval
        let fadeCurve: MiniMotionCurve
        if style == .enter && !reduceMotion {
            startScale = kMiniEnterStartScale
            startOffset = kMiniEnterStartOffsetY
            duration = kMiniEnterDuration
            curve = kMiniEnterCurve
            fadeDelay = kMiniEnterFadeDelay
            fadeDuration = kMiniEnterFadeDuration
            fadeCurve = kMiniEaseOutCurve
        } else {
            startScale = 1
            startOffset = 0
            duration = reduceMotion ? kMiniReducedMotionDuration : kMiniFadeInDuration
            curve = kMiniEaseOutCurve
            fadeDelay = 0
            fadeDuration = duration
            fadeCurve = kMiniEaseOutCurve
        }
        panel.alphaValue = 0
        applyContentTransform(panel, scale: startScale, offsetY: startOffset)
        panel.orderFrontRegardless()
        panel.makeKey()
        activateApp()
        startMotion(
            panel,
            fromScale: startScale,
            toScale: 1,
            fromOffsetY: startOffset,
            toOffsetY: 0,
            fromAlpha: 0,
            toAlpha: 1,
            duration: duration,
            curve: curve,
            fadeDelay: fadeDelay,
            fadeDuration: fadeDuration,
            fadeCurve: fadeCurve,
            hidesOnEnd: false
        )
    }

    private func bringPanelFront(_ panel: NSWindow) {
        if panel.isMiniaturized {
            panel.deminiaturize(nil)
        }
        panel.orderFrontRegardless()
        panel.makeKey()
        activateApp()
    }

    private func stopMotionTimer() {
        motionTimer?.invalidate()
        motionTimer = nil
    }

    private func sampleMotion(
        _ state: PanelMotionState,
        at now: CFTimeInterval
    ) -> (scale: CGFloat, offsetY: CGFloat, alpha: CGFloat) {
        let elapsed = now - state.startTime
        let rawTransform = state.duration > 0 ? elapsed / state.duration : 1
        let t = min(1, max(0, rawTransform))
        let p = CGFloat(state.curve.value(at: t))
        let scale = state.fromScale + (state.toScale - state.fromScale) * p
        let offset = state.fromOffsetY + (state.toOffsetY - state.fromOffsetY) * p
        let rawFade = state.fadeDuration > 0 ? (elapsed - state.fadeDelay) / state.fadeDuration : 1
        let fadeT = min(1, max(0, rawFade))
        let fadeP = CGFloat(min(1, max(0, state.fadeCurve.value(at: fadeT))))
        let alpha = state.fromAlpha + (state.toAlpha - state.fromAlpha) * fadeP
        return (scale, offset, min(1, max(0, alpha)))
    }

    /// 缩放 / 位移只作用于内容图层 transform，窗口 frame 始终保持 restingFrame：
    /// 避免逐帧改 NSWindow frame 时 SwiftUI 重新布局造成“文字字号不变、只改窗口尺寸”的观感。
    private func applyContentTransform(_ panel: NSWindow, scale: CGFloat, offsetY: CGFloat) {
        guard let content = panel.contentView, let layer = content.layer else { return }
        if scale == 1 && offsetY == 0 {
            layer.transform = CATransform3DIdentity
            panel.invalidateShadow()
            return
        }
        let size = content.bounds.size
        guard size.width > 0, size.height > 0 else {
            layer.transform = CATransform3DIdentity
            return
        }
        let anchor = layer.anchorPoint
        let ax = anchor.x * size.width
        let ay = anchor.y * size.height
        let cx = size.width / 2
        let cy = size.height / 2
        let dy = content.isFlipped ? -offsetY : offsetY
        let deltaX = (cx - ax) * (1 - scale)
        let deltaY = (cy - ay) * (1 - scale) + dy
        layer.transform = CATransform3DTranslate(
            CATransform3DMakeScale(scale, scale, 1),
            deltaX,
            deltaY,
            0
        )
        panel.invalidateShadow()
    }

    private func startMotion(
        _ panel: NSWindow,
        fromScale: CGFloat,
        toScale: CGFloat,
        fromOffsetY: CGFloat,
        toOffsetY: CGFloat,
        fromAlpha: CGFloat,
        toAlpha: CGFloat,
        duration: TimeInterval,
        curve: MiniMotionCurve,
        fadeDelay: TimeInterval = 0,
        fadeDuration: TimeInterval? = nil,
        fadeCurve: MiniMotionCurve? = nil,
        hidesOnEnd: Bool
    ) {
        stopMotionTimer()
        motion = nil
        visibilityToken += 1
        let token = visibilityToken
        isFadeOutInProgress = hidesOnEnd
        if restingFrame.width > 0 { panel.setFrame(restingFrame, display: false) }
        let state = PanelMotionState(
            token: token,
            startTime: CACurrentMediaTime(),
            duration: max(0.01, duration),
            fromScale: fromScale,
            toScale: toScale,
            fromOffsetY: fromOffsetY,
            toOffsetY: toOffsetY,
            fromAlpha: min(1, max(0, fromAlpha)),
            toAlpha: min(1, max(0, toAlpha)),
            curve: curve,
            fadeDelay: max(0, fadeDelay),
            fadeDuration: max(0.01, fadeDuration ?? duration),
            fadeCurve: fadeCurve ?? curve,
            hidesOnEnd: hidesOnEnd
        )
        motion = state
        panel.alphaValue = state.fromAlpha
        applyContentTransform(panel, scale: fromScale, offsetY: fromOffsetY)
        let timer = Timer(timeInterval: 1.0 / 60.0, repeats: true) { [weak self, weak panel] _ in
            guard let self, let panel else { return }
            self.tickMotion(panel)
        }
        timer.tolerance = 0.004
        motionTimer = timer
        RunLoop.main.add(timer, forMode: .common)
    }

    private func tickMotion(_ panel: NSWindow) {
        guard let state = motion else {
            stopMotionTimer()
            return
        }
        let now = CACurrentMediaTime()
        if now - state.startTime >= state.totalDuration {
            finishMotion(panel, state: state)
            return
        }
        let sampled = sampleMotion(state, at: now)
        panel.alphaValue = sampled.alpha
        applyContentTransform(panel, scale: sampled.scale, offsetY: sampled.offsetY)
    }

    private func finishMotion(_ panel: NSWindow, state: PanelMotionState) {
        guard let current = motion, current.token == state.token else { return }
        stopMotionTimer()
        motion = nil
        applyContentTransform(panel, scale: 1, offsetY: 0)
        if restingFrame.width > 0 { panel.setFrame(restingFrame, display: false) }
        panel.alphaValue = 1
        isFadeOutInProgress = false
        if state.hidesOnEnd {
            panel.orderOut(nil)
            resetCursorState()
        }
    }

    /// 立即结束进行中的动画并回到静止态（用于拖动 / 缩放 / 重新 show 前收口）。
    private func settleActiveMotion(_ panel: NSWindow) {
        guard let state = motion else {
            applyContentTransform(panel, scale: 1, offsetY: 0)
            return
        }
        stopMotionTimer()
        motion = nil
        applyContentTransform(panel, scale: 1, offsetY: 0)
        if restingFrame.width > 0 { panel.setFrame(restingFrame, display: false) }
        panel.alphaValue = 1
        isFadeOutInProgress = false
        if state.hidesOnEnd {
            panel.orderOut(nil)
            resetCursorState()
        }
    }

    @discardableResult
    private func startFadeOutMotion(_ panel: NSWindow, duration: TimeInterval) -> Bool {
        if !panel.isVisible {
            stopMotionTimer()
            motion = nil
            visibilityToken += 1
            isFadeOutInProgress = false
            applyContentTransform(panel, scale: 1, offsetY: 0)
            panel.alphaValue = 1
            return false
        }
        if isFadeOutInProgress { return true }
        let now = CACurrentMediaTime()
        let current = motion.map { sampleMotion($0, at: now) }
            ?? (scale: 1, offsetY: 0, alpha: panel.alphaValue)
        startMotion(
            panel,
            fromScale: current.scale,
            toScale: current.scale,
            fromOffsetY: current.offsetY,
            toOffsetY: current.offsetY,
            fromAlpha: current.alpha,
            toAlpha: 0,
            duration: duration,
            curve: kMiniEaseOutCurve,
            hidesOnEnd: true
        )
        return true
    }

    @discardableResult
    private func startExitMotion(_ panel: NSWindow) -> Bool {
        if !panel.isVisible {
            stopMotionTimer()
            motion = nil
            visibilityToken += 1
            isFadeOutInProgress = false
            applyContentTransform(panel, scale: 1, offsetY: 0)
            panel.alphaValue = 1
            return false
        }
        if isFadeOutInProgress { return true }
        let now = CACurrentMediaTime()
        let current = motion.map { sampleMotion($0, at: now) }
            ?? (scale: 1, offsetY: 0, alpha: panel.alphaValue)
        let reduceMotion = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        startMotion(
            panel,
            fromScale: current.scale,
            toScale: reduceMotion ? current.scale : kMiniExitEndScale,
            fromOffsetY: current.offsetY,
            toOffsetY: reduceMotion ? current.offsetY : kMiniExitEndOffsetY,
            fromAlpha: current.alpha,
            toAlpha: 0,
            duration: reduceMotion ? kMiniReducedMotionDuration : kMiniExitDuration,
            curve: kMiniExitCurve,
            fadeDelay: 0,
            fadeDuration: reduceMotion ? kMiniReducedMotionDuration : kMiniExitFadeDuration,
            fadeCurve: kMiniEaseOutCurve,
            hidesOnEnd: true
        )
        return true
    }

    func isVisible() -> Int32 {
        (window?.isVisible == true) ? 1 : 0
    }

    /// 手动拖动结束后的收尾：只记住位置，不再把窗口拉回/弹到屏幕中央。
    func endWindowDrag() {
        guard let panel = window else { return }
        if let state = motion {
            if state.hidesOnEnd { return }
            settleActiveMotion(panel)
        }
        restingFrame = panel.frame
        saveTopLeft(panel.frame)
        let visual = visualTopLeft(of: panel.frame)
        sendDebugLog("dragEnd x=\(Int(visual.x.rounded())) top=\(Int(visual.top.rounded())) side=\(Int(model.side)) queue=\(model.showQueue)")
    }

    func resizeWindow(handle: MiniResizeHandle, mouse: NSPoint) {
        guard let panel = window else { return }
        if motion != nil {
            settleActiveMotion(panel)
        }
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
        restingFrame = newFrame
    }

    func endWindowResize() {
        guard resizeStartMouse != nil || activeResizeHandle != nil else { return }
        clearResizeState()
        guard let panel = window else { return }
        panel.displayIfNeeded()
        if motion == nil { restingFrame = panel.frame }
        saveSide(model.side)
        saveTopLeft(restingFrame.width > 0 ? restingFrame : panel.frame)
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
        cursorResizeHandle = nil
        NSCursor.arrow.set()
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
                restingFrame = frame
                return
            }
        }
        let screen = NSScreen.main ?? NSScreen.screens.first
        let visible = screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
        let x = (visible.midX - size.width / 2).rounded()
        let y = (visible.midY - size.height / 2).rounded()
        let frame = NSRect(x: x, y: y, width: size.width, height: size.height)
        panel.setFrame(frame, display: false)
        restingFrame = frame
    }

    private func resizeWindowToContent(_ panel: NSWindow, animated: Bool) {
        if let state = motion {
            if state.hidesOnEnd { return }
            settleActiveMotion(panel)
        }
        let size = windowSize
        if panel.frame.size == size {
            restingFrame = panel.frame
            return
        }
        let top = panel.frame.maxY
        let x = panel.frame.minX
        var frame = NSRect(x: x, y: top - size.height, width: size.width, height: size.height)
        frame = clampFrameForQueue(frame)
        if animated && panel.isVisible {
            panel.setFrame(frame, display: true, animate: true)
        } else {
            panel.setFrame(frame, display: true)
        }
        restingFrame = frame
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
        let exitFrame = restingFrame.width > 0 ? restingFrame : panel.frame
        saveTopLeft(exitFrame)
        miniLog("exit")
        _ = startExitMotion(panel)
        sendAction(
            "exit",
            extra: [
                "miniFrame": [
                    "x": Double(exitFrame.minX),
                    "y": Double(exitFrame.minY),
                    "width": Double(exitFrame.width),
                    "height": Double(exitFrame.height),
                ],
            ]
        )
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