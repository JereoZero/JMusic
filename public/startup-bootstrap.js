/* S5-21：在 HTML 解析阶段尽早记录启动起点并识别 Windows 平台以启用启动壳。
   内联脚本受 Tauri CSP script-src 'self' 限制，因此使用 public 下的同源脚本。
   非 Windows（macOS）保持无启动壳，只保留 index.html 内联的深色首帧兜底背景。 */
;(function () {
  try {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      window.__jlocalStartupT0 = performance.now()
    }
  } catch (_) {
    // ignore
  }
  try {
    var ua = navigator.userAgent || ''
    var platform = navigator.platform || ''
    // Windows「启动即 Mini」入口（startup-mini.html）自带小窗首帧，不再启用旧启动壳
    if (document.documentElement.classList.contains('mini-startup')) return
    if (/Windows/i.test(ua) || /^Win/i.test(platform)) {
      document.documentElement.classList.add('startup-splash-enabled')
    }
  } catch (_) {
    // 忽略：平台判断失败时只保留深色背景兜底
  }
})()
