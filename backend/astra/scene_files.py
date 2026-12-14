"""The same read-only scene tree in a checkout or a Windows desktop package."""
from pathlib import Path
from zipfile import Path as ZipPath

ROOT = Path(__file__).resolve().parents[2]
ARCHIVE = ROOT / 'scene.pak'
SCENE_DIR = ZipPath(ARCHIVE) if ARCHIVE.is_file() else ROOT / 'scene'


def scene_file(root, relative):
    # ZIP entries are read directly, never extracted to a client-specified path.
    if '\\' in relative or ':' in relative or '\x00' in relative or any(
            part in ('', '.', '..') for part in relative.split('/')):
        return None
    candidate = root / relative
    if isinstance(candidate, Path):
        candidate = candidate.resolve()
        if not candidate.is_relative_to(root):
            return None
    return candidate if candidate.is_file() else None
