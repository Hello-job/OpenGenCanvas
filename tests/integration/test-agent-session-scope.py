#!/usr/bin/env python3
"""Verify canvas-isolated Agent history against disposable PostgreSQL and real HTTP routes."""
import argparse
import os
import pathlib
import subprocess
import uuid
from urllib.parse import parse_qs, unquote, urlsplit, urlunsplit

root = pathlib.Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument('--browser', action='store_true')
args = parser.parse_args()
env = os.environ.copy()
local = root / '.env'
for line in local.read_text().splitlines() if local.exists() else []:
    if '=' in line and not line.lstrip().startswith('#'):
        key, value = line.split('=', 1)
        env.setdefault(key, value)
url = urlsplit(env['DATABASE_URL'])
name = 'opengencanvas_auth_test_canvas_scope_' + uuid.uuid4().hex[:8]
admin = {**env, 'PGHOST': url.hostname or '127.0.0.1', 'PGPORT': str(url.port or 5432),
         'PGUSER': unquote(url.username or ''), 'PGPASSWORD': unquote(url.password or ''),
         'PGDATABASE': unquote(url.path.lstrip('/')), 'PGCONNECT_TIMEOUT': '5',
         'PGSSLMODE': parse_qs(url.query).get('sslmode', ['prefer'])[0]}
env['TEST_DATABASE_URL'] = urlunsplit((url.scheme, url.netloc, '/' + name, url.query, url.fragment))
env.setdefault('GIN_MODE', 'release')


def sql(command):
    subprocess.run(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-q', '-c', command], env=admin, check=True)


if not (root / 'apps/agent-runtime/dist/index.js').exists():
    subprocess.run(['pnpm', '--filter', '@opengencanvas/agent-runtime', 'build'], cwd=root, check=True)
sql('CREATE DATABASE "' + name + '"')
try:
    if args.browser:
        done = root / '.runtime/agent-scope-ui.done'
        done.unlink(missing_ok=True)
        env['AGENT_SCOPE_UI'] = '1'
        env['AGENT_UI_FIXTURE'] = str(done)
        print('Browser fixture: API 18191, frontend 3038. Touch .runtime/agent-scope-ui.done to finish.', flush=True)
    packages = ['./internal/httpapi/__test__'] if args.browser else ['./internal/database', './internal/httpapi/__test__']
    result = subprocess.run(['go', 'test', *packages,
                             '-run', '^TestAgent(CanvasSessionIsolation|SessionCanvasScopeMigration)$',
                             '-count=1', '-v', '-timeout=25m' if args.browser else '-timeout=2m'],
                            cwd=root / 'apps/server', env=env)
    raise SystemExit(result.returncode)
finally:
    sql('DROP DATABASE "' + name + '" WITH (FORCE)')
