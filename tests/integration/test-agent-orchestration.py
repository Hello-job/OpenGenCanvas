#!/usr/bin/env python3
"""Run orchestration scenarios against disposable PostgreSQL and the real offline sandbox."""
import argparse
import os
import pathlib
import subprocess
import uuid
from urllib.parse import parse_qs, unquote, urlsplit, urlunsplit

root = pathlib.Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument('--browser', action='store_true')
parser.add_argument('--creative', action='store_true', help='Run only short-drama delegation scenarios')
args = parser.parse_args()
env = os.environ.copy()
env.setdefault('GIN_MODE', 'release')
for line in (root / '.env').read_text().splitlines():
    if '=' in line and not line.lstrip().startswith('#'):
        key, value = line.split('=', 1)
        env.setdefault(key, value)
url = urlsplit(env['DATABASE_URL'])
name = 'opengencanvas_auth_test_orchestration_' + uuid.uuid4().hex[:8]
admin = {**env, 'PGHOST': url.hostname or '127.0.0.1', 'PGPORT': str(url.port or 5432),
         'PGUSER': unquote(url.username or ''), 'PGPASSWORD': unquote(url.password or ''),
         'PGDATABASE': unquote(url.path.lstrip('/')), 'PGCONNECT_TIMEOUT': '5',
         'PGSSLMODE': parse_qs(url.query).get('sslmode', ['prefer'])[0]}
env['TEST_DATABASE_URL'] = urlunsplit((url.scheme, url.netloc, '/' + name, url.query, url.fragment))


def sql(command):
    subprocess.run(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-q', '-c', command], env=admin, check=True)


sql('CREATE DATABASE "' + name + '"')
try:
    if args.browser:
        done = root / '.runtime/agent-orchestration-ui.done'
        done.unlink(missing_ok=True)
        env['AGENT_UI_FIXTURE'] = str(done)
        env['AGENT_CREATIVE_DELEGATION_UI' if args.creative else 'AGENT_ORCHESTRATION_UI'] = '1'
    packages = ['./internal/httpapi/__test__'] if args.browser else ['./internal/agent', './internal/httpapi/__test__']
    pattern = ('^TestAgentOrchestrationCreativeHTTP$' if args.browser else '^TestAgentOrchestrationCreative') if args.creative else (
        '^TestAgentOrchestrationHTTP$' if args.browser else '^TestAgent(Orchestration|ExplicitMemory|DeliverableReview|Role)'
    )
    result = subprocess.run(['go', 'test', *packages, '-run',
                             pattern,
                             '-count=1', '-v', '-timeout=25m' if args.browser else '-timeout=4m'],
                            cwd=root / 'apps/server', env=env)
    raise SystemExit(result.returncode)
finally:
    sql('DROP DATABASE "' + name + '" WITH (FORCE)')
