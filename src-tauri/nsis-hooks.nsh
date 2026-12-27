; Windows 安装 / 升级后刷新资源管理器图标缓存。
; 旧版本曾在同一安装路径写入过方形图标的 jlocal.exe，Windows 会按路径缓存图标，
; 导致从 exe 手动创建的桌面快捷方式继续显示旧方形图标，而开始菜单 / 任务栏读取新图标。
!macro NSIS_HOOK_POSTINSTALL
  ; SHCNE_UPDATEITEM = 0x00002000, SHCNF_PATHW = 0x0005
  ; 标记安装目录中的主程序图标已变化；jlocal-cli.exe 仅 Pro 版打包，标准版不存在时跳过
  System::Call 'shell32::SHChangeNotify(i 0x00002000, i 0x0005, w "$INSTDIR\jlocal.exe", i 0)'
  IfFileExists "$INSTDIR\jlocal-cli.exe" 0 +2
    System::Call 'shell32::SHChangeNotify(i 0x00002000, i 0x0005, w "$INSTDIR\jlocal-cli.exe", i 0)'
  ; 同步刷新安装器生成的开始菜单 / 桌面快捷方式（如存在）
  System::Call 'shell32::SHChangeNotify(i 0x00002000, i 0x0005, w "$SMPROGRAMS\JlocalMusic.lnk", i 0)'
  System::Call 'shell32::SHChangeNotify(i 0x00002000, i 0x0005, w "$DESKTOP\JlocalMusic.lnk", i 0)'
  ; SHCNE_UPDATEDIR = 0x00001000，刷新安装目录里原始 exe 的图标（资源管理器文件列表）
  System::Call 'shell32::SHChangeNotify(i 0x00001000, i 0x0005, w "$INSTDIR", i 0)'
  ; 刷新开始菜单与桌面目录里手动创建的快捷方式
  System::Call 'shell32::SHChangeNotify(i 0x00001000, i 0x0005, w "$SMPROGRAMS", i 0)'
  System::Call 'shell32::SHChangeNotify(i 0x00001000, i 0x0005, w "$DESKTOP", i 0)'
  ; SHCNE_ASSOCCHANGED = 0x08000000, SHCNF_FLUSH = 0x1000，通知 Shell 重建图标缓存
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x1000, i 0, i 0)'
!macroend