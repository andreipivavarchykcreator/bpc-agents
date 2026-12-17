@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Update-BPC.ps1"
set "result=%errorlevel%"
if not "%result%"=="0" echo Update stopped. See the message above.
pause
exit /b %result%
