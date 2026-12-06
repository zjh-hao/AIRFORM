"""Register and start the local Astra Python workshop on Windows."""
import argparse
from pathlib import Path
import os
import subprocess
import winreg

ROOT = Path(__file__).resolve().parents[1]
PYTHON = ROOT / '.venv' / 'Scripts' / 'python.exe'
SCENE_PORT = 4297


def register(port=4197):
    pythonw = PYTHON.with_name('pythonw.exe')
    if not pythonw.is_file():
        raise FileNotFoundError(pythonw)
    protocol = 'airform-v11' if port == SCENE_PORT else 'airform-astra-python'
    scheme = rf'Software\Classes\{protocol}'
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, scheme) as key:
        winreg.SetValueEx(key, '', 0, winreg.REG_SZ, 'URL:AIRFORM Astra Python')
        winreg.SetValueEx(key, 'URL Protocol', 0, winreg.REG_SZ, '')
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, scheme + r'\shell\open\command') as key:
        # The handler always starts this workshop. It does not consume URL arguments.
        command = f'"{pythonw}" "{Path(__file__).resolve()}" --port {port}'
        winreg.SetValueEx(key, '', 0, winreg.REG_SZ, command)


def serve(port=4197):
    import msvcrt
    folder = ROOT / 'local-output' / ('launcher' if port == 4197 else f'launcher-{port}')
    folder.mkdir(parents=True, exist_ok=True)
    with (folder / 'launcher.lock').open('a+b') as lock:
        lock.seek(0)
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            return  # A previous click already started the service.
        with (folder / 'workshop.log').open('wb') as log:
            env = {**os.environ, 'PYTHONIOENCODING': 'utf-8'}
            subprocess.run([str(PYTHON), '-u', '-m', 'backend.astra.server', '--port', str(port)],
                           cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT,
                           creationflags=subprocess.CREATE_NO_WINDOW, check=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--register', action='store_true')
    parser.add_argument('--port', type=int, default=4197)
    args = parser.parse_args()
    if not 1024 <= args.port <= 65535:
        parser.error('use a port from 1024 to 65535')
    if args.register:
        if args.port not in (4197, SCENE_PORT):
            parser.error('protocol registration supports ports 4197 and 4297')
        register(args.port)
    else:
        serve(args.port)
