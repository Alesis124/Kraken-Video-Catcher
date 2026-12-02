#!/usr/bin/env bash
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
python3 - "$DIR" <<'PY'
import json, os, pathlib, sys
base=pathlib.Path(os.environ.get('XDG_CONFIG_HOME',pathlib.Path.home()/'.config'))
expected=(pathlib.Path(sys.argv[1])/'host.sh').resolve()
for sub in ('google-chrome','google-chrome-beta','chromium','BraveSoftware/Brave-Browser','microsoft-edge','vivaldi'):
    f=base/sub/'NativeMessagingHosts'/'com.krakencatcher.host.json'
    try:
        data=json.loads(f.read_text())
        if pathlib.Path(data['path']).resolve()==expected:
            f.unlink();print('Registro eliminado:',f)
    except (OSError,ValueError,KeyError):pass
print('Quita Kraken del gestor de extensiones. Tus archivos se conservan.')
PY
