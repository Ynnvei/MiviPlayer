"""Ship the corresponding application/build source beside the AGPL combination."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import argparse
import hashlib
import json
import os

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('--model-in-runtime', action='store_true', help='Reference the unchanged model supplied in the same Windows sharing package.')
args = parser.parse_args()
version = json.loads((root / 'package.json').read_text(encoding='utf8'))['version']
output = root / 'licenses' / f'MiviPlayer-{version}-Corresponding-Source.zip'
excluded = {'public/audio/afterglow.wav', 'public/artwork/afterglow.webm', 'public/artwork/afterglow.svg'}
model = 'electron/karaoke/models/instrumental.onnx'
if args.model_in_runtime:
    excluded.add(model)
files = []
for directory in ('src', 'electron', 'scripts', 'public', 'vendor', 'licenses', 'tests'):
    for file in (root / directory).rglob('*'):
        if not file.is_file() or file.is_symlink():
            continue
        relative = file.relative_to(root).as_posix()
        if file.suffix.lower() in ('.zip', '.log', '.dmp', '.mp4', '.webm', '.pyc') or '__pycache__' in file.parts or relative in excluded:
            continue
        files.append(file)
for name in ('package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts', 'playwright.config.ts', 'playwright.karaoke.config.ts', 'index.html', 'LICENSE', 'THIRD-PARTY-NOTICES.txt', 'README.md', 'docs/BASELINE.md', 'docs/UPDATE-1.1.20.md', 'docs/UPDATE-1.1.21.md', 'docs/UPDATE-1.1.22.md', 'docs/UPDATE-1.1.24.md', 'docs/UPDATE-1.1.25.md', 'docs/UPDATE-1.1.27.md'):
    files.append(root / name)

markers = [str(Path.home()).encode('utf8'), str(Path.home()).replace('\\', '/').encode('utf8')]
with ZipFile(output, 'w', compression=ZIP_DEFLATED, compresslevel=6) as archive:
    for file in sorted(set(files)):
        content = file.read_bytes()
        if any(marker in content for marker in markers):
            raise SystemExit('Private home-directory marker in source file: ' + file.relative_to(root).as_posix())
        archive.writestr(f'MiviPlayer-{version}-Source/' + file.relative_to(root).as_posix(), content)
    if args.model_in_runtime:
        with (root / model).open('rb') as stream:
            model_sha = hashlib.file_digest(stream, 'sha256').hexdigest()
        archive.writestr(f'MiviPlayer-{version}-Source/README-RUNTIME-MODEL.txt',
                         'This source archive ships with the Windows runtime ZIP. To rebuild karaoke,\n'
                         f'copy resources/app.asar.unpacked/{model}\n'
                         f'from the application folder to {model}\n'
                         f'in this extracted source tree. The unchanged model SHA-256 is:\n{model_sha}\n')
print(json.dumps({'sourceArchive': str(output.relative_to(root)), 'files': len(set(files)), 'bytes': output.stat().st_size, 'sha256': hashlib.sha256(output.read_bytes()).hexdigest()}))
