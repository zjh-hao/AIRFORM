# 实现架构

## 入口与场景

桌面版从 [desktop.py](../backend/desktop.py) 启动。pywebview 创建原生 Windows 窗口，WebView2 绘制[场景菜单](../scene/menu.html)和选中的 Three.js 场景。Python 服务只绑定 `127.0.0.1`，优先使用 4297，端口被占用时由系统分配空闲端口。关闭窗口会结束本次服务并释放相机会话。

源码运行时，[资源读取模块](../backend/astra/scene_files.py)直接读取 `scene` 目录。桌面包把菜单、两套场景、脚本、手势模板和贴图统一装入 `app/scene.pak`。渲染和笔迹识别使用同一份模板。启动时直接读取资源包，无需解压网页或注册自定义 URL 协议。

樱町和镜湖使用 [station-input.js](../scene/src/station-input.js) 接入手势。切换世界和返回入口时释放当前场景，使用相机时同时结束采集会话。

## 深度与交互

Python 后端使用 OpenNI 与 DirectShow 采集深度和彩色帧，根据相机标定执行配准。ONNX Runtime DirectML 运行手部检测和关键点网络。[server.py](../backend/astra/server.py) 在指尖和掌部关键点周围提取有效深度并提供追踪结果。

手腕和指根的深度不足时，后端会在掌心内部补采。只有两个相互吻合的掌部样本时，可以用来核对指尖读数，但不会驱动握拳拖动。[drawing-depth.js](../scene/src/drawing-depth.js) 在指尖暂时落到背景时保留最近的指尖与掌心深度差，400 毫秒后逐渐过渡到掌心深度。

[astra-bridge.js](../scene/src/astra-bridge.js) 在落笔后首次取得可靠读数时锁定绘画距离，多笔共享。短时缺测可使用最近 250 毫秒内确认的距离。第一笔结束仍没有可用深度时，该图形使用 10 米的备用距离，继续识别笔迹。监控面板会标明备用距离，实测指尖值保持为空。下个图形会重新尝试测深。普通物体的落笔距离随手距增加，340、680、1250 毫米分别对应 3.2、12、32 米。

[grip-motion.js](../scene/src/grip-motion.js) 按抓取时的掌心深度和相机横向焦距，将纵深位移换算为等效画面宽度比例，与 X 轴共用场景宽度和防抖阈值。抓取过程中保持这个比例。深度丢失时仅清除队列中的 Z 数据，恢复时用三帧中值重建参考深度，保留已完成的位移。

### 每帧手势与时序

[gestures.py](../backend/astra/gestures.py) 根据同一帧的左右手标签、手指关节和掌心深度，计算食指光标、握拳和松手条件、三种绘画模式的落笔与续笔条件，以及左掌方向、疾跑与起跳姿势。结果放在 `/api/astra/tracking` 返回的 `gestures` 字段中，原始关键点和深度仍供监控面板使用。每帧只需要原有的一次轮询。

采集线程只保留最新一帧，浏览器有时会跳过中间帧。[palm-walk.js](../scene/src/palm-walk.js) 按实际收到的帧计算 500 毫秒起步和跳跃防抖。[grip-motion.js](../scene/src/grip-motion.js) 结合光标命中的物体判断 180 毫秒握拳确认。[head-look.js](../scene/src/head-look.js) 按浏览器时钟校准、滤波并驱动视角。暂停、切换输入模式或重新校准时不需要等待下一次往返。

### 笔迹识别

浏览器保留原始像素轨迹，最后一次收笔 1.5 秒后，将视口尺寸和笔迹一次发给 `/api/sketch/recognize`。[scene_sketch.py](../backend/astra/scene_sketch.py) 处理屏幕宽高比、采样、闭合、月牙几何判断与末笔重试。月牙只在完整图形上判断，其他预设图形继续由 [sketch_model.py](../backend/astra/sketch_model.py) 识别。独立静态预览和网络异常时仍可使用本地月牙快捷手势。升级代码后，重启 Python 服务并刷新页面，使新字段生效。

## 开发与回归

在项目根目录执行以下命令。构建和静态预览使用 Python 标准库，原来的 Node 启动命令会调用相同的 Python 脚本。完整的笔迹识别与 Astra 功能请用根目录的 `AIRFORM.cmd` 启动。

```powershell
.\.venv\Scripts\python.exe -B scene/scripts/build.py
.\.venv\Scripts\python.exe -B scene/scripts/preview.py
```

[双场景回放](../tests/scene/verify_input.py) 使用临时本机端口、模拟深度图和合成关键点，经过正式相机会话接口驱动浏览器，检查抓取与释放、X/Z 等距拖动、指尖误采背景时的落笔距离、左掌移动、转头、双手绘画和识别。回放还会将深度图全部置零，验证两套场景仍然能识别笔迹并生成物体。它不会访问相机。需要 Edge 和 Node.js 24。首次在新环境准备测试时，运行 `npm ci --prefix scene` 安装锁定的浏览器测试依赖。

```powershell
.\.venv\Scripts\python.exe -B -m unittest discover -s tests/python
node --test "tests/scene/*.test.js"
node scene/scripts/test-moon.mjs
.\.venv\Scripts\python.exe -B -X utf8 tests/scene/verify_input.py
```

截图和结果保存在 `local-output/input-replay/`。真实手部追踪精度、彩深对齐和端到端输入延迟需要使用 Astra Pro Plus 单独验证。
