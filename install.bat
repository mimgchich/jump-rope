@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
    py -3.12 -m venv .venv || goto failed
)
".venv\Scripts\python.exe" -m pip install -r requirements.txt || goto failed
".venv\Scripts\python.exe" setup_model.py || goto failed
echo Setup complete. Open start.bat to launch.
exit /b 0
:failed
echo Setup failed. Check Python 3.12 and your internet connection.
pause
exit /b 1
