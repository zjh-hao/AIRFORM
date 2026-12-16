# AIRFORM v4 模拟实验

对应[论文](../../docs/report-v4/AIRFORM_Final_Report_v4.pdf)第 6.2、6.4 节和表 3 前三行。以下实验使用合成关键点和深度图，无需连接摄像头。

## 两个场景的模拟回放

[输入序列](../../tests/scene/verify_input.py)控制手势、深度和头部姿态。[浏览器测试](../../tests/scene/input-replay.cjs)通过正式接口读入这些数据，记录抓取坐标和识别结果。[replay.json](replay.json) 保存了写入论文的这次运行。

| 场景 | 横向位移 | 纵深位移绝对值 | 三维位移长度 | 全零深度图下再次绘画 |
| --- | ---: | ---: | ---: | --- |
| [樱町](town.png) | 0.9876 m | 0.9868 m | 1.396 m | 生成凤蝶 |
| [镜湖](lake.png) | 0.9876 m | 0.9868 m | 1.396 m | 生成斑蝶 |

手掌向右和远离相机各移动约 99 mm。记录中的 `drag` 使用抓取时的相机坐标系，向远处移动时 Z 为负。第二次绘制双环时深度图全为零，`checkedFallback` 表示系统在 RGB-D 模式下为这幅画采用了 10 m 的备用距离。回放同时检查第二次识别和场景生成结果。

## 掌部采样

[palms.py](palms.py) 在 510、680 和 965 mm 三个距离分别构造四种情况。指尖落在背景、只有掌心内部有深度时，系统均恢复了掌心距离。仅两个掌部采样点与指尖相符时，指尖可用于绘画，掌心深度留空。整帧为空时返回空值。详见 [12 组结果](palms.json)。

## 复现

按[环境说明](../../requirement.md)完成安装后，在仓库根目录运行以下 PowerShell 命令。双场景回放使用 Edge 和 Node.js 24。

```powershell
.\.venv\Scripts\python.exe -B research-data/report-v4/palms.py
npm ci --prefix scene
.\.venv\Scripts\python.exe -B tests/scene/verify_input.py
```

第一条命令将结果与归档的 12 组数据逐项核对。双场景回放的新结果和截图保存在 `local-output/input-replay/`。本次版本还通过了 37 项 Python 测试和 19 项 Node.js 测试，命令见[开发与回归](../../docs/architecture.md#开发与回归)。
