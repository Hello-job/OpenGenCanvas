#!/usr/bin/env python3
"""Run the video tool HTTP/queue scenario in an isolated PostgreSQL database."""
import os
import pathlib
import subprocess
import uuid
from urllib.parse import urlsplit, urlunsplit, unquote, parse_qs

root = pathlib.Path(__file__).resolve().parents[2]
env = os.environ.copy()
local = root / '.env'
if local.exists():
    for line in local.read_text().splitlines():
        if '=' in line and not line.lstrip().startswith('#'):
            key, value = line.split('=', 1)
            env.setdefault(key, value)
source = env.get('DATABASE_URL')
if not source:
    raise SystemExit('DATABASE_URL is required')
url = urlsplit(source)
admin = {
    **env, 'PGHOST': url.hostname or '127.0.0.1', 'PGPORT': str(url.port or 5432),
    'PGUSER': unquote(url.username or ''), 'PGPASSWORD': unquote(url.password or ''),
    'PGDATABASE': unquote(url.path.lstrip('/')),
    'PGSSLMODE': parse_qs(url.query).get('sslmode', ['prefer'])[0], 'PGCONNECT_TIMEOUT': '5',
}

def sql(command):
    subprocess.run(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-q', '-c', command], env=admin, check=True)

name = 'opengencanvas_auth_test_' + uuid.uuid4().hex[:12]
sql('CREATE DATABASE "' + name + '"')
try:
    env['TEST_DATABASE_URL'] = urlunsplit((url.scheme, url.netloc, '/' + name, url.query, url.fragment))
    result = subprocess.run([
        'go', 'test', '-race', './internal/httpapi/__test__', '-run', '^TestVideoToolIntegration$',
        '-timeout', '30m' if env.get('PLATFORM_UI_FIXTURE') else '3m', '-count=1', '-v',
    ], cwd=root / 'apps/server', env=env)
    raise SystemExit(result.returncode)
finally:
    sql('DROP DATABASE "' + name + '" WITH (FORCE)')
