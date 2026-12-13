"""Build the standalone scene without requiring Node or a JS bundler."""
from pathlib import Path
from shutil import copy2, copytree

SCENE = Path(__file__).resolve().parents[1]
ASSETS = ('index.html', 'lake.html', 'src', 'vendor', 'assets')


def build(source=SCENE, output=SCENE / 'dist'):
    output.mkdir(parents=True, exist_ok=True)
    for name in ASSETS:
        item = source / name
        if item.is_dir():
            copytree(item, output / name, dirs_exist_ok=True)
        else:
            copy2(item, output / name)
    (output / '.airform-build').write_bytes(b'AIRFORM production\n')
    return output


if __name__ == '__main__':
    print('生产构建', build())
