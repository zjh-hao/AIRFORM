AIRFORM    樱町 · 镜湖
Windows x64 独立桌面版

1. 将压缩包完整解压到本地文件夹，保持 AIRFORM.exe 和 app 在同一目录。
2. 双击 AIRFORM.exe 打开独立窗口。按 1 进入樱町，按 2 进入镜湖。
3. 按 F11 切换全屏，按 Esc 退出全屏，点击「场景选择」回到菜单。
4. 没有摄像头也可以按 G 用鼠标绘画，松开后等待 1.5 秒识别。
5. 关闭窗口即可退出应用。要创建快捷方式，请右键 AIRFORM.exe 发送到桌面。

隔空操作
使用 Astra Pro Plus 前请确认电脑已经安装对应的 Orbbec USB 驱动，并关闭其他占用相机的软件。
包内已有 OpenNI 运行库和模型。摄像头功能需要兼容 DirectML 的显卡及驱动。
进入场景后点击「Astra 隔空」，正视屏幕完成校准。
右手食指定位，左手握拳落笔，张掌收笔。按 V 查看追踪结果，底部「手势百科」有操作示范。

运行环境
电脑需要 Microsoft Edge WebView2 运行时、.NET Framework 4.8 和支持 WebGL 2 的显卡驱动。
如缺少 WebView2，请从 https://developer.microsoft.com/microsoft-edge/webview2/ 安装 Evergreen Runtime。
本地服务只监听 127.0.0.1。首选端口 4297，占用时自动切换。
启动异常时请查看 %LOCALAPPDATA%\AIRFORM\desktop.log。
在本目录打开 PowerShell，运行以下命令可执行离线自检。自检使用空白测试帧，不会开启实体摄像头。
Start-Process .\AIRFORM.exe -ArgumentList '--check' -Wait
自检结果保存在 %LOCALAPPDATA%\AIRFORM\check.log。
第三方说明和许可证随附于 app 文件夹。
