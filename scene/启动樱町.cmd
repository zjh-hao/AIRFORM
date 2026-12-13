@echo off
setlocal
cd /d "%~dp0"
if exist "..\.venv\Scripts\python.exe" if exist "..\backend\astra\server.py" goto astra
where node.exe >nul 2>&1
if not errorlevel 1 goto node
where py.exe >nul 2>&1
if not errorlevel 1 (
  py -3 scripts\preview.py
  goto done
)
where python.exe >nul 2>&1
if not errorlevel 1 (
  python scripts\preview.py
  goto done
)
echo Install Node.js 22+ or Python 3 to start AIRFORM.
pause
exit /b 1

:node
if not exist "dist\.airform-build" (
  node scripts\build.mjs
  if errorlevel 1 goto failed
)
node scripts\serve.mjs --open
goto done
:astra
if not defined AIRFORM_PORT set "AIRFORM_PORT=4297"
cd ..
".venv\Scripts\python.exe" -m backend.astra.server --open-scene --port "%AIRFORM_PORT%"
:done
if errorlevel 1 goto failed
exit /b 0
:failed
pause
exit /b 1
