# Windows x64 独立桌面版

完整解压后双击 `AIRFORM.exe`，保留旁边的 `app` 文件夹。程序在独立的 WebView2 窗口运行，关闭窗口即可退出。程序包内含 Python、模型、OpenNI 运行库和场景资源包 `app/scene.pak`。电脑上需要 WebView2 运行时和 .NET Framework 4.8。使用 Astra Pro Plus 还需安装 Orbbec USB 驱动。详见[随包说明](readme.txt)。

## 从源码构建

1. 在 Windows x64 上按[运行环境说明](../../requirement.md)运行 `setup\install.cmd`，用项目的 Python 3.12 虚拟环境准备依赖和模型。构建会复制 `.venv` 的运行依赖，请使用项目专用环境。
2. 确认本机有 64 位 OpenNI 运行库，其中包含 `OpenNI2.dll` 和 `OpenNI2\Drivers\orbbec.dll`。可以用环境变量 `OPENNI2_REDIST64` 指定目录。脚本也会查找项目已有的相机配置和仓库旁边的 `OpenNI-Orbbec\runtime`。
3. 在仓库根目录打开 PowerShell，运行以下命令生成并校验 ZIP。

```powershell
.\.venv\Scripts\python.exe -B setup\portable\pack.py --zip
```

输出文件为 `local-output\portable\AIRFORM-Desktop-x64.zip`。每次打包都在临时目录重新组装，校验通过后更新 ZIP。省略 `--zip` 可以直接生成 `local-output\portable\AIRFORM-Desktop-x64\` 目录，方便本机调试。

## 解压后验证

在解压出的 `AIRFORM-Desktop-x64` 目录中运行以下命令。

```powershell
$p = Start-Process .\AIRFORM.exe -ArgumentList '--check' -Wait -PassThru
Get-Content "$env:LOCALAPPDATA\AIRFORM\check.log" -Encoding UTF8
if ($p.ExitCode -ne 0) { throw 'AIRFORM self-check failed' }
```

自检会检查 WebView2 依赖和场景资源包，加载相机子进程和 OpenNI 库，通过本地服务检查场景页面和云杉手势，再用空白帧测试 CPU、DirectML 手部推理和头部识别。程序不会打开实体相机。验证真实彩色和深度画面时，请接入 Astra Pro Plus，在场景内点击「Astra 隔空」并按 `V`。
