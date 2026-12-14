# Windows x64 便携包

便携包内含启动程序、Python 运行环境、樱町和镜湖、识别模型及 OpenNI 运行库。解压后双击 `AIRFORM.exe`，浏览器会打开场景菜单。请保留同目录的 `app` 文件夹。使用 Astra Pro Plus 还需要在电脑上安装 Orbbec USB 驱动。详细操作见[随包说明](readme.txt)。

## 从源码构建

1. 在 Windows x64 上按[运行环境说明](../../requirement.md)运行 `setup\install.cmd`，用项目的 Python 3.12 虚拟环境准备依赖和模型。构建会复制 `.venv` 的运行依赖，请使用项目专用环境。
2. 确认本机有 64 位 OpenNI 运行库，其中包含 `OpenNI2.dll` 和 `OpenNI2\Drivers\orbbec.dll`。可以用环境变量 `OPENNI2_REDIST64` 指定目录。脚本也会查找项目已有的相机配置和仓库旁边的 `OpenNI-Orbbec\runtime`。
3. 在仓库根目录打开 PowerShell，运行以下命令生成并校验 ZIP。

```powershell
.\.venv\Scripts\python.exe -B setup\portable\pack.py --zip
```

输出文件为 `local-output\portable\AIRFORM-Windows-x64.zip`。每次打包都在临时目录重新组装，校验通过后更新 ZIP。省略 `--zip` 可以直接生成 `local-output\portable\AIRFORM-Windows-x64\` 目录，方便本机调试。

## 解压后验证

在解压出的 `AIRFORM-Windows-x64` 目录中运行以下命令。

```powershell
.\AIRFORM.exe --check
```

自检会加载相机子进程和 OpenNI 库，通过本地服务检查场景页面和云杉手势，再用空白帧测试 CPU、DirectML 手部推理和头部识别。程序不会打开实体相机。验证真实彩色和深度画面时，请接入 Astra Pro Plus，在场景内点击「Astra 隔空」并按 `V`。
