"""AIRFORM Windows console entry point."""
import os
import socket
import sys
from pathlib import Path

def main():
    app = Path(__file__).resolve().parent
    os.chdir(app)
    os.environ["OPENNI2_REDIST64"] = str(app/"openni")
    if "--check" in sys.argv[1:]:
        from portable_check import check
        check()
        return
    with socket.socket() as probe:
        probe.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        try:
            probe.bind(("127.0.0.1",4297))
        except OSError:
            probe.bind(("127.0.0.1",0))
        port = probe.getsockname()[1]
    print("AIRFORM    樱町  /  镜湖", flush=True)
    print(f"正在启动。浏览器未自动打开时，请访问 http://127.0.0.1:{port}/ 。", flush=True)
    print("使用期间请保留此窗口，按 Ctrl+C 退出。", flush=True)
    from backend.astra import server
    browser = [] if "--no-browser" in sys.argv[1:] else ["--open-browser"]
    sys.argv[1:] = [*browser,"--port",str(port),"--openni-dir",str(app/"openni")]
    server.main()

if __name__ == '__main__':
    main()
