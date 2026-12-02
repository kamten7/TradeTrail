@echo off
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0local.ps1" -Action Start
exit /b %errorlevel%
