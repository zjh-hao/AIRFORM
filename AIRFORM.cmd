@rem South China University of Technology
@rem December 12, 2026 21:37 Beijing Time
@rem Benjamin Dang
@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if not exist ".venv\Scripts\python.exe" goto missing
if not exist "scene\index.html" goto missing
if not exist "scene\lake.html" goto missing
if not exist "AIRFORM.html" goto missing
echo Starting AIRFORM on 127.0.0.1:4297. Keep this window open while playing.
".venv\Scripts\python.exe" -B -m backend.astra.server --port 4297 --open-menu
if errorlevel 1 goto failed
exit /b 0

:missing
echo AIRFORM is not installed completely. Check AIRFORM.html and run setup\install.cmd.
:failed
pause
exit /b 1
