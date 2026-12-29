#!/usr/bin/env python3
"""Verify style snapshots and real reference-image dispatch against disposable PostgreSQL."""
import os
import pathlib
import subprocess
import uuid
from urllib.parse import parse_qs, unquote, urlsplit, urlunsplit

root = pathlib.Path(__file__).resolve().parents[2]
env = os.environ.copy()
env.setdefault('GIN_MODE', 'release')
for line in (root / '.env').read_text().splitlines():
    if '=' in line and not line.lstrip().startswith('#'):
        key, value = line.split('=', 1)
        env.setdefault(key, value)
url = urlsplit(env['DATABASE_URL'])
name = 'opengencanvas_auth_test_skill_styles_' + uuid.uuid4().hex[:8]
admin = {**env, 'PGHOST': url.hostname or '127.0.0.1', 'PGPORT': str(url.port or 5432),
         'PGUSER': unquote(url.username or ''), 'PGPASSWORD': unquote(url.password or ''),
         'PGDATABASE': unquote(url.path.lstrip('/')), 'PGCONNECT_TIMEOUT': '5',
         'PGSSLMODE': parse_qs(url.query).get('sslmode', ['prefer'])[0]}
env['TEST_DATABASE_URL'] = urlunsplit((url.scheme, url.netloc, '/' + name, url.query, url.fragment))


def sql(command):
    subprocess.run(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-q', '-c', command], env=admin, check=True)


sql('CREATE DATABASE "' + name + '"')
try:
    result = subprocess.run(['go', 'test', './internal/agent', './internal/httpapi/__test__',
                             '-run', '^Test(SkillStyleGenerationIntegration|PackagingStyleGenerationIntegration|SkillPresentationsIntegration)$',
                             '-count=1', '-v', '-timeout=3m'],
                            cwd=root / 'apps/server', env=env)
    raise SystemExit(result.returncode)
finally:
    sql('DROP DATABASE "' + name + '" WITH (FORCE)')
