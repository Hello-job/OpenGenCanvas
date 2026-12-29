@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
node "%~dp0update.mjs" enable
set "code=%errorlevel%"
echo.
pause
exit /b %code%
