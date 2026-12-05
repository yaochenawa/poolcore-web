@echo off
chcp 65001 >nul
title POOLCORE Server Console
cd /d "%~dp0"
echo.
echo   POOLCORE 199X - Server Console
echo   -----------------------------------------------
echo   Window open    = website online (this console)
echo   Close window   = website offline
echo   -----------------------------------------------
echo.
node server.js --tunnel
echo.
echo   Server stopped.
pause
