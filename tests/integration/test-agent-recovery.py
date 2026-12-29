#!/usr/bin/env python3
"""Verify Agent continuation and memory completion with disposable PostgreSQL and real Pi."""
import argparse
import os
import pathlib
import subprocess
import uuid
from urllib.parse import parse_qs, unquote, urlsplit, urlunsplit

root = pathlib.Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument('--browser', action='store_true')
parser.add_argument('--memory-only', action='store_true')
args = parser.parse_args()
env = os.environ.copy()
local = root / '.env'
for line in local.read_text().splitlines() if local.exists() else []:
    if '=' in line and not line.lstrip().startswith('#'):
        key, value = line.split('=', 1)
        env.setdefault(key, value)
url = urlsplit(env['DATABASE_URL'])
name = 'opengencanvas_auth_test_recovery_' + uuid.uuid4().hex[:8]
admin = {**env, 'PGHOST': url.hostname or '127.0.0.1', 'PGPORT': str(url.port or 5432),
         'PGUSER': unquote(url.username or ''), 'PGPASSWORD': unquote(url.password or ''),
         'PGDATABASE': unquote(url.path.lstrip('/')), 'PGCONNECT_TIMEOUT': '5',
         'PGSSLMODE': parse_qs(url.query).get('sslmode', ['prefer'])[0]}
env.setdefault('GIN_MODE', 'release')


def sql(command):
    subprocess.run(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-q', '-c', command], env=admin, check=True)


subprocess.run(['pnpm', '--filter', '@opengencanvas/agent-runtime', 'build'], cwd=root, check=True)
sql('CREATE DATABASE "' + name + '"')
try:
    env['TEST_DATABASE_URL'] = urlunsplit((url.scheme, url.netloc, '/' + name, url.query, url.fragment))
    if args.browser:
        done = root / '.runtime/agent-recovery-ui.done'
        done.unlink(missing_ok=True)
        env['AGENT_UI_FIXTURE'] = str(done)
        env['AGENT_RECOVERY_UI'] = '1'
    checks = [] if args.memory_only else [('./internal/httpapi/__test__', '^TestAgentIntegration$')]
    if not args.browser:
        checks.append(('./internal/agent', '^TestAgentMemoryIntegration$'))
    for package, pattern in checks:
        result = subprocess.run(['go', 'test', '-race', package, '-run', pattern, '-count=1',
                                 '-timeout=6m' if args.browser else '-timeout=3m', '-v'],
                                cwd=root / 'apps/server', env=env)
        if result.returncode:
            raise SystemExit(result.returncode)
finally:
    sql('DROP DATABASE "' + name + '" WITH (FORCE)')
