@echo off
setlocal
rem Prefer Windows PowerShell modules when launched from PowerShell 7.
set "PSModulePath=%SystemRoot%\System32\WindowsPowerShell\v1.0\Modules;%PSModulePath%"
if "%~1"=="" (
  start "" "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0scripts\Launch-Desktop.ps1"
  exit /b
)
echo Agents 3.0...
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-Agents.ps1" %*
set "agentsExitCode=%errorlevel%"
if not "%agentsExitCode%"=="0" (
  echo Agents 3.0 stopped with error %agentsExitCode%. See the message above.
  if "%~1"=="" pause
)
exit /b %agentsExitCode%
