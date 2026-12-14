"""Build AIRFORM for Windows x64 using the project's Python 3.12 environment."""
import argparse
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

builder = Path(__file__).resolve().parent
root = builder.parents[1]
base = Path(sys.base_prefix)
output = root / "local-output" / "portable"
package_name = "AIRFORM-Windows-x64"


def copy(src, dest):
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dest)

def assemble(out):
    from backend.astra.openni import find_runtime

    try:
        oni = find_runtime()
    except RuntimeError:
        oni = find_runtime(root.parent / "OpenNI-Orbbec/runtime")
    app = out / "app"
    runtime = app / "runtime"
    runtime.mkdir(parents=True, exist_ok=True)
    (runtime/"python312._pth").write_text("python312.zip\n.\nDLLs\nLib/site-packages\n..\nimport site\n", encoding="ascii")
    for pattern in ["python.exe","python3*.dll","msvcp*.dll","vcruntime*.dll","concrt*.dll","vcomp*.dll","zlib.dll","LICENSE_PYTHON.txt","LICENSE.txt"]:
        for src in base.glob(pattern):
            copy(src,runtime/src.name)
    # Conda and the Windows CPython installer use different DLL layouts.
    for name in ["ffi-8.dll","libbz2.dll","libcrypto-3-x64.dll","libssl-3-x64.dll","libexpat.dll","liblzma.dll","sqlite3.dll","zlib1.dll"]:
        if (base/"Library/bin"/name).is_file():
            copy(base/"Library/bin"/name,runtime/name)
    for src in (base/"DLLs").glob("*.dll"):
        copy(src,runtime/"DLLs"/src.name)
    for src in (base/"DLLs").glob("*.pyd"):
        if "test" not in src.name and not src.stem.startswith(("_tkinter","xxlimited")):
            copy(src,runtime/"DLLs"/src.name)
    with zipfile.ZipFile(runtime/"python312.zip","w",zipfile.ZIP_DEFLATED) as lib:
        for src in (base/"Lib").rglob("*.py"):
            rel = src.relative_to(base/"Lib")
            if not set(rel.parts).intersection({"site-packages","test","tests","idlelib","ensurepip","tkinter","turtledemo","venv","__pycache__"}):
                lib.write(src,rel)
    exclude=shutil.ignore_patterns("pip","pip-*.dist-info","__pycache__","*.pyc","*.pyo","*.whl","tests","test","*.pdb","direct_url.json")
    shutil.copytree(root/".venv/Lib/site-packages",runtime/"Lib/site-packages",ignore=exclude,dirs_exist_ok=True)
    for name in ["AIRFORM.html","THIRD_PARTY_NOTICES.md","requirements.txt",".cache/face_landmarker.task"]:
        copy(root/name,app/name)
    for name in ["assets/models","licenses","backend/astra","scene/src","scene/vendor","scene/assets"]:
        shutil.copytree(root/name,app/name,dirs_exist_ok=True,ignore=exclude)
    for name in ["astra-gpu/hand_detector.onnx", "astra-gpu/hand_landmarks_detector.onnx",
                 "sketch-models/en_PP-OCRv4_rec_infer.onnx", "sketch-models/en_dict.txt",
                 "sketch-models/quickdraw-mobilevit-small.onnx", "sketch-models/quickdraw-config.json"]:
        copy(root/".cache"/name,app/".cache"/name)
    for name in ["backend/__init__.py","scene/index.html","scene/lake.html","scene/README.md"]:
        copy(root/name,app/name)
    for name in ["OpenNI2.dll", "OpenNI2/Drivers/orbbec.dll"]:
        if not (oni/name).is_file():
            raise FileNotFoundError(oni/name)
    for directory in [oni, oni/"OpenNI2/Drivers"]:
        for src in directory.iterdir():
            if src.suffix.lower() in (".ini",".dll",".txt") and src.is_file():
                copy(src,app/"openni"/src.relative_to(oni))
    entrypoint(out)


def entrypoint(out):
    from pip._vendor.distlib.scripts import ScriptMaker
    app = out / "app"
    for name in ["portable_check.py","run_airform.py"]:
        copy(builder/name,app/name)
    entry = ScriptMaker(None,str(out))
    entry.variants = {''}
    entry.clobber = True
    entry.executable = r'app\runtime\python.exe'
    entry.make("AIRFORM = run_airform:main", options={'interpreter_args':['-B','-I']})
    (out/"AIRFORM.cmd").write_text('@echo off\ncd /d "%~dp0" || exit /b 1\n"app\\runtime\\python.exe" -B -I -m run_airform\nif errorlevel 1 pause\n', encoding="ascii")
    (out/"使用说明.txt").write_text((builder/"readme.txt").read_text(encoding="utf8"),encoding="utf-8-sig")
    print("Build completed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--zip", action="store_true", help="Create a fresh ZIP instead of a folder")
    args = parser.parse_args()
    if sys.platform != "win32" or sys.version_info[:2] != (3, 12) or sys.maxsize < 2**32:
        parser.error("Use Windows Python 3.12 x64")
    if Path(sys.prefix).resolve() != (root/".venv").resolve():
        parser.error(r"Run .\.venv\Scripts\python.exe setup\portable\pack.py")
    sys.path.insert(0, str(root))
    output.mkdir(parents=True, exist_ok=True)
    if not args.zip:
        dest = output / package_name
        assemble(dest)
        print(dest)
        return

    # Never include logs or extra files from an existing unpacked build.
    with tempfile.TemporaryDirectory(dir=output) as tmp:
        dest = Path(tmp) / package_name
        assemble(dest)
        archive = dest.with_suffix(".zip")
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=5) as package:
            for file in sorted(dest.rglob("*")):
                if file.is_file():
                    package.write(file, file.relative_to(dest.parent))
        with zipfile.ZipFile(archive) as package:
            invalid = package.testzip()
            if invalid:
                raise ValueError(f"ZIP check failed for {invalid}")
        print(archive.replace(output / archive.name))


if __name__ == "__main__":
    main()
