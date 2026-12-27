// macOS 原生玻璃质感覆盖层（SwiftUI dylib + C ABI）。
//
// 负责在 WKWebView 上方为主界面关键控件绘制克制的高光、折射色与罩层质感，
// 不接管点击、不做背景模糊、不改变布局。前段只采集控件，卡片与弹层由 CSS 处理，
// 避免整屏重复描边；前端把目标元素的视口坐标、圆角、悬停态与当前主题主色同步过来，
// Swift 按当前窗口尺寸换算后用透明、点击穿透的 NSHostingView 叠加；关闭开关或失败时由前端回退纯 CSS 外观。

import AppKit
import SwiftUI

private struct NativeGlassViewport: Codable, Equatable {
    let width: Double
    let height: Double
}

private struct NativeGlassAccent: Codable, Equatable {
    let r: Double
    let g: Double
    let b: Double

    static let fallback = NativeGlassAccent(r: 249, g: 115, b: 22)

    private static func clamp(_ value: Double) -> Double {
        guard value.isFinite else { return 0 }
        return max(0.0, min(255.0, value)) / 255.0
    }

    var color: Color {
        Color(red: Self.clamp(r), green: Self.clamp(g), blue: Self.clamp(b))
    }
}

private struct NativeGlassItem: Codable, Equatable, Identifiable {
    let id: String
    let kind: String
    let x: Double
    let y: Double
    let width: Double
    let height: Double
    let radius: Double
    let hovered: Bool?
}

private struct NativeGlassSnapshot: Codable, Equatable {
    let viewport: NativeGlassViewport
    let accent: NativeGlassAccent?
    let items: [NativeGlassItem]

    static let empty = NativeGlassSnapshot(
        viewport: NativeGlassViewport(width: 1, height: 1),
        accent: nil,
        items: []
    )
}

private struct NativeGlassOptics {
    let rim: Double
    let innerGlow: Double
    let topCoat: Double
    let accent: Double
    let specular: Double
    let bottomShade: Double
    let lineWidth: Double
}

/// 按控件类型与悬停态给出不同强弱的光学参数（整体偏克制）：
/// - accent-*：主题实心控件，只保留轻边缘通透感与主题色折射，不盖过白字；
/// - control-circle：底栏图标键，默认几乎只留细边，悬停时才给出较明显反馈；
/// - glass-pill：搜索框/正在播放等胶囊表面，罩一层很薄的玻璃；
/// - glass-panel：保留给未来按需启用的面板，当前前端不采集卡片/弹层，避免与 CSS 重复高光。
private func nativeGlassOptics(kind: String, hovered: Bool, minSide: CGFloat) -> NativeGlassOptics {
    let hover: Double = hovered ? 1.0 : 0.0
    let side = Double(minSide)
    switch kind {
    case "accent-circle":
        return NativeGlassOptics(
            rim: 0.62,
            innerGlow: 0.58,
            topCoat: 0.11,
            accent: 0.18,
            specular: 0.64,
            bottomShade: 0.22,
            lineWidth: max(1.0, min(1.4, side * 0.03))
        )
    case "accent-pill":
        return NativeGlassOptics(
            rim: 0.58,
            innerGlow: 0.54,
            topCoat: 0.10,
            accent: 0.15,
            specular: 0.56,
            bottomShade: 0.20,
            lineWidth: max(1.0, min(1.35, side * 0.04))
        )
    case "control-circle":
        return NativeGlassOptics(
            rim: 0.26 + 0.20 * hover,
            innerGlow: 0.18 + 0.18 * hover,
            topCoat: 0.035 + 0.045 * hover,
            accent: 0.06 + 0.07 * hover,
            specular: 0.20 + 0.20 * hover,
            bottomShade: 0.12 + 0.05 * hover,
            lineWidth: max(0.9, min(1.2, side * 0.03))
        )
    case "glass-pill":
        return NativeGlassOptics(
            rim: 0.30 + 0.10 * hover,
            innerGlow: 0.26 + 0.10 * hover,
            topCoat: 0.05 + 0.02 * hover,
            accent: 0.05 + 0.03 * hover,
            specular: 0.28 + 0.10 * hover,
            bottomShade: 0.14,
            lineWidth: 1.0
        )
    case "glass-panel":
        return NativeGlassOptics(
            rim: 0.18,
            innerGlow: 0.18,
            topCoat: 0.03,
            accent: 0.04,
            specular: 0.14,
            bottomShade: 0.10,
            lineWidth: 0.9
        )
    default:
        return NativeGlassOptics(
            rim: 0.35,
            innerGlow: 0.28,
            topCoat: 0.06,
            accent: 0.08,
            specular: 0.28,
            bottomShade: 0.14,
            lineWidth: 1.0
        )
    }
}

/// 玻璃质感层：叠加顶部罩光、内缘柔光、主题色折射、镜面反光与底部厚度暗边；
/// 不加不透明填充、不做背景模糊、不拦截鼠标。
private struct NativeGlassHighlightView: View {
    let kind: String
    let radius: CGFloat
    let accent: Color
    let hovered: Bool

    var body: some View {
        GeometryReader { proxy in
            let size = proxy.size
            let minSide = max(1.0, min(size.width, size.height))
            let isPanel = kind == "glass-panel"
            let isCircle = kind == "accent-circle" || kind == "control-circle"
            let optics = nativeGlassOptics(kind: kind, hovered: hovered, minSide: minSide)
            let line = CGFloat(optics.lineWidth)
            let shape = RoundedRectangle(
                cornerRadius: max(0.0, min(radius, minSide / 2.0)),
                style: .continuous
            )

            ZStack {
                // 罩层：顶部向内淡出的极薄玻璃 coat，给表面“盖一层”的质感
                shape.fill(
                    LinearGradient(
                        stops: [
                            .init(color: Color.white.opacity(optics.topCoat), location: 0.0),
                            .init(
                                color: Color.white.opacity(optics.topCoat * 0.45),
                                location: isPanel ? 0.22 : 0.28
                            ),
                            .init(color: Color.clear, location: isPanel ? 0.46 : 0.62),
                        ],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                )

                // 顶部内缘柔光：沿上边和左上弧线压一条柔和高光带
                shape
                    .inset(by: line * 0.8)
                    .strokeBorder(
                        LinearGradient(
                            stops: [
                                .init(color: Color.white.opacity(optics.innerGlow), location: 0.0),
                                .init(
                                    color: Color.white.opacity(optics.innerGlow * 0.16),
                                    location: 0.30
                                ),
                                .init(color: Color.clear, location: 0.64),
                            ],
                            startPoint: .top,
                            endPoint: .bottom
                        ),
                        lineWidth: max(2.0, min(minSide * 0.085, isPanel ? 3.2 : 4.2))
                    )
                    .blur(radius: isPanel ? 0.6 : 0.85)
                    .mask(
                        LinearGradient(
                            stops: [
                                .init(color: .white, location: 0.0),
                                .init(color: .white.opacity(0.72), location: 0.26),
                                .init(color: .clear, location: 0.60),
                            ],
                            startPoint: .top,
                            endPoint: .bottom
                        )
                    )

                // 主题色折射：沿对角边缘压入当前主题色，让玻璃跟界面主色同源
                shape
                    .inset(by: line * 0.55)
                    .strokeBorder(
                        LinearGradient(
                            stops: [
                                .init(color: accent.opacity(optics.accent), location: 0.0),
                                .init(color: Color.clear, location: 0.44),
                                .init(color: accent.opacity(optics.accent * 0.55), location: 1.0),
                            ],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        ),
                        lineWidth: line * 1.5
                    )
                    .blur(radius: isPanel ? 0.4 : 0.65)

                if isPanel {
                    // 面板只在顶部给一小段克制的高光，避免大卡片整圈发亮
                    if size.width > 48.0, size.height > 32.0 {
                        let glintWidth = min(max(18.0, size.width * 0.18), size.width * 0.42)
                        Capsule(style: .continuous)
                            .fill(
                                LinearGradient(
                                    colors: [Color.white.opacity(optics.specular), Color.clear],
                                    startPoint: .leading,
                                    endPoint: .trailing
                                )
                            )
                            .frame(width: glintWidth, height: 1.25)
                            .blur(radius: 0.45)
                            .position(
                                x: min(
                                    size.width * 0.18 + glintWidth / 2.0,
                                    size.width - glintWidth / 2.0 - line * 4.0
                                ),
                                y: line * 1.8
                            )
                    }
                } else {
                    // 控件镜面反光：圆形键更短更集中，胶囊沿上沿拉长
                    let specularWidth = max(
                        7.0,
                        size.width * (isCircle ? 0.28 : 0.34)
                    )
                    let specularHeight = max(
                        1.2,
                        size.height * (size.height <= 56.0 ? (isCircle ? 0.075 : 0.045) : 0.042)
                    )
                    Capsule(style: .continuous)
                        .fill(
                            LinearGradient(
                                colors: [Color.white.opacity(optics.specular), Color.clear],
                                startPoint: .leading,
                                endPoint: .trailing
                            )
                        )
                        .frame(
                            width: min(specularWidth, size.width * 0.55),
                            height: specularHeight
                        )
                        .blur(radius: 0.55)
                        .position(
                            x: size.width * (kind == "glass-pill" ? 0.32 : 0.38),
                            y: size.height * (size.height <= 56.0 ? 0.18 : 0.14)
                        )
                }

                // 底部内缘暗边，压出厚度
                shape
                    .inset(by: line)
                    .strokeBorder(
                        LinearGradient(
                            colors: [Color.clear, Color.black.opacity(optics.bottomShade)],
                            startPoint: .center,
                            endPoint: .bottom
                        ),
                        lineWidth: line
                    )
            }
            .clipShape(shape)
            .overlay(
                shape
                    .strokeBorder(
                        LinearGradient(
                            stops: [
                                .init(color: Color.white.opacity(optics.rim), location: 0.0),
                                .init(
                                    color: accent.opacity(optics.accent * 0.42),
                                    location: 0.38
                                ),
                                .init(
                                    color: Color.white.opacity(optics.rim * 0.42),
                                    location: 0.72
                                ),
                                .init(
                                    color: Color.white.opacity(optics.rim * 0.72),
                                    location: 1.0
                                ),
                            ],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        ),
                        lineWidth: line
                    )
                    .padding(line * 0.5)
            )
        }
    }
}

private struct NativeGlassRootView: View {
    let snapshot: NativeGlassSnapshot

    var body: some View {
        let accentColor = (snapshot.accent ?? NativeGlassAccent.fallback).color
        GeometryReader { proxy in
            let viewportWidth = max(1.0, snapshot.viewport.width)
            let viewportHeight = max(1.0, snapshot.viewport.height)
            let scaleX = proxy.size.width / viewportWidth
            let scaleY = proxy.size.height / viewportHeight

            ZStack(alignment: .topLeading) {
                Color.clear
                ForEach(snapshot.items) { item in
                    let width = max(0.0, item.width * scaleX)
                    let height = max(0.0, item.height * scaleY)
                    let minSide = min(width, height)
                    let scaledRadius = min(item.radius * min(scaleX, scaleY), minSide / 2.0)
                    NativeGlassHighlightView(
                        kind: item.kind,
                        radius: scaledRadius,
                        accent: accentColor,
                        hovered: item.hovered ?? false
                    )
                    .frame(width: width, height: height)
                    .position(
                        x: CGFloat(item.x) * scaleX + width / 2.0,
                        y: CGFloat(item.y) * scaleY + height / 2.0
                    )
                    .allowsHitTesting(false)
                }
            }
            .frame(width: proxy.size.width, height: proxy.size.height, alignment: .topLeading)
        }
        .ignoresSafeArea()
    }
}

/// 透明容器：不接收任何鼠标事件，让点击穿透到下方 WKWebView。
private final class PassthroughGlassContainerView: NSView {
    override var isOpaque: Bool { false }
    override var isFlipped: Bool { true }

    override func hitTest(_ point: NSPoint) -> NSView? {
        nil
    }
}

private final class NativeGlassOverlayController {
    static let shared = NativeGlassOverlayController()

    private var overlayView: PassthroughGlassContainerView?
    private var hostingView: NSHostingView<NativeGlassRootView>?
    private var snapshot: NativeGlassSnapshot = .empty
    private weak var attachedWindow: NSWindow?
    private var observers: [NSObjectProtocol] = []

    private func findMainWindow() -> NSWindow? {
        if let main = NSApp.mainWindow, isMainWindowCandidate(main) {
            return main
        }
        return NSApp.windows.first(where: { isMainWindowCandidate($0) })
    }

    /// 只匹配 Tauri 主窗口（label=main / 标题 JlocalMusic）；不能仅按「非 NSPanel」判断，
    /// 否则 borderless 的原生 Mini 面板（NSWindow 子类）在成为 key window 时会被误当作主窗口。
    private func isMainWindowCandidate(_ window: NSWindow) -> Bool {
        guard !(window is NSPanel), window.contentView != nil else { return false }
        return window.identifier?.rawValue == "main" || window.title == "JlocalMusic"
    }

    private func installObserversIfNeeded(for window: NSWindow) {
        guard attachedWindow !== window else { return }
        for token in observers {
            NotificationCenter.default.removeObserver(token)
        }
        observers.removeAll()
        attachedWindow = window
        let names: [Notification.Name] = [
            NSWindow.didBecomeKeyNotification,
            NSWindow.didResignKeyNotification,
        ]
        for name in names {
            let token = NotificationCenter.default.addObserver(
                forName: name,
                object: window,
                queue: .main
            ) { [weak self] _ in
                self?.updateWindowActiveAppearance()
            }
            observers.append(token)
        }
    }

    private func updateWindowActiveAppearance() {
        guard let overlayView else { return }
        let active = attachedWindow?.isKeyWindow ?? false
        overlayView.alphaValue = active ? 1.0 : 0.55
    }

    private func ensureOverlay(in window: NSWindow) -> Bool {
        guard let contentView = window.contentView else { return false }
        if let existing = overlayView, existing.superview === contentView {
            installObserversIfNeeded(for: window)
            return true
        }
        overlayView?.removeFromSuperview()
        overlayView = nil
        hostingView = nil

        let container = PassthroughGlassContainerView(frame: contentView.bounds)
        container.autoresizingMask = [.width, .height]
        container.wantsLayer = true
        container.layer?.backgroundColor = NSColor.clear.cgColor

        let hosting = NSHostingView(rootView: NativeGlassRootView(snapshot: snapshot))
        hosting.frame = container.bounds
        hosting.autoresizingMask = [.width, .height]
        hosting.wantsLayer = true
        hosting.layer?.backgroundColor = NSColor.clear.cgColor
        container.addSubview(hosting)

        contentView.addSubview(container, positioned: .above, relativeTo: nil)
        overlayView = container
        hostingView = hosting
        installObserversIfNeeded(for: window)
        updateWindowActiveAppearance()
        return true
    }

    func update(snapshot: NativeGlassSnapshot) -> Bool {
        guard let window = findMainWindow() else {
            NSLog("[native-glass] main window not found")
            return false
        }
        guard ensureOverlay(in: window), let overlayView, let hostingView else {
            return false
        }
        self.snapshot = snapshot
        hostingView.rootView = NativeGlassRootView(snapshot: snapshot)
        overlayView.isHidden = snapshot.items.isEmpty
        updateWindowActiveAppearance()
        return true
    }

    func hide() -> Bool {
        snapshot = .empty
        hostingView?.rootView = NativeGlassRootView(snapshot: .empty)
        overlayView?.isHidden = true
        return true
    }
}

// MARK: - C ABI exports (called from Rust on the main thread)

@_cdecl("jlocal_native_glass_abi_version")
public func jlocal_native_glass_abi_version() -> Int32 {
    2
}

@_cdecl("jlocal_native_glass_update")
public func jlocal_native_glass_update(_ json: UnsafePointer<CChar>?) -> Int32 {
    guard let json else { return 0 }
    let text = String(cString: json)
    guard let data = text.data(using: .utf8),
          let snapshot = try? JSONDecoder().decode(NativeGlassSnapshot.self, from: data) else {
        NSLog("[native-glass] invalid snapshot payload")
        return 0
    }
    return NativeGlassOverlayController.shared.update(snapshot: snapshot) ? 1 : 0
}

@_cdecl("jlocal_native_glass_hide")
public func jlocal_native_glass_hide() -> Int32 {
    NativeGlassOverlayController.shared.hide() ? 1 : 0
}