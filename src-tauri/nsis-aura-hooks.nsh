; Aura Beta 安装 / 升级后刷新资源管理器图标缓存（与标准版/Pro 相同逻辑，快捷方式名为 Aura (Beta)）。
!macro NSIS_HOOK_POSTINSTALL
  System::Call 'shell32::SHChangeNotify(i 0x00002000, i 0x0005, w "$INSTDIR\jlocal.exe", i 0)'
  System::Call 'shell32::SHChangeNotify(i 0x00002000, i 0x0005, w "$SMPROGRAMS\Aura (Beta).lnk", i 0)'
  System::Call 'shell32::SHChangeNotify(i 0x00002000, i 0x0005, w "$DESKTOP\Aura (Beta).lnk", i 0)'
  System::Call 'shell32::SHChangeNotify(i 0x00001000, i 0x0005, w "$INSTDIR", i 0)'
  System::Call 'shell32::SHChangeNotify(i 0x00001000, i 0x0005, w "$SMPROGRAMS", i 0)'
  System::Call 'shell32::SHChangeNotify(i 0x00001000, i 0x0005, w "$DESKTOP", i 0)'
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x1000, i 0, i 0)'
!macroend