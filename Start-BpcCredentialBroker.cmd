@echo off
setlocal
echo BPC credential helper...
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-BpcCredentialBroker.ps1" %*
set "brokerExitCode=%errorlevel%"
if not "%brokerExitCode%"=="0" (
  echo BPC credential helper stopped with error %brokerExitCode%. See the message above.
  if "%~1"=="" pause
)
if /i "%~1"=="setup" pause
exit /b %brokerExitCode%
