#!/usr/bin/env python3
"""Register the native host for the manually loaded extension, in this folder."""
import argparse
import json
import os
from pathlib import Path
import re

HOST_NAME = 'com.krakencatcher.host'
WINDOWS = ('BraveSoftware\\Brave-Browser', 'Google\\Chrome', 'Microsoft\\Edge', 'Chromium', 'Vivaldi')
LINUX = ('BraveSoftware/Brave-Browser', 'google-chrome', 'google-chrome-beta', 'chromium', 'microsoft-edge', 'vivaldi')


def validate_id(value):
    value = value.strip()
    if not re.fullmatch(r'[a-p]{32}', value):
        raise ValueError('ID invalido: debe contener 32 letras entre a y p.')
    return value


def register(root, extension_id, config_home=None):
    ident = validate_id(extension_id)
    root = Path(root).resolve()
    host = root / 'kraken-native-host'
    if not (root / 'kraken-catcher' / 'manifest.json').is_file():
        raise ValueError('No se encuentra la carpeta kraken-catcher junto al Native Host.')
    launcher = host / ('host.bat' if os.name == 'nt' else 'host.sh')
    if not launcher.is_file():
        raise ValueError('No se encuentra el lanzador: ' + str(launcher))
    manifest = {'name': HOST_NAME, 'description': 'Kraken Video Catcher - Native Host',
                'path': str(launcher), 'type': 'stdio',
                'allowed_origins': ['chrome-extension://' + ident + '/']}
    data = json.dumps(manifest, indent=2) + '\n'
    if os.name == 'nt':
        import winreg
        f = host / (HOST_NAME + '.json')
        f.write_text(data, encoding='utf-8')
        locations = []
        for browser in WINDOWS:
            registry_path = 'Software\\' + browser + '\\NativeMessagingHosts\\' + HOST_NAME
            # Chromium can search either registry view. Only register our own host.
            for view in (winreg.KEY_WOW64_32KEY, winreg.KEY_WOW64_64KEY):
                try:
                    with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, registry_path, 0, winreg.KEY_SET_VALUE | view) as k:
                        winreg.SetValueEx(k, '', 0, winreg.REG_SZ, str(f))
                    locations.append(registry_path)
                except OSError:
                    if view == winreg.KEY_WOW64_32KEY:
                        raise
        return list(dict.fromkeys(locations))
    launcher.chmod(0o755)
    base = Path(config_home or os.environ.get('XDG_CONFIG_HOME', Path.home() / '.config'))
    browsers = [sub for sub in LINUX if (base / sub).is_dir()] or list(LINUX)
    locations = []
    for sub in browsers:
        f = base / sub / 'NativeMessagingHosts' / (HOST_NAME + '.json')
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(data, encoding='utf-8')
        locations.append(str(f))
    return locations


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('extension_id', nargs='?')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    print('Carpeta de extension:', root / 'kraken-catcher')
    try:
        ident = validate_id(args.extension_id or input('ID de Kraken en el navegador (32 letras): '))
        for location in register(root, ident):
            print('Registrado:', location)
    except (ValueError, OSError, EOFError) as e:
        parser.exit(1, 'No se pudo registrar: ' + str(e) + '\n')
    print('ID registrado:', ident)
    print('Recarga Kraken en el navegador. No muevas esta carpeta despues de instalar.')


if __name__ == '__main__':
    main()
