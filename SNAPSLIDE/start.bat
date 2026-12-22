@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get the LTS version from https://nodejs.org then run this again. & pause & exit /b 1)
start "" cmd /c "timeout /t 2 >nul & start http://localhost:4173"
node server\server.mjs
pause
