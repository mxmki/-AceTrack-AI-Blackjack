@echo off
setlocal
cd /d "%~dp0"
title AceTrack 6
py -3.12 -c "import sys" >nul 2>&1
if not errorlevel 1 (
    py -3.12 -I launch.py %*
) else (
    python -c "import sys; sys.exit(0 if sys.version_info[:2] in [(3,11),(3,12)] else 1)" >nul 2>&1
    if errorlevel 1 (
        echo Install 64-bit Python 3.12 from python.org, then open START.bat again.
        pause
        exit /b 1
    )
    python -I launch.py %*
)
if errorlevel 1 pause
endlocal
