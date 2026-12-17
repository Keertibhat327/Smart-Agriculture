@echo off
setlocal
set "PROJECT_ROOT=%~dp0"
set "DEMO_DIR=%PROJECT_ROOT%ml\teacher-demo"
set "VENV_PY=%DEMO_DIR%\.venv\Scripts\python.exe"

if not exist "%DEMO_DIR%\Smart_AgriClimate_ML_Demo.ipynb" (
  echo Teacher demo notebook was not found:
  echo %DEMO_DIR%\Smart_AgriClimate_ML_Demo.ipynb
  pause
  exit /b 1
)

if not exist "%VENV_PY%" (
  echo Creating an isolated Python environment for the teacher demo...
  where py >nul 2>nul
  if not errorlevel 1 (
    py -3.12 -m venv "%DEMO_DIR%\.venv" 2>nul
    if errorlevel 1 py -3 -m venv "%DEMO_DIR%\.venv"
  ) else (
    python -m venv "%DEMO_DIR%\.venv"
  )
  if errorlevel 1 (
    echo Could not create the Python environment. Install Python 3.12 or newer and try again.
    pause
    exit /b 1
  )
  echo Installing demo packages. Internet access is needed for this first setup.
  "%VENV_PY%" -m pip install --upgrade pip
  if errorlevel 1 goto install_failed
  "%VENV_PY%" -m pip install -r "%DEMO_DIR%\requirements-demo.txt"
  if errorlevel 1 goto install_failed
)

"%VENV_PY%" -c "import jupyterlab, numpy, pandas, sklearn, joblib, matplotlib" >nul 2>nul
if errorlevel 1 (
  echo Repairing or installing the teacher-demo packages...
  "%VENV_PY%" -m pip install -r "%DEMO_DIR%\requirements-demo.txt"
  if errorlevel 1 goto install_failed
)

echo Starting the ML demonstration notebook. Close this window or press Ctrl+C to stop it.
"%VENV_PY%" -m jupyter lab "%DEMO_DIR%\Smart_AgriClimate_ML_Demo.ipynb" --notebook-dir="%DEMO_DIR%"
exit /b %errorlevel%

:install_failed
echo Package installation failed. Check your internet connection and try again.
pause
exit /b 1
