@rem South China University of Technology
@rem December 12, 2026 21:37 Beijing Time
@rem Benjamin Dang
@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if not exist ".venv\Scripts\pythonw.exe" goto missing
if not exist "scene\index.html" goto missing
if not exist "scene\lake.html" goto missing
if not exist "scene\menu.html" goto missing
start "" ".venv\Scripts\pythonw.exe" -B -m backend.desktop
if errorlevel 1 goto failed
exit /b 0

:missing
echo AIRFORM is not installed completely. Run setup\install.cmd.
:failed
pause
exit /b 1
