@echo off
setlocal
title Iris - install the new interface
cd /d "%~dp0"
echo.
echo  Installing the new Iris interface...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-iris.ps1" %*
if errorlevel 1 (
  echo.
  echo  Installation stopped. Nothing was lost: your old interface is still in place.
  echo  Take a screenshot of this window and send it to Claude.
  echo.
  pause
  exit /b 1
)
echo.
echo  Done. Next time, open Iris with the "Iris" shortcut on your desktop.
echo.
pause
