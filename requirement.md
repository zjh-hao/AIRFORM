# Windows 运行环境与摄像头要求

| 组件 | 要求与用途 |
| --- | --- |
| 系统 | Windows x64，启动器通过当前用户的 `airform-v11` Windows URL 协议打开本机 Python 服务。 |
| Python | 3.12 x64。安装 Python Launcher 后，`py -3.12 --version` 应可用；也可用环境变量 `AIRFORM_PYTHON` 指定 3.12 的 python.exe。 |
| Node.js / npm | Node.js 24 和 npm 用于浏览器回放和前端测试。通过 AIRFORM.cmd 启动或用 Python 构建、预览场景都不需要 Node 或 npm。 |
| 浏览器 | 支持 WebGL 2 的桌面 Edge 或 Chrome。 |
| Astra Pro Plus | 需要 Orbbec 设备驱动、64 位 OpenNI2 运行时及其驱动插件。关闭占用设备的 Viewer。其他硬件型号应单独验证。 |
| Astra GPU | 支持 DirectX 12 的显卡及驱动。识别由 ONNX Runtime 的 DirectML 执行，已在 NVIDIA RTX 5060 Laptop GPU 验证。 |

## 首次安装

双击 `setup/install.cmd`。它在项目内创建 `.venv`，安装 [Python 依赖](requirements.txt)，校验仓库内的手部模型，下载头控模型、草图识别模型和官方诊断用图，并在 `.cache` 内生成 DirectML 所需的 ONNX 模型。模型转换环境由安装器单独创建。随后校验随库提供的场景文件并注册当前用户的启动协议。首次安装需要网络或等效的包缓存。安装失败可修复后重跑。移动仓库后需重新运行安装以更新启动协议。

Astra 用户若将运行时安装在非标准位置，请在 PowerShell 中将 `$env:OPENNI2_REDIST64` 指向包含 `OpenNI2.dll` 与驱动插件的目录，然后运行 `.\setup\install.cmd`。安装器在本机缓存这个路径。可用 `setup\check-astra.cmd` 进行 30 帧彩深自检。使用鼠标绘画无需安装 OpenNI。

## 启动与诊断

双击根目录 `AIRFORM.cmd` 或 `AIRFORM.html` 打开场景选择页，默认使用端口 4297 和 Astra Python GPU。服务关闭时点「启动服务」，再点「启动 AIRFORM」，按浏览器提示允许打开本机应用。如果 4297 被其他程序占用，请释放端口后重试。后台启动日志位于 `local-output/launcher-4297/workshop.log`。

启动后可直接访问 [场景选择页](http://127.0.0.1:4297/)。进入场景后再点击「Astra 隔空」开启相机。
