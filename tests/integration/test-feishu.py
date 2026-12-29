#!/usr/bin/env python3
"""Feishu OAuth/document tests with PostgreSQL and a simulated provider; no real Feishu credentials."""
import argparse
import os
import pathlib
import subprocess
import uuid
from urllib.parse import urlsplit, urlunsplit, unquote, parse_qs

root = pathlib.Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
mode = parser.add_mutually_exclusive_group()
mode.add_argument('--browser', action='store_true')
mode.add_argument('--http-only', action='store_true')
mode.add_argument('--agent-only', action='store_true')
args = parser.parse_args()
env = os.environ.copy()
local = root / '.env'
for line in local.read_text().splitlines() if local.exists() else []:
    if '=' in line and not line.lstrip().startswith('#'):
        key, value = line.split('=', 1)
        env.setdefault(key, value)
env.setdefault('GIN_MODE', 'release')
url = urlsplit(env['DATABASE_URL'])
name = 'opengencanvas_auth_test_feishu_' + uuid.uuid4().hex[:8]
admin = {**env, 'PGHOST': url.hostname or '127.0.0.1', 'PGPORT': str(url.port or 5432),
         'PGUSER': unquote(url.username or ''), 'PGPASSWORD': unquote(url.password or ''),
         'PGDATABASE': unquote(url.path.lstrip('/')), 'PGCONNECT_TIMEOUT': '5',
         'PGSSLMODE': parse_qs(url.query).get('sslmode', ['prefer'])[0]}

def sql(command):
    subprocess.run(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-q', '-c', command], env=admin, check=True)

sql('CREATE DATABASE "' + name + '"')
try:
    env['TEST_DATABASE_URL'] = urlunsplit((url.scheme, url.netloc, '/' + name, url.query, url.fragment))
    if args.browser:
        env['FEISHU_BROWSER_ADDR'] = '127.0.0.1:8097'
        env['FEISHU_BROWSER_PUBLIC_URL'] = 'http://127.0.0.1:3037'
    pattern = '^TestFeishuBrowserFixture$' if args.browser else '^(TestFeishuIntegration|TestAgentPluginMigration)$'
    result = subprocess.CompletedProcess([], 0)
    if not args.agent_only:
        packages = ['./internal/httpapi/__test__'] if args.browser else ['./internal/database', './internal/httpapi/__test__']
        result = subprocess.run(['go', 'test', '-race', *packages, '-run', pattern,
                                 '-count=1', '-timeout=16m' if args.browser else '-timeout=2m', '-v'],
                                cwd=root / 'apps/server', env=env)
    if result.returncode == 0 and not args.browser and not args.http_only:
        result = subprocess.run(['go', 'test', '-race', './internal/agent', '-run', '^TestAgentFeishuIntegration$',
                                 '-count=1', '-timeout=2m', '-v'], cwd=root / 'apps/server', env=env)
    raise SystemExit(result.returncode)
finally:
    sql('DROP DATABASE "' + name + '" WITH (FORCE)')
