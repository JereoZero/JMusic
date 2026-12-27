// macOS 原生按钮玻璃装饰覆盖层（SwiftUI dylib + C ABI）。
//
// 只负责在 WKWebView 上方绘制固定控件的玻璃高光与描边，不接管点击、不做背景模糊、
// 不改变布局。前端把目标控件的视口坐标和圆角同步过来，Swift 按当前窗口尺寸换算后
// 用透明、点击穿透的 NSHostingView 叠加；关闭开关或失败时由前端回退纯 CSS 外观。

import AppKit
import SwiftUI

private struct NativeGlassViewport: Codable, Equatable {
    let width: Double
    let height: Double
}

private struct NativeGlassItem: Codable, Equatable, Identifiable {
    let id: String
    let kind: String
    let x: Double
    let y: Double
    let width: Double
    let height: Double
    let radius: Double
}

private struct NativeGlassSnapshot: Codable, Equatable {
    let viewport: NativeGlassViewport
    let items: [NativeGlassItem]

    static let empty = NativeGlassSnapshot(
        viewport: NativeGlassViewport(width: 1, height: 1),
        items: []
    )
}

/// 玻璃高光/描边：只叠加边缘光学效果，不加填充、不加模糊、不拦截鼠标。
private struct NativeGlassHighlightView: View {
    let kind: String
    let radius: CGFloat

    var body: some View {
        GeometryReader { proxy in
            let size = proxy.size
            let minSide = max(1.0, min(size.width, size.height))
            let line = max(1.0, min(1.25, minSide * 0.028))
            let shape = RoundedRectangle(cornerRadius: max(0.0, min(radius, minSide / 2.0)), style: .continuous)

            ZStack {
                // 顶部内缘柔光：沿上边和左上弧线压一条柔和的高光带
                shape
                    .inset(by: line * 0.9)
                    .strokeBorder(
                        LinearGradient(
                            stops: [
                                .init(color: Color.white.opacity(0.68), location: 0.0),
                                .init(color: Color.white.opacity(0.10), location: 0.30),
                                .init(color: Color.clear, location: 0.64),
                            ],
                            startPoint: .top,
                            endPoint: .bottom
                        ),
                        lineWidth: max(2.0, min(minSide * 0.09, 4.0))
                    )
                    .blur(radius: 0.9)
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

                // 左上角细长镜面反光，按控件尺寸同比缩放
                Capsule(style: .continuous)
                    .fill(
                        LinearGradient(
                            colors: [Color.white.opacity(0.56), Color.white.opacity(0.0)],
                            startPoint: .leading,
                            endPoint: .trailing
                        )
                    )
                    .frame(width: max(8.0, size.width * 0.34), height: max(1.2, size.height * 0.042))
                    .blur(radius: 0.6)
                    .position(x: size.width * 0.38, y: size.height * 0.14)
                    .opacity(kind == "accent-circle" ? 0.92 : 0.78)

                // 底部内缘暗边，压出厚度
                shape
                    .inset(by: line)
                    .strokeBorder(
                        LinearGradient(
                            colors: [Color.clear, Color.black.opacity(0.26)],
                            startPoint: .center,
                            endPoint: .bottom
                        ),
                        lineWidth: 1.0
                    )
            }
            .clipShape(shape)
            .overlay(
                shape
                    .strokeBorder(
                        LinearGradient(
                            colors: [
                                Color.white.opacity(0.72),
                                Color.white.opacity(0.10),
                                Color.white.opacity(0.30),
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
                        radius: scaledRadius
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
    1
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