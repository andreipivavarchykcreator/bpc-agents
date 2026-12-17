@echo off
setlocal
echo Agents 3.0...
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-Agents.ps1" %*
set "agentsExitCode=%errorlevel%"
if not "%agentsExitCode%"=="0" (
  echo Agents 3.0 stopped with error %agentsExitCode%. See the message above.
  if "%~1"=="" pause
)
exit /b %agentsExitCode%
