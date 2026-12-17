@echo off
setlocal
rem Prefer Windows PowerShell modules when launched from PowerShell 7.
set "PSModulePath=%SystemRoot%\System32\WindowsPowerShell\v1.0\Modules;%PSModulePath%"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Update-BPC.ps1"
set "result=%errorlevel%"
if not "%result%"=="0" echo Update stopped. See the message above.
pause
exit /b %result%
