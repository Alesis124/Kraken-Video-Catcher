@echo off
setlocal
set "DIR=%~dp0"
if exist "%DIR%.venv\Scripts\pythonw.exe" (
    "%DIR%.venv\Scripts\pythonw.exe" "%DIR%host.py" %*
) else (
    pythonw "%DIR%host.py" %*
)
