#!/usr/bin/env python3
"""Verify canvas collaboration in an isolated PostgreSQL database; optionally run a real Centrifugo browser fixture."""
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
checks = [('./internal/httpapi/__test__', '^TestCanvasCollaborationIntegration$')]

for package, pattern in checks:
    name = 'opengencanvas_auth_test_' + uuid.uuid4().hex[:12]
    sql('CREATE DATABASE "' + name + '"')
    try:
        env['TEST_DATABASE_URL'] = urlunsplit((url.scheme, url.netloc, '/' + name, url.query, url.fragment))
        command=['go', 'test', '-race', package, '-run', pattern, '-timeout', '30m' if env.get('COLLAB_UI_DONE') else '10m', '-count=1', '-v']
        if env.get('COLLAB_UI_DONE'):
            process=subprocess.Popen(command,cwd=root/'apps/server',env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
            container='opengencanvas-collab-fixture-'+uuid.uuid4().hex[:8]
            try:
                for line in process.stdout:
                    print(line,end='',flush=True)
                    if 'Collaboration UI ready' in line:
                        docker_dsn=env['TEST_DATABASE_URL'].replace('127.0.0.1','host.docker.internal').replace('localhost','host.docker.internal')
                        cf={**env,
                         'CENTRIFUGO_CLIENT_ALLOWED_ORIGINS':'http://127.0.0.1:3046',
                         'CENTRIFUGO_CLIENT_PROXY_CONNECT_ENDPOINT':'http://host.docker.internal:18246/internal/realtime/connect',
                         'CENTRIFUGO_CLIENT_PROXY_REFRESH_ENDPOINT':'http://host.docker.internal:18246/internal/realtime/refresh',
                         'CENTRIFUGO_CHANNEL_PROXY_PUBLISH_ENDPOINT':'http://host.docker.internal:18246/internal/realtime/publish',
                         'CENTRIFUGO_CLIENT_PROXY_CONNECT_HTTP_STATIC_HEADERS':'{"X-OpenGenCanvas-Realtime":"fixture-realtime-proxy-key"}',
                         'CENTRIFUGO_CLIENT_PROXY_REFRESH_HTTP_STATIC_HEADERS':'{"X-OpenGenCanvas-Realtime":"fixture-realtime-proxy-key"}',
                         'CENTRIFUGO_CHANNEL_PROXY_PUBLISH_HTTP_STATIC_HEADERS':'{"X-OpenGenCanvas-Realtime":"fixture-realtime-proxy-key"}',
                         'CENTRIFUGO_CONSUMERS_CANVAS_POSTGRESQL_DSN':docker_dsn}
                        options=[]
                        for key in cf:
                            if key.startswith('CENTRIFUGO_'):options+=['--env',key]
                        subprocess.run(['docker','run','--rm','-d','--name',container,'-p','127.0.0.1:18046:8000','-v',str(root/'deploy/realtime/config.json')+':/centrifugo/config.json:ro',*options,'centrifugo/centrifugo:v6.8.3','centrifugo','-c','/centrifugo/config.json'],env=cf,check=True,stdout=subprocess.DEVNULL)
                        print('Centrifugo fixture container:',container,flush=True)
                code=process.wait()
                result=subprocess.CompletedProcess(command,code)
            finally:
                if process.poll() is None:process.terminate();process.wait(timeout=30)
                subprocess.run(['docker','rm','-f',container],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        else:
            result = subprocess.run(command,cwd=root/'apps/server',env=env)

        if result.returncode:
            raise SystemExit(result.returncode)
    finally:
        sql('DROP DATABASE "' + name + '" WITH (FORCE)')
