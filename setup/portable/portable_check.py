"""Run AIRFORM.exe --check without a camera or a browser."""
import ctypes
import json
import multiprocessing as mp
import os
import sys
import threading
import time
from http.client import HTTPConnection
from pathlib import Path

def child():
    from backend.astra.camera import AstraCamera
    from backend.astra.openni import find_runtime
    path = find_runtime()
    with os.add_dll_directory(str(path)):
        ctypes.CDLL(str(path/"OpenNI2.dll"))
        ctypes.CDLL(str(path/"OpenNI2/Drivers/orbbec.dll"))

def check():
    from backend.astra.server import MENU, WorkshopServer, handler_for, get_sketch_recognizer
    from backend.astra.hand_tracking import HandTracker
    from backend.astra.hand_gpu import GpuHandTracker
    from backend.astra.head_pose import HeadPoseWorker
    import numpy as np
    root = Path(__file__).resolve().parent
    # Check Python isolation before pythonnet adds the system .NET Framework path.
    assert all(Path(p).resolve().is_relative_to(root) or Path(p).resolve()==root.parent/'AIRFORM.exe'
               for p in sys.path),sys.path
    assert (root / 'scene.pak').is_file()
    from backend.astra.sketch_model import _guide_templates
    assert _guide_templates(), "Missing gesture templates"
    from webview.platforms import winforms
    assert winforms.renderer == "edgechromium", "Install the Microsoft Edge WebView2 Runtime"
    print("OK  Desktop WebView2, scene package and gesture templates")
    job=mp.get_context('spawn').Process(target=child)
    job.start()
    job.join(25)
    if job.is_alive():
        job.terminate()
        job.join()
    assert job.exitcode==0, "OpenNI worker failed"
    print("OK  Portable runtime, camera worker and OpenNI libraries")
    status=get_sketch_recognizer().status()
    assert status["quickdrawReady"] and status["ocrReady"],status
    with WorkshopServer(("127.0.0.1",0),None) as server:
        port=server.server_port
        server.RequestHandlerClass=handler_for(None,MENU,port)
        server.RequestHandlerClass.log_message=lambda *args:None
        threading.Thread(target=server.serve_forever,daemon=True).start()
        client=HTTPConnection('127.0.0.1',port,timeout=8)
        try:
            for url in ["/","/scene/","/scene/lake.html","/scene/src/astra-bridge.js","/scene/vendor/three-r170/build/three.module.js"]:
                client.request("GET",url)
                response=client.getresponse()
                assert response.status==200 and len(response.read())>200,url
            payload={"sceneInput":True,"sceneHint":"lake","viewport":[100,100],
                     "strokes":[[[50,8],[23,50],[77,50],[50,8]],[[50,39],[10,90],[90,90],[50,39]]]}
            client.request("POST","/api/sketch/recognize",json.dumps(payload),
                           {"Content-Type":"application/json","X-KineGlow-Client":"1"})
            assert json.loads(client.getresponse().read())["type"]=="tree"
        finally:
            client.close()
            server.shutdown()
    print("OK  Menu, town, lake, sketch models and spruce gesture")
    frame=np.zeros((480,640,3),dtype=np.uint8)
    for cls in [HandTracker,GpuHandTracker]:
        worker=cls("VIDEO")
        try:
            worker.detect(frame,time.monotonic())
        finally:
            worker.close()
        print("OK ",cls.__name__)
    head=HeadPoseWorker()
    try:
        for _ in range(150):
            head.submit(frame,time.monotonic())
            time.sleep(.08)
            state=head.snapshot()["status"]
            if state!="loading":
                break
        assert state=="lost",state
    finally:
        head.close()
    print("OK  Face Landmarker (blank frame). No physical sensor was opened.")

if __name__=="__main__":
    check()
