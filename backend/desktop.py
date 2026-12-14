"""Windows desktop entry point shared by the checkout and the packaged EXE."""
import ctypes
from contextlib import contextmanager
from functools import partial
import os
from pathlib import Path
import sys
import threading
import traceback

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.environ.get('LOCALAPPDATA', ROOT / 'local-output')) / 'AIRFORM'


@contextmanager
def local_service(openni, preferred_port=4297):
    from .astra.server import (CaptureManager, IsolatedAstra, MENU, SCENE_DIR,
                               WorkshopServer, get_sketch_recognizer, handler_for)

    for page in (MENU, SCENE_DIR / 'index.html', SCENE_DIR / 'lake.html'):
        if not page.is_file():
            raise FileNotFoundError(page.name)
    manager = CaptureManager(partial(IsolatedAstra, openni_dir=openni), tracked=True)
    # Keep the bound socket instead of probing, closing and racing another process.
    try:
        server = WorkshopServer(('127.0.0.1', preferred_port), None)
    except OSError:
        server = WorkshopServer(('127.0.0.1', 0), None)
    with server:
        port = server.server_port
        server.RequestHandlerClass = handler_for(manager, MENU, port)
        worker = threading.Thread(target=server.serve_forever, args=(0.1,),
                                  name='desktop-service', daemon=True)
        worker.start()
        try:
            threading.Thread(target=get_sketch_recognizer().status,
                             name='sketch-warmup', daemon=True).start()
            yield f'http://127.0.0.1:{port}/'
        finally:
            server.shutdown()
            worker.join()
            manager.stop(shutdown=True)


def show_window(origin, town=False):
    import webview

    webview.settings['ALLOW_FILE_URLS'] = False
    webview.settings['OPEN_EXTERNAL_LINKS_IN_BROWSER'] = False
    webview.settings['SHOW_DEFAULT_MENUS'] = False
    errors = []
    window = webview.create_window(
        'AIRFORM · 樱町与镜湖', origin + ('scene/?input=astra' if town else ''),
        width=1280, height=800, min_size=(800, 500), resizable=True,
        background_color='#1b2530', text_select=False, zoomable=False,
    )

    def check_renderer(renderer):
        if renderer != 'edgechromium':
            errors.append('请安装 Microsoft Edge WebView2 运行时后重试。')
            return False

    def restrict_navigation(sender, event):
        if not str(event.Uri).startswith(origin):
            event.Cancel = True

    def ready(sender, event):
        if not event.IsSuccess:
            errors.append(f'WebView2 启动失败。{event.InitializationException}')
            window.destroy()
            return
        sender.CoreWebView2.NavigationStarting += restrict_navigation
        sender.CoreWebView2.Settings.IsZoomControlEnabled = False

    def configure():
        window.native.webview.CoreWebView2InitializationCompleted += ready

    def desktop_fullscreen(action):
        if action == 'toggle' or (action == 'exit' and window.native.is_fullscreen):
            window.toggle_fullscreen()
        return bool(window.native.is_fullscreen)

    window.events.initialized += check_renderer
    window.events.before_show += configure
    window.expose(desktop_fullscreen)
    webview.start(gui='edgechromium', private_mode=False, storage_path=str(DATA / 'WebView2'),
                  icon=str(ROOT / 'assets' / 'airform.ico'))
    if errors:
        raise RuntimeError(errors[0])


def main():
    check = '--check' in sys.argv
    try:
        DATA.mkdir(parents=True, exist_ok=True)
        if sys.stderr is None or sys.stdout is None:
            # pythonw has no console. Keep diagnostics outside the read-only application.
            sys.stderr = sys.stdout = (DATA / ('check.log' if check else 'desktop.log')).open(
                'w', encoding='utf-8', buffering=1)
        os.chdir(ROOT)
        openni = ROOT / 'openni'
        if openni.is_dir():
            os.environ['OPENNI2_REDIST64'] = str(openni)
        else:
            openni = None
        if check:
            from portable_check import check as self_check
            self_check()
            return 0
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID('AIRFORM.Desktop')
        with local_service(openni) as origin:
            print('AIRFORM', origin, flush=True)
            show_window(origin, '--town' in sys.argv)
        return 0
    except Exception as error:
        traceback.print_exc()
        if not check:
            ctypes.windll.user32.MessageBoxW(
                None, f'无法启动 AIRFORM。\n{error}\n\n请确认已完整解压，并安装 WebView2 运行时。',
                'AIRFORM', 0x10)
        return 1


if __name__ == '__main__':
    sys.exit(main())
