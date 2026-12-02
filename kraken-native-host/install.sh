#!/usr/bin/env bash
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ ${EUID:-$(id -u)} == 0 ]]; then echo 'Ejecuta sin sudo; el instalador solicitara sudo solo para paquetes del sistema.'; exit 1; fi
check() { command -v python3 >/dev/null && python3 -c 'import sys,tkinter,venv,ensurepip; assert sys.version_info >= (3,10)' >/dev/null 2>&1 && command -v ffmpeg >/dev/null && command -v ffprobe >/dev/null && command -v node >/dev/null && command -v npm >/dev/null; }
if ! check; then
  echo 'Faltan dependencias del sistema (Python 3.10+, Tk, venv, FFmpeg, Node o npm).'
  if command -v apt-get >/dev/null; then
    sudo apt-get update; sudo apt-get install python3 python3-tk python3-venv ffmpeg nodejs npm
  elif command -v dnf >/dev/null; then
    sudo dnf install python3 python3-tkinter python3-pip ffmpeg nodejs npm
  elif command -v pacman >/dev/null; then
    sudo pacman -S --needed python python-pip tk ffmpeg nodejs npm
  else echo 'Instala las dependencias con el gestor de tu distribucion y vuelve a ejecutar.'; exit 1; fi
fi
check || { echo 'Dependencias incompletas; comprueba el gestor de paquetes.'; exit 1; }
cd "$DIR"
if [[ ! -x .venv/bin/python ]]; then python3 -m venv --system-site-packages .venv; fi
if ! .venv/bin/python -c 'import requests, Crypto.Cipher.AES, yt_dlp'; then
  .venv/bin/python -m pip install --no-cache-dir --disable-pip-version-check requests pycryptodome 'yt-dlp[default]'
fi
.venv/bin/python youtube_engine.py
if ! node -e "if(require('./node_modules/libav.js/package.json').version !== '6.11.9') process.exit(1)" 2>/dev/null; then
  if [[ -f libav.js-6.11.9.tgz ]]; then npm install --ignore-scripts --no-audit --no-fund --no-save ./libav.js-6.11.9.tgz; else npm install --ignore-scripts --no-audit --no-fund --no-save libav.js@6.11.9; fi
fi
node libav-check.cjs
node deploy-libav.cjs
# Separate dependency directory: npm must not prune LibAV.
if ! node -e "if(require('./mux-deps/node_modules/mux.js/package.json').version !== '6.3.0') process.exit(1)" 2>/dev/null; then
  mkdir -p mux-deps
  npm install --prefix mux-deps --ignore-scripts --no-audit --no-fund --no-save mux.js@6.3.0 || echo 'Aviso: no se pudo instalar mux.js.'
fi
node deploy-mux.cjs || echo 'Aviso: motor MPEG-TS adicional no disponible; se conservan los motores anteriores.'
python3 -c "import json,shutil; open('runtime.json','w',encoding='utf-8').write(json.dumps({k:shutil.which(k) for k in ('ffmpeg','ffprobe')}))"
chmod +x host.sh
echo "Carga $DIR/../kraken-catcher desde el gestor de extensiones y copia su ID."
python3 setup_browser.py "$@"
