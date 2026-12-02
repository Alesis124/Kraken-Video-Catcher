@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
echo ============================================
echo  Kraken Video Catcher 2.1 - Instalador unico
echo ============================================
call :refreshpath

echo [1/5] Comprobando Python y FFmpeg...
python -c "import sys,tkinter; assert sys.version_info[:2] >= (3,10)" >nul 2>nul
if errorlevel 1 (
  call :installtool Python.Python.3.12
  if errorlevel 1 goto failed
)
python -c "import sys,tkinter; assert sys.version_info[:2] >= (3,10)" >nul 2>nul
if errorlevel 1 goto missing
where ffmpeg >nul 2>nul
if errorlevel 1 (
  call :installtool Gyan.FFmpeg
  if errorlevel 1 goto failed
)
ffmpeg -version >nul 2>nul
if errorlevel 1 goto missing
ffprobe -version >nul 2>nul
if errorlevel 1 goto missing
echo [2/5] Comprobando Node.js y npm...
where node >nul 2>nul
if errorlevel 1 goto installnode
where npm >nul 2>nul
if not errorlevel 1 goto libav
:installnode
call :installtool OpenJS.NodeJS.LTS
if errorlevel 1 goto failed
where node >nul 2>nul
if errorlevel 1 goto missing
where npm >nul 2>nul
if errorlevel 1 goto missing

:libav
if not exist ".venv\Scripts\python.exe" (
  python -m venv .venv
  if errorlevel 1 goto failed
)
".venv\Scripts\python.exe" -c "import requests, Crypto.Cipher.AES, yt_dlp" >nul 2>nul
if errorlevel 1 (
  ".venv\Scripts\python.exe" -m pip install --no-cache-dir --disable-pip-version-check requests pycryptodome "yt-dlp[default]"
  if errorlevel 1 goto failed
)
".venv\Scripts\python.exe" youtube_engine.py
if errorlevel 1 goto failed
echo [3/5] Comprobando LibAV 6.11.9...
if exist "node_modules\libav.js\package.json" (
  node -e "if(require('./node_modules/libav.js/package.json').version !== '6.11.9') process.exit(1)"
  if not errorlevel 1 goto checklibav
)
if exist "libav.js-6.11.9.tgz" (
  call npm install --ignore-scripts --no-audit --no-fund --no-save "./libav.js-6.11.9.tgz"
) else (
  call npm install --ignore-scripts --no-audit --no-fund --no-save libav.js@6.11.9
)
if errorlevel 1 goto failed
:checklibav
node libav-check.cjs
if errorlevel 1 goto failed
node deploy-libav.cjs
if errorlevel 1 goto failed
node -e "if(require('./mux-deps/node_modules/mux.js/package.json').version !== '6.3.0') process.exit(1)" >nul 2>nul
if errorlevel 1 (
  if not exist "mux-deps" mkdir "mux-deps"
  call npm install --prefix "mux-deps" --ignore-scripts --no-audit --no-fund --no-save mux.js@6.3.0
  if errorlevel 1 echo Aviso: no se pudo instalar mux.js.
)
node deploy-mux.cjs
if errorlevel 1 echo Aviso: motor MPEG-TS adicional no disponible; se conservan los motores anteriores.

echo [4/5] Guardando rutas de herramientas...
python -c "import json,shutil; open('runtime.json','w',encoding='utf-8').write(json.dumps({k:shutil.which(k) for k in ('ffmpeg','ffprobe')}))"
if errorlevel 1 goto failed
echo [5/5] Registrando Native Host...
echo Carga la carpeta kraken-catcher de ESTE ZIP desde brave://extensions.
echo Activa Modo desarrollador y copia el ID de la extension recien cargada.
python setup_browser.py %*
if errorlevel 1 goto failed
echo Instalacion completada. Recarga Kraken en el navegador.
pause
exit /b 0

:installtool
where winget >nul 2>nul
if errorlevel 1 (
  echo Falta %~1 y winget no esta disponible. Instala la dependencia desde su web oficial y repite install.bat.
  exit /b 1
)
winget install --id %~1 --exact --accept-package-agreements --accept-source-agreements
if errorlevel 1 exit /b 1
call :refreshpath
exit /b 0

:refreshpath
for /f "usebackq delims=" %%P in (`powershell -NoProfile -Command "$p=@($env:Path,[Environment]::GetEnvironmentVariable('Path','Machine'),[Environment]::GetEnvironmentVariable('Path','User'),(Join-Path $env:ProgramFiles 'nodejs'),(Join-Path $env:LOCALAPPDATA 'Programs\Python\Python312'),(Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links')); ($p -join ';')"`) do set "PATH=%%P"
exit /b 0

:missing
echo Una dependencia sigue sin estar disponible. Abre otra consola y vuelve a ejecutar install.bat.
:failed
echo Instalacion incompleta. Revisa los errores anteriores.
pause
exit /b 1
