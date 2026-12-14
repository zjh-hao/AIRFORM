# 实现架构

## 入口与场景

[场景选择页](../AIRFORM.html) 可以从本地文件或服务根路径打开。服务默认监听 `127.0.0.1:4297`。文件入口通过就绪图标检测服务，必要时由 `airform-v11` 协议启动。入口的两张 WebP 来自两个场景的实际 WebGL 画面。选择后，浏览器才会加载对应的 Three.js 场景。

樱町和镜湖使用 [station-input.js](../scene/src/station-input.js) 接入手势。切换世界和返回入口时释放当前场景，使用相机时同时结束采集会话。

## 深度与交互

Python 后端使用 OpenNI 与 DirectShow 采集深度和彩色帧，根据相机标定执行配准。ONNX Runtime DirectML 运行手部检测和关键点网络。[server.py](../backend/astra/server.py) 在指尖和掌部关键点周围提取有效深度并提供追踪结果。

[astra-bridge.js](../scene/src/astra-bridge.js) 将指尖深度映射为绘画距离，在一个图形开始时锁定该距离。多笔轨迹经识别后交给当前场景生成实体。[grip-motion.js](../scene/src/grip-motion.js) 处理握拳确认、相对掌部位移和张掌释放。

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

[双场景回放](../tests/scene/verify_input.py) 使用临时本机端口、固定深度平面和合成关键点，经过正式相机会话接口驱动浏览器，检查抓取与释放、左掌移动、转头、双手绘画和识别。它不会访问相机。需要 Edge 和 Node.js 24。首次在新环境准备测试时，运行 `npm ci --prefix scene` 安装锁定的浏览器测试依赖。

```powershell
.\.venv\Scripts\python.exe -B -m unittest discover -s tests/python
node --test "tests/scene/*.test.js"
node scene/scripts/test-moon.mjs
.\.venv\Scripts\python.exe -B -X utf8 tests/scene/verify_input.py
```

截图和结果保存在 `local-output/input-replay/`。真实手部追踪精度、彩深对齐和端到端输入延迟需要使用 Astra Pro Plus 单独验证。
