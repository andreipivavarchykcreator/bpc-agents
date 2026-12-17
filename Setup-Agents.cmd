@echo off
setlocal
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0Setup-Agents.ps1"
set "agentsExitCode=%errorlevel%"
pause
exit /b %agentsExitCode%
