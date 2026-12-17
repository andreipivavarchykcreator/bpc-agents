@echo off
setlocal
if not exist "%~dp0.git" goto setup
if exist "%~dp0.runtime\active.json" goto launch
:setup
  powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0Setup-Agents.ps1"
  if "%errorlevel%"=="2" exit /b 2
  if errorlevel 1 (
    pause
    exit /b 1
  )
:launch
call "%~dp0Start-Agents.cmd" %*
exit /b %errorlevel%
