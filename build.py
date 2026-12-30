"""Rebuild ScrabbleMate as a standalone index.html using only the standard library."""
import argparse
import base64
import hashlib
import json
from pathlib import Path


PARTS = ('timing.js', 'language.js', 'placement.js', 'tally.js', 'ui.js',
         'exposure.js', 'camera.js', 'touch.js', 'phone.js', 'extra.css', 'phone.css')
WORKER = ('grid.js', 'dense.js', 'surface.js', 'tracking.js', 'letters.js',
          'faces.js', 'board.js', 'changes.js', 'worker.js')
DATA = {'masks': 'dm-masks.bin', 'tile-cnn': 'tile-cnn.bin', 'glare-cnn': 'glare-cnn.bin',
        'da-cor': 'da-cor.txt.gz', 'da-frequency': 'da-frequency.txt.gz'}
FONTS = ('400Regular.woff', '700Bold.woff')
DEBUG = ('archive.js', 'recorder.js', 'style.css')
CAMERA_DEBUG = True  # Set to False to retire the optional recorder.


def inputs(camera_debug=CAMERA_DEBUG):
    """List every file needed for a standalone build, relative to the project root."""
    for name in ('template.html', 'logo.svg', *PARTS):
        yield 'src/' + name
    for name in WORKER:
        yield 'src/camera/' + name
    if camera_debug:
        for name in DEBUG:
            yield 'src/debug/' + name
    for name in ('DANISH_WORDS.md', 'OFL.txt', *DATA.values(), *FONTS):
        yield 'assets/' + name


def b64(path):
    return base64.b64encode(path.read_bytes()).decode('ascii')


def render(root, *, names=('Spiller 1', 'Spiller 2', 'Spiller 3'), vision='', fanfare='null',
           camera_debug=CAMERA_DEBUG):
    src, assets = root/'src', root/'assets'
    page = (src/'template.html').read_text(encoding='utf-8')
    for name in PARTS:
        token = '@@'+name+'@@'
        assert page.count(token) == 1, token
        page = page.replace(token, (src/name).read_text(encoding='utf-8'))
    page = page.replace('@@vision.js@@', vision)
    worker = '\n'.join((src/'camera'/name).read_text(encoding='utf-8') for name in WORKER)
    for token, filename in DATA.items():
        worker = worker.replace(f'@@{token}@@', b64(assets/filename))
    assert '</script' not in worker.lower() and '@@' not in worker
    recorder, styles = 'null', ''
    if camera_debug:
        archive, module, styles = [(src/'debug'/name).read_text(encoding='utf-8') for name in DEBUG]
        version = hashlib.sha256(worker.encode('utf-8')).hexdigest()[:16]
        recorder = f"(()=>{{\nconst readerVersion='{version}';\n{archive}\n{module}\n}})()"
    page = page.replace('@@debug.js@@', recorder).replace('@@debug.css@@', styles)
    terms = (assets/'DANISH_WORDS.md').read_text(encoding='utf-8')
    page = page.replace('@@worker@@', '/*\n'+terms+'*/\n'+worker)
    page = page.replace('@@logo@@', 'data:image/svg+xml;base64,' + b64(src/'logo.svg'))
    page = page.replace('@@players@@', json.dumps(names)).replace('/*fanfare*/', fanfare)
    font = '/*'+(assets/'OFL.txt').read_text(encoding='utf-8')+'*/\n'
    for name in FONTS:
        font += ('@font-face{font-family:DM;font-style:normal;font-weight:' + name[:3] +
                 ';src:url(data:font/woff;base64,' + b64(assets/name) + ') format("woff")}\n')
    page = page.replace('/*fonts*/', font)
    assert '@@' not in page and '/*network*/' not in page
    return page.encode('utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--no-camera-debug', action='store_true', help='Omit the temporary camera recorder')
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    (root/'index.html').write_bytes(render(root, camera_debug=CAMERA_DEBUG and not args.no_camera_debug))
