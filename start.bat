@echo off
setlocal
cd /d "%~dp0"
echo Installing dependencies...
python -m pip install -r requirements.txt
echo.
echo Starting 1xAbbasia...
python app.py
pause
