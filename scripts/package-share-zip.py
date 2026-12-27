"""Write and verify the Windows sharing ZIP directly from the released files."""

import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile


def digest(stream):
    return hashlib.file_digest(stream, 'sha256').hexdigest()


spec = json.load(sys.stdin)
runtime = Path(spec['runtime'])
output = Path(spec['output'])
prefix = spec['name'] + '/'
if output.exists():
    raise SystemExit(f'The sharing ZIP already exists: {output}')

runtime_files = {item['file']: item['sha256'] for item in spec['runtimeFiles']}
actual_files = {item.relative_to(runtime).as_posix() for item in runtime.rglob('*') if item.is_file()}
if runtime_files.keys() != actual_files:
    raise SystemExit('The runtime directory differs from the verified manifest.')

notice_files = {name: Path(path) for name, path in spec['noticeFiles'].items()}
text_files = {name: text.encode('utf8') for name, text in spec['textFiles'].items()}
expected = {prefix + name: sha256 for name, sha256 in runtime_files.items()}
descriptor, filename = tempfile.mkstemp(prefix=output.stem + '-', suffix='.part', dir=output.parent)
os.close(descriptor)
temporary = Path(filename)
try:
    with ZipFile(temporary, 'w', ZIP_DEFLATED, compresslevel=5) as archive:
        for name in runtime_files:
            archive.write(runtime / name, prefix + name)
        for name, source in notice_files.items():
            with source.open('rb') as stream:
                expected[prefix + name] = digest(stream)
            archive.write(source, prefix + name, ZIP_STORED if source.suffix == '.zip' else ZIP_DEFLATED)
        for name, payload in text_files.items():
            expected[prefix + name] = hashlib.sha256(payload).hexdigest()
            archive.writestr(prefix + name, payload)

    with ZipFile(temporary) as archive:
        members = archive.namelist()
        if len(members) != len(expected) or set(members) != expected.keys():
            raise ValueError('Unexpected files in the sharing ZIP.')
        for name, sha256 in expected.items():
            with archive.open(name) as stream:
                if digest(stream) != sha256:
                    raise ValueError(f'The ZIP copy differs from the source: {name}')

    temporary.rename(output)
finally:
    temporary.unlink(missing_ok=True)

with output.open('rb') as stream:
    print(json.dumps({'bytes': output.stat().st_size, 'sha256': digest(stream)}))
