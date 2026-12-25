@echo off
cd /d "%~dp0"
node -e "process.exit(process.versions.node.split(\".\")[0] < 20 ? 1 : 0)" >nul 2>nul
if errorlevel 1 (
  echo Sneaker Bot needs Node.js. Install it from the page that opens, then open Sneaker Bot again.
  start "" https://nodejs.org/en/download
  pause
  exit /b 1
)
echo Getting ready, the first time takes a few minutes...
call npm install --no-fund --no-audit --loglevel=error || goto failed
call npx playwright install chromium || goto failed
node src/app.js
pause
exit /b
:failed
echo Setup failed. The reason is above.
pause
