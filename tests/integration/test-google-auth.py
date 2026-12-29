#!/usr/bin/env python3
"""Run Google auth and existing account tests against isolated PostgreSQL databases."""
import os
import pathlib
import subprocess
import sys
import uuid
from urllib.parse import parse_qs, unquote, urlsplit, urlunsplit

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
    raise SystemExit('DATABASE_URL is required.')
url = urlsplit(source)
admin_env = {
    **env, 'PGHOST': url.hostname or '127.0.0.1', 'PGPORT': str(url.port or 5432),
    'PGUSER': unquote(url.username or ''), 'PGPASSWORD': unquote(url.password or ''),
    'PGDATABASE': unquote(url.path.lstrip('/')),
    'PGSSLMODE': parse_qs(url.query).get('sslmode', ['prefer'])[0], 'PGCONNECT_TIMEOUT': '5',
}


def sql(command):
    subprocess.run(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-q', '-c', command], env=admin_env, check=True)


groups = [
    ('./internal/auth', 'TestGoogle'),
    ('./internal/httpapi/__test__', 'TestGoogleHTTPIntegration'),
    ('./internal/httpapi/__test__', 'TestAccountsIntegration'),
]
if sys.argv[1:] == ['--auth-only']:
    groups = groups[:1]
elif sys.argv[1:]:
    raise SystemExit('usage: test-google-auth.py [--auth-only]')
for package, pattern in groups:
    name = 'opengencanvas_auth_test_' + uuid.uuid4().hex[:12]
    sql('CREATE DATABASE "' + name + '"')
    try:
        child = {**env, 'TEST_DATABASE_URL': urlunsplit((url.scheme, url.netloc, '/' + name, url.query, url.fragment))}
        subprocess.run(['go', 'test', '-race', package, '-run', pattern, '-count=1', '-v'], cwd=root / 'apps/server', env=child, check=True)
    finally:
        sql('DROP DATABASE "' + name + '" WITH (FORCE)')
