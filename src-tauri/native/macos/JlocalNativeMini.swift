// JlocalMusic macOS 原生 Mini 播放器（SwiftUI）
//
// 阶段 1 最小闭环：透明无边框面板 + 专辑封面 + 悬停歌名/歌手 + 播放/暂停 + 返回。
// 所有状态由前端/Rust 推送（JSON 快照），本模块只负责原生展示与回传操作意图。
// 通过 C ABI 由 Rust `native_mini.rs` 调用，必须保证导出函数在主线程执行。

import AppKit
import SwiftUI
import Foundation

public typealias JlocalActionCallback = @convention(c) (UnsafePointer<CChar>?) -> Void

private let kMiniPanelSide: CGFloat = 360
private let kMiniCornerRadius: CGFloat = 22

private struct MiniSnapshot: Decodable {
    let title: String?
    let artist: String?
    let isPlaying: Bool?
    let coverDataUrl: String?
    let accentColor: String?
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

    private var lastCoverDataUrl: String?
    private var hasAppliedCover = false

    func apply(_ snapshot: MiniSnapshot) {
        let nextTitle = snapshot.title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        title = nextTitle.isEmpty ? "未在播放" : nextTitle
        artist = snapshot.artist ?? ""
        isPlaying = snapshot.isPlaying ?? false
        if let accent = snapshot.accentColor, let parsed = Color(hex: accent) {
            accentColor = parsed
        }
        let nextCover = snapshot.coverDataUrl
        if !hasAppliedCover || nextCover != lastCoverDataUrl {
            hasAppliedCover = true
            lastCoverDataUrl = nextCover
            coverImage = Self.decodeCover(nextCover)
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

private struct GlassCircle: ViewModifier {
    let size: CGFloat

    func body(content: Content) -> some View {
        content
            .frame(width: size, height: size)
            .background(.ultraThinMaterial, in: Circle())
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

private final class MiniUIState: ObservableObject {
    @Published var hovering = false
    @Published var showExitHint = false
    private var exitHintWorkItem: DispatchWorkItem?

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
        }
    }
}

private struct NativeMiniRootView: View {
    @ObservedObject var model: NativeMiniModel
    @ObservedObject var ui: MiniUIState
    let onExit: () -> Void
    let onTogglePlay: () -> Void
    let onDrag: (CGSize) -> Void
    let onDragEnded: () -> Void

    private let exitHintDelay: TimeInterval = 2.5

    var body: some View {
        ZStack {
            coverLayer

            if ui.hovering {
                hoverOverlay
                    .transition(.opacity)
            }
        }
        .frame(width: kMiniPanelSide, height: kMiniPanelSide)
        .background(Color.clear)
        .clipShape(RoundedRectangle(cornerRadius: kMiniCornerRadius, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: kMiniCornerRadius, style: .continuous)
                .stroke(Color.white.opacity(0.08), lineWidth: 1)
        )
        .onHover { inside in
            ui.setHover(inside, delay: exitHintDelay)
        }
        .animation(.easeOut(duration: 0.22), value: ui.hovering)
        .environment(\.colorScheme, .dark)
        .preferredColorScheme(.dark)
    }

    private var coverLayer: some View {
        ZStack {
            if let cover = model.coverImage {
                Image(nsImage: cover)
                    .resizable()
                    .interpolation(.high)
                    .aspectRatio(contentMode: .fill)
                    .frame(width: kMiniPanelSide, height: kMiniPanelSide)
                    .clipped()
            } else {
                placeholder
            }
        }
        .frame(width: kMiniPanelSide, height: kMiniPanelSide)
        .contentShape(Rectangle())
        .onTapGesture(count: 2) {
            onExit()
        }
        .gesture(
            DragGesture(minimumDistance: 4, coordinateSpace: .local)
                .onChanged { value in onDrag(value.translation) }
                .onEnded { _ in onDragEnded() }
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
                .font(.system(size: 74, weight: .light))
                .foregroundColor(Color.white.opacity(0.72))
        }
        .frame(width: kMiniPanelSide, height: kMiniPanelSide)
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
                    .allowsHitTesting(false)

                    Button(action: onExit) {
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

                Button(action: onTogglePlay) {
                    Image(systemName: model.isPlaying ? "pause.fill" : "play.fill")
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundColor(.white)
                        .offset(x: model.isPlaying ? 0 : 1.5)
                        .modifier(GlassCircle(size: 44))
                }
                .buttonStyle(.plain)
                .help(model.isPlaying ? "暂停" : "播放")
                .accessibilityLabel(model.isPlaying ? "暂停" : "播放")
                .padding(.bottom, 16)
            }
        }
    }

}

private final class MiniPanelWindow: NSWindow {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

private final class NativeMiniController {
    static let shared = NativeMiniController()

    private var window: MiniPanelWindow?
    private var didPlaceWindow = false
    private let model = NativeMiniModel()
    private let ui = MiniUIState()
    private var callback: JlocalActionCallback?
    private var dragStartOrigin: NSPoint?

    func setCallback(_ cb: JlocalActionCallback?) {
        callback = cb
    }

    func show(json: String) -> Int32 {
        guard let snapshot = decode(json) else { return 0 }
        model.apply(snapshot)
        let panel = ensureWindow()
        if !panel.isVisible {
            placeWindowIfNeeded(panel)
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
        return 1
    }

    func update(json: String) -> Int32 {
        guard let snapshot = decode(json) else { return 0 }
        model.apply(snapshot)
        return 1
    }

    func hide() -> Int32 {
        guard let panel = window else { return 1 }
        panel.orderOut(nil)
        panel.alphaValue = 1
        return 1
    }

    func isVisible() -> Int32 {
        (window?.isVisible == true) ? 1 : 0
    }

    func dragWindow(by translation: CGSize) {
        guard let panel = window else { return }
        if dragStartOrigin == nil {
            dragStartOrigin = panel.frame.origin
        }
        guard let origin = dragStartOrigin else { return }
        panel.setFrameOrigin(
            NSPoint(x: origin.x + translation.width, y: origin.y - translation.height)
        )
    }

    func endWindowDrag() {
        dragStartOrigin = nil
    }

    private func decode(_ json: String) -> MiniSnapshot? {
        guard let data = json.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(MiniSnapshot.self, from: data)
    }

    private func ensureWindow() -> MiniPanelWindow {
        if let existing = window { return existing }

        let panel = MiniPanelWindow(
            contentRect: NSRect(x: 0, y: 0, width: kMiniPanelSide, height: kMiniPanelSide),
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

        let root = NativeMiniRootView(
            model: model,
            ui: ui,
            onExit: { [weak self] in self?.sendExit() },
            onTogglePlay: { [weak self] in self?.sendAction("toggle_play") },
            onDrag: { [weak self] translation in self?.dragWindow(by: translation) },
            onDragEnded: { [weak self] in self?.endWindowDrag() }
        )
        let host = NSHostingView(rootView: root)
        host.frame = NSRect(x: 0, y: 0, width: kMiniPanelSide, height: kMiniPanelSide)
        host.autoresizingMask = [.width, .height]
        host.wantsLayer = true
        host.layer?.backgroundColor = NSColor.clear.cgColor
        panel.contentView = host

        window = panel
        return panel
    }

    private func placeWindowIfNeeded(_ panel: NSWindow) {
        guard !didPlaceWindow else { return }
        didPlaceWindow = true
        guard let frame = NSScreen.main?.visibleFrame else { return }
        let x = frame.midX - kMiniPanelSide / 2
        let y = frame.midY - kMiniPanelSide / 2
        panel.setFrameOrigin(NSPoint(x: x, y: y))
    }

    private func activateApp() {
        if #available(macOS 14.0, *) {
            NSApp.activate()
        } else {
            NSApp.activate(ignoringOtherApps: true)
        }
    }

    private func sendExit() {
        guard let panel = window else {
            sendAction("exit")
            return
        }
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

    private func sendAction(_ action: String) {
        guard let callback else { return }
        let payload: [String: String] = ["action": action]
        guard let data = try? JSONSerialization.data(withJSONObject: payload),
              let json = String(data: data, encoding: .utf8) else { return }
        json.withCString { pointer in
            callback(pointer)
        }
    }
}

// MARK: - C ABI exports (called from Rust on the main thread)

@_cdecl("jlocal_native_mini_abi_version")
public func jlocal_native_mini_abi_version() -> Int32 {
    1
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

@_cdecl("jlocal_native_mini_hide")
public func jlocal_native_mini_hide() -> Int32 {
    NativeMiniController.shared.hide()
}

@_cdecl("jlocal_native_mini_is_visible")
public func jlocal_native_mini_is_visible() -> Int32 {
    NativeMiniController.shared.isVisible()
}
