# AIRFORM · 三维场景手势绘画

在樱町的花店前横画一个 **∞**，凤蝶会绕花飞舞。在镜湖朝水面画一个圆，虹鳟会游过雪山的倒影。

AIRFORM 用 **Astra Pro Plus** 的彩色和深度画面追踪双手，让你在可步行的三维场景里画画、抓取物体、改变天气。没有深度相机，也可以用鼠标体验笔迹识别和场景互动。

![AIRFORM 新版场景选择页预览。左侧是樱町的樱树和车站，右侧是镜湖的雪峰与栈桥](docs/images/airform/scenes.jpg)

*新版入口预览 · 左为樱町，右为镜湖。两侧画面均截自项目的三维场景。*

[项目论文 v4（PDF）](docs/report-v4/AIRFORM_Final_Report_v4.pdf) · [LaTeX 源码与 13 张插图](docs/report-v4/README.md) · [模拟实验与复现方法](research-data/report-v4/README.md)

## 在 Windows 上运行

**桌面版**　完整解压 `AIRFORM-Desktop-x64.zip`，双击 **`AIRFORM.exe`**。保留同目录的 `app` 文件夹。在独立窗口中按 `1` 进入樱町、按 `2` 进入镜湖、按 `F11` 切换全屏。关窗后应用会释放相机并停止本地服务。详见[Windows 打包说明](setup/portable/README.md)。

**从源码运行**　请准备 Python 3.12 x64。两种启动方式都需要 Microsoft Edge WebView2 运行时和支持 WebGL 2 的显卡驱动。详见[运行环境](requirement.md)。

1. **获取项目**　下载并解压仓库，或在 PowerShell 运行 `git clone https://github.com/zjh-hao/AIRFORM.git`，然后打开项目根目录。
2. **首次安装**　双击 [`setup/install.cmd`](setup/install.cmd)。安装器会创建 Python 虚拟环境并准备模型，首次安装请保持联网。
3. **进入场景**　双击 [`AIRFORM.cmd`](AIRFORM.cmd)，在桌面窗口选择「樱町」或「镜湖」。

## 第一笔，画一只凤蝶

进入樱町，按 `G` 开启鼠标手绘。按住左键横画 **∞**，让左右两圈在中间交叉。松开后等 **1.5 秒**，看蝴蝶从笔迹的位置飞出来。滚轮可以调节落笔距离。

| ① 横画两圈，笔迹交叉 | ② 收笔识别，凤蝶振翅 |
| :---: | :---: |
| ![樱町花店前，粉色光迹横向绕成两圈](docs/images/airform/stroke.jpg) | ![同一街角，笔迹消失，粉紫色凤蝶在樱花旁飞舞](docs/images/airform/butterfly.jpg) |

想让蝴蝶绕花飞，先画一个圆，**在 1.5 秒内**从圆底向下补一笔作为花茎。等花开放，再单独画 ∞。按 `G` 退出手绘后，可以用左键把蝴蝶拖到花旁，松手看它盘旋。

## 同一个图形，两种场景

竖画一个 **C** 让场景入夜，再画一个顶边水平的正方形。

| 樱町 · 站前街道的和纸灯笼 | 镜湖 · 木栈桥上的露营灯 |
| :---: | :---: |
| ![樱町入夜，樱树和两盏红色和纸灯笼映在店铺前](docs/images/airform/sakuramachi.jpg) | ![镜湖月夜，露营灯照亮栈桥，远处可见雪峰与湖岸灯火](docs/images/airform/mirror-lake.jpg) |

还可以试试下面这些画法。每次收笔后有 1.5 秒补画时间。

| 画法 | 樱町 | 镜湖 |
| --- | --- | --- |
| 一笔画圆，回到起点 | 锦鲤 | 虹鳟 |
| 画圆，底部另加一竖 | 重瓣樱花 | 山雏菊 |
| 横画 ∞ | 凤蝶 | 斑蝶 |
| 画一个闭合三角形 | 折纸鹤 | 湖鸥 |
| 三角形底边中间另加一竖 | 樱花树 | — |
| 分两笔画上下堆叠的三角形，尖朝上 | — | 云杉 |
| 画尖屋顶和屋身，最后封底 | 木格瓦房 | 原木小屋 |

生成物之间也能互动。把纸鹤移到树边，它会绕树梢盘旋。把云拖到伞上方，轻碰云朵，雨滴落到伞面会弹开。按 `Delete` 可以清空生成物并恢复初始光照。

右手光标在生成物上稍停即可轻碰。皇冠会亮起金色星环，冰晶会绽开六道冰枝，沙漏会翻转半圈。移开再对准，可以重复触发。

![镜湖模型的轻碰效果预览，依次是皇冠、冰晶和沙漏](docs/images/airform/interaction-preview.gif)

<details>
<summary>查看场景内的手势百科</summary>

打开画面底部的「手势百科」。在「操作手势」里可以暂停、拖动进度条，对照动作和场景反馈。在「绘画与生成物」里，粉点表示起笔位置，蓝线表示画法。点「在场景中生成」可以跳过识别，直接预览效果。

![樱町内的手势百科，展示太阳、月亮、五角星、云朵等图形的画法](docs/images/airform/guide.jpg)

</details>

## 用 Astra 隔空操作

连接 Astra Pro Plus，按[环境说明](requirement.md)安装 Orbbec 驱动和 OpenNI2 x64 运行时及插件。关闭占用设备的 Viewer，进入场景后点击「Astra 隔空」，正视屏幕片刻。

| 想做什么 | 默认动作 |
| --- | --- |
| 画画 | 右手食指定位，左手握拳落笔，张掌收笔。按 `L` 可切换捏合绘或单指绘。 |
| 抓取和搬运 | 右手瞄准可移动物体，握拳并稳住，等光标变成常亮黄色后移动手掌，张掌放下。 |
| 行走 | 只让张开的左掌入镜，掌心朝向相机。四指朝上、下、左、右分别控制前进、后退和横移，保持约半秒起步。按 `J` 切换左掌行走。 |
| 环视 | 左右转头、抬头或低头改变视角，回正后停止。按 `K` 切换头控，用「正视校准」重设中立位置。 |

按 `V` 查看深度和骨架监控，按 `H` 隐藏或显示界面，按 `R` 回到出发点。相机没有画面时，先停止采集，再运行 [`setup/check-astra.cmd`](setup/check-astra.cmd) 检查彩色帧和深度帧。

## 从指尖到三维坐标

1. **追踪与测深**　Python 后端配准彩色帧与深度帧，通过 ONNX Runtime 的 DirectML 后端检测[手部关键点](backend/astra/hand_gpu.py)，从指尖和掌心附近提取有效深度。
2. **定位与识别**　[场景输入模块](scene/src/astra-bridge.js)在第一笔期间锁定可靠的手部深度，让多笔图形共享同一距离。整笔缺少深度时，当前图形按 10 米放置。收笔后合并轨迹，交给[本地图形识别模块](backend/astra/sketch_model.py)。
3. **生成与交互**　Three.js 根据摄像机视角和落笔距离确定物体的位置。[场景效果模块](scene/src/effects.js)选择对应的实体或天气效果，[抓取模块](scene/src/grip-motion.js)根据掌部相对位移搬动物体。

<details>
<summary>运行本地测试</summary>

安装完成后，在仓库根目录打开 PowerShell。Python 测试使用模拟数据，无需接入相机。包含 `tests/scene/` 的版本还可以用 Node.js 24 运行场景交互测试。

```powershell
.\.venv\Scripts\python.exe -B -m unittest discover -s tests/python
if (Test-Path .\tests\scene) {
    node --test "tests/scene/*.test.js"
}
```

</details>

[场景与画法详解](scene/README.md) · [实现架构](docs/architecture.md) · [实验数据与方法](research-data/README.md) · [Astra 性能对照](docs/astra-python-ab.md) · [第三方声明](THIRD_PARTY_NOTICES.md) · [素材署名](licenses/assets.md)
