#!/usr/bin/env python3
"""Run blocking/cut persistence checks against a disposable PostgreSQL database."""
import os
from pathlib import Path
import subprocess
import uuid
from urllib.parse import urlsplit, urlunsplit, unquote, parse_qs

root = Path(__file__).resolve().parents[2]
env = os.environ.copy()
for line in (root / '.env').read_text().splitlines():
    if '=' in line and not line.lstrip().startswith('#'):
        key, value = line.split('=', 1)
        env.setdefault(key, value)
url = urlsplit(env['DATABASE_URL'])
name = 'opengencanvas_auth_test_' + uuid.uuid4().hex[:12]
admin = {**env, 'PGHOST': url.hostname or '127.0.0.1', 'PGPORT': str(url.port or 5432),
         'PGUSER': unquote(url.username or ''), 'PGPASSWORD': unquote(url.password or ''),
         'PGDATABASE': unquote(url.path.lstrip('/')), 'PGGSSENCMODE': 'disable',
         'PGSSLMODE': parse_qs(url.query).get('sslmode', ['prefer'])[0]}
def sql(command):
    subprocess.run(['psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-c', command], env=admin, check=True)
sql('CREATE DATABASE "' + name + '"')
try:
    env['TEST_DATABASE_URL'] = urlunsplit((url.scheme, url.netloc, '/' + name, url.query, url.fragment))
    result = subprocess.run(['go', 'test', './internal/studio', './internal/agent', '-run',
                             'TestChoreographyPersistence|TestStudioActorPatch|Test.*CameraPlan|Test.*CameraSubjects',
                             '-count=1'], cwd=root / 'apps/server', env=env)
    raise SystemExit(result.returncode)
finally:
    sql('DROP DATABASE "' + name + '" WITH (FORCE)')
