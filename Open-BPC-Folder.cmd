@echo off
if not exist "%~dp0workspace\deepseek-harness\default-workspace\AGENTS.md" (
  echo Run BPC.cmd first.
  pause
  exit /b 1
)
start "" explorer.exe "%~dp0workspace\deepseek-harness\default-workspace"
