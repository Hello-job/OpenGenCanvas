"""One isolated, offline job. The host supplies no mounts, credentials or network."""
import base64
import io
import json
import os
from pathlib import Path, PurePosixPath
import subprocess
import sys
import zipfile

ROOT = Path('/workspace')
MAX_FILES = 2048
MAX_INPUT = 96 * 1024 * 1024
MAX_OUTPUT = 32 * 1024 * 1024


def safe_path(value):
    p = PurePosixPath(value)
    if not value or p.is_absolute() or str(p) != value or '..' in p.parts or '\\' in value or '\0' in value:
        raise ValueError('invalid_path')
    return p


def prepare(request):
    (ROOT / 'tmp').mkdir()
    (ROOT / 'out').mkdir()
    (ROOT / 'node_modules').symlink_to('/opt/skill-libs/node_modules')
    package = ROOT / 'skill'
    package.mkdir()
    archive = base64.b64decode((request.get('archive') or ''), validate=True)
    total = 0
    if archive:
        with zipfile.ZipFile(io.BytesIO(archive)) as z:
            if len(z.infolist()) > MAX_FILES:
                raise ValueError('package_limit')
            for entry in z.infolist():
                rel = safe_path(entry.filename)
                total += entry.file_size
                if total > 64 * 1024 * 1024 or entry.file_size > 48 * 1024 * 1024 or entry.is_dir():
                    raise ValueError('package_limit')
                target = package / rel
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(z.read(entry))
    for item in (request.get('inputs') or []):
        target = ROOT / 'inputs' / safe_path(item['path'])
        body = base64.b64decode(item['data'], validate=True)
        total += len(body)
        if total > MAX_INPUT:
            raise ValueError('input_limit')
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(body)
    for name, text in (request.get('files') or {}).items():
        target = ROOT / 'files' / safe_path(name)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding='utf-8')
    return package


def execute(request):
    package = prepare(request)
    language = request['language']
    executable, extension = {'python': ('python3', '.py'), 'javascript': ('node', '.mjs')}[language]
    source = request.get('source', '')
    if source:
        entry = ROOT / ('main' + extension)
        entry.write_text(source, encoding='utf-8')
    else:
        entry = package / safe_path(request['entry'])
        if not entry.is_file() or entry.suffix not in ('.py', '.js', '.mjs', '.cjs'):
            raise ValueError('invalid_entry')
    env = dict(os.environ, SKILL_ROOT=str(package), SKILL_OUTPUT_DIR=str(ROOT / 'out'))
    with open(ROOT / 'stdout.log', 'wb') as log:
        process = subprocess.run([executable, str(entry), *(request.get('args') or [])], cwd=ROOT,
                                 stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                                 timeout=150, env=env, check=False)
    with open(ROOT / 'stdout.log', 'rb') as log:
        stdout = log.read(12000).decode('utf-8', errors='replace')
    files, total = [], 0
    for target in sorted((ROOT / 'out').rglob('*')):
        if target.is_symlink():
            raise ValueError('output_symlink')
        if not target.is_file():
            continue
        if not target.resolve().is_relative_to(ROOT / 'out'):
            raise ValueError('output_path')
        total += target.stat().st_size
        if total > MAX_OUTPUT or len(files) >= 64:
            raise ValueError('output_limit')
        body = target.read_bytes()
        files.append({'path': str(target.relative_to(ROOT / 'out')), 'data': base64.b64encode(body).decode('ascii')})
    return {'exitCode': process.returncode, 'stdout': stdout, 'files': files}


try:
    payload = sys.stdin.buffer.read(160 * 1024 * 1024 + 1)
    if len(payload) > 160 * 1024 * 1024:
        raise ValueError('request_limit')
    result = execute(json.loads(payload))
except subprocess.TimeoutExpired:
    log = ROOT / 'stdout.log'
    stdout = log.open('rb').read(12000).decode('utf-8', errors='replace') if log.exists() else ''
    result = {'error': 'script_timeout', 'stdout': stdout}
except Exception as error:
    result = {'error': str(error)[:500]}
sys.stdout.write(json.dumps(result, ensure_ascii=False))
