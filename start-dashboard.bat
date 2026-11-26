@echo off
REM AQUA-AI dashboard - starts the local development server and opens the browser.
REM Keep this window open while you use the dashboard. Press Ctrl+C to stop.
setlocal
cd /d "%~dp0"

where py >nul 2>nul
if %errorlevel%==0 (
  py -3 serve.py %*
  goto done
)

where python >nul 2>nul
if %errorlevel%==0 (
  python serve.py %*
  goto done
)

echo.
echo Python 3 was not found on this computer.
echo Install it from https://www.python.org/downloads/ and tick "Add python.exe to PATH",
echo then double-click start-dashboard.bat again.

:done
echo.
pause
