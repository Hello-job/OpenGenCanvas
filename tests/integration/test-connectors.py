#!/usr/bin/env python3
"""Verify MCP/OAuth with an isolated PostgreSQL database and the real River/Node runtime."""
import os
import pathlib
import subprocess
import uuid
import argparse
from urllib.parse import urlsplit, urlunsplit, unquote, parse_qs

root = pathlib.Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument('--with-web-regression', action='store_true')
args = parser.parse_args()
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
name = 'opengencanvas_auth_test_' + uuid.uuid4().hex[:12]
admin_env = {**env, 'PGHOST': url.hostname or '127.0.0.1', 'PGPORT': str(url.port or 5432), 'PGUSER': unquote(url.username or ''), 'PGPASSWORD': unquote(url.password or ''), 'PGDATABASE': unquote(url.path.lstrip('/')), 'PGSSLMODE': parse_qs(url.query).get('sslmode', ['prefer'])[0], 'PGCONNECT_TIMEOUT': '5'}


def sql(command):
    subprocess.run(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-q', '-c', command], env=admin_env, check=True)


subprocess.run(['pnpm', '--filter', '@opengencanvas/agent-runtime', 'build'], cwd=root, check=True)
sql('CREATE DATABASE "' + name + '"')
try:
    env['TEST_DATABASE_URL'] = urlunsplit((url.scheme, url.netloc, '/' + name, url.query, url.fragment))
    pattern = '^Test(Connector|AgentMedia)Integration$' if args.with_web_regression else '^TestConnector'
    result = subprocess.run(['go', 'test', '-race', './internal/httpapi/__test__', '-run', pattern, '-count=1', '-timeout=20m', '-v'], cwd=root / 'apps/server', env=env)
    raise SystemExit(result.returncode)
finally:
    sql('DROP DATABASE "' + name + '" WITH (FORCE)')
