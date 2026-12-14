# Windows 运行环境与摄像头要求

| 组件 | 要求与用途 |
| --- | --- |
| 系统 | Windows x64、.NET Framework 4.8 和 [WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)。 |
| Python | 桌面包已自带 Python。源码运行需要 3.12 x64。安装 Python Launcher 后，`py -3.12 --version` 应可用；也可用环境变量 `AIRFORM_PYTHON` 指定 3.12 的 python.exe。 |
| Node.js / npm | Node.js 24 和 npm 用于浏览器回放和前端测试。通过 AIRFORM.cmd 启动或用 Python 构建、预览场景都不需要 Node 或 npm。 |
| 图形 | 支持 WebGL 2 的显卡与驱动。独立窗口使用 WebView2，浏览器回放测试另需 Edge。 |
| Astra Pro Plus | 需要 Orbbec 设备驱动、64 位 OpenNI2 运行时及其驱动插件。关闭占用设备的 Viewer。其他硬件型号应单独验证。 |
| Astra GPU | 支持 DirectX 12 的显卡及驱动。识别由 ONNX Runtime 的 DirectML 执行，已在 NVIDIA RTX 5060 Laptop GPU 验证。 |

## 首次安装

双击 `setup/install.cmd`。它在项目内创建 `.venv`，安装 [Python 依赖](requirements.txt)，校验仓库内的手部模型，下载头控模型、草图识别模型和官方诊断用图，并在 `.cache` 内生成 DirectML 所需的 ONNX 模型。模型转换环境由安装器单独创建。随后校验桌面入口和场景文件。首次安装需要网络或等效的包缓存。安装失败可修复后重跑。

Astra 用户若将运行时安装在非标准位置，请在 PowerShell 中将 `$env:OPENNI2_REDIST64` 指向包含 `OpenNI2.dll` 与驱动插件的目录，然后运行 `.\setup\install.cmd`。安装器在本机缓存这个路径。可用 `setup\check-astra.cmd` 进行 30 帧彩深自检。使用鼠标绘画无需安装 OpenNI。

## 启动与诊断

双击桌面包内的 `AIRFORM.exe` 或源码仓库的 `AIRFORM.cmd`。程序在独立窗口里显示场景选择菜单。服务优先使用本机 4297 端口，遇到占用自动改用空闲端口。进入场景后点击「Astra 隔空」才会尝试连接相机。启动日志保存在 `%LOCALAPPDATA%\AIRFORM\desktop.log`。

调试时可运行 `.\.venv\Scripts\python.exe -B -m backend.astra.server --open-browser` 单独启动浏览器预览。
