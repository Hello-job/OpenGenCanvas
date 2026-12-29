#!/usr/bin/env python3
"""Verify canvas/media/task scopes and personal compatibility in isolated databases."""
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
    raise SystemExit('DATABASE_URL is required (must allow creating temporary databases).')
url = urlsplit(source)
admin_env = {**env, 'PGHOST': url.hostname or '127.0.0.1', 'PGPORT': str(url.port or 5432), 'PGUSER': unquote(url.username or ''), 'PGPASSWORD': unquote(url.password or ''), 'PGDATABASE': unquote(url.path.lstrip('/')), 'PGSSLMODE': parse_qs(url.query).get('sslmode', ['prefer'])[0], 'PGCONNECT_TIMEOUT': '5'}
def sql(command):
    # No DSN or credentials in the process arguments or output.
    subprocess.run(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-q', '-c', command], env=admin_env, check=True)
# Each top-level fixture owns its database. Other integration fixtures also write
# platform settings and provider keys; sharing their database invalidates tests.
checks = [
    ('./internal/httpapi/__test__', '^TestResourceScopesIntegration$'),
    ('./internal/database', '^TestResourceScopesMigrationPreservesPersonalData$'),
    ('./internal/httpapi/__test__', '^TestImageGenerationIntegration$'),
    ('./internal/httpapi/__test__', '^TestMediaUploadIntegration$'),
    ('./internal/httpapi/__test__', '^TestImageCropIntegration$'),
    ('./internal/httpapi/__test__', '^TestAudioGenerationIntegration$'),
    ('./internal/httpapi/__test__', '^TestImageOperationsIntegration$'),
    ('./internal/httpapi/__test__', '^TestRepaintIntegration$'),
]
if env.get('RESOURCE_SCOPE_UI_DONE'):
    checks = checks[:1]

for package, pattern in checks:
    name = 'opengencanvas_auth_test_' + uuid.uuid4().hex[:12]
    sql('CREATE DATABASE "' + name + '"')
    try:
        env['TEST_DATABASE_URL'] = urlunsplit((url.scheme, url.netloc, '/' + name, url.query, url.fragment))
        result = subprocess.run(['go', 'test', '-race', package, '-run', pattern, '-timeout', '30m' if env.get('RESOURCE_SCOPE_UI_DONE') else '10m', '-count=1', '-v'], cwd=root / 'apps/server', env=env)
        if result.returncode:
            raise SystemExit(result.returncode)
    finally:
        sql('DROP DATABASE "' + name + '" WITH (FORCE)')
