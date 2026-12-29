@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
node "%~dp0update.mjs" disable
set "code=%errorlevel%"
echo.
pause
exit /b %code%
