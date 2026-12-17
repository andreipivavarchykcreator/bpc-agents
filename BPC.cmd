@echo off
setlocal
if not exist "%~dp0.runtime\active.json" (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Setup-Agents.ps1"
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
call "%~dp0Start-Agents.cmd" %*
exit /b %errorlevel%
