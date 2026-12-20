@echo off
setlocal
cd /d "%~dp0"
set "VPY=%~dp0.venv\Scripts\python.exe"
title Iris - Kozim AI
if not exist "site_classic\index.html" (
  echo Site files are missing: site_classic. Ask Claude to copy them again.
  pause
  exit /b 1
)
"%VPY%" -c "import fastapi, uvicorn" 2>nul || (
  echo Installing app libraries, one time only...
  "%VPY%" -m pip install --quiet --progress-bar off fastapi uvicorn
)
rem If an older Iris is still running on port 8780, close it so the new version can start.
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-NetTCPConnection -LocalPort 8780 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $_.OwningProcess); if ($p.CommandLine -match 'server\.py') { Write-Host '  Closing the previous Iris...'; Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue } }; Start-Sleep -Milliseconds 800"
echo.
echo  Starting Iris... the browser opens by itself in a few seconds.
echo  Keep this window open while you use Iris. Close it to stop.
echo  Accounts, photos and history are stored only in the iris_data folder on this computer.
echo.
set "IRIS_OPEN_BROWSER=1"
cd iris
"%VPY%" classic_server.py
echo.
echo  Iris stopped. If you saw an error above, take a photo or screenshot of this window and send it to Claude.
pause
