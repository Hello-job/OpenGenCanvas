#!/usr/bin/env python3
"""Run the pinned local Centrifugo sidecar. Secrets stay in process environments."""
import hashlib
import json
import os
import pathlib
import subprocess
import sys
from urllib.parse import urlsplit

root = pathlib.Path(__file__).resolve().parents[1]
env = dict(os.environ)
if (root / '.env').exists():
    for line in (root / '.env').read_text().splitlines():
        if '=' in line and not line.lstrip().startswith('#'):
            key, value = line.split('=', 1)
            env.setdefault(key, value)
name = 'opengencanvas-realtime-local'
if '--stop' in sys.argv:
    subprocess.run(['docker', 'rm', '-f', name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
    print('Local realtime sidecar stopped.')
    raise SystemExit(0)
if not env.get('DATABASE_URL') or not env.get('MODEL_ENCRYPTION_KEY'):
    raise SystemExit('DATABASE_URL and MODEL_ENCRYPTION_KEY are required; run make env.')
key = env.get('REALTIME_PROXY_KEY') or hashlib.sha256(('opengencanvas:realtime-proxy:v1:' + env['MODEL_ENCRYPTION_KEY']).encode()).hexdigest()
public = env.get('PUBLIC_URL', 'http://127.0.0.1:3030')
address = env.get('HTTP_ADDR', '127.0.0.1:8088')
port = int(address.rsplit(':', 1)[-1])
dsn = env['DATABASE_URL'].replace('127.0.0.1', 'host.docker.internal').replace('localhost', 'host.docker.internal')
sidecar = urlsplit(env.get('REALTIME_INTERNAL_URL', 'http://127.0.0.1:8000'))
if sidecar.hostname not in ('127.0.0.1', 'localhost'):
    raise SystemExit('Local sidecar requires a loopback REALTIME_INTERNAL_URL.')
realtime_port = sidecar.port or 8000
values = {
    'CENTRIFUGO_CLIENT_ALLOWED_ORIGINS': public,
    'CENTRIFUGO_CLIENT_PROXY_CONNECT_ENDPOINT': f'http://host.docker.internal:{port}/internal/realtime/connect',
    'CENTRIFUGO_CLIENT_PROXY_REFRESH_ENDPOINT': f'http://host.docker.internal:{port}/internal/realtime/refresh',
    'CENTRIFUGO_CHANNEL_PROXY_PUBLISH_ENDPOINT': f'http://host.docker.internal:{port}/internal/realtime/publish',
    'CENTRIFUGO_CLIENT_PROXY_CONNECT_HTTP_STATIC_HEADERS': json.dumps({'X-OpenGenCanvas-Realtime': key}),
    'CENTRIFUGO_CLIENT_PROXY_REFRESH_HTTP_STATIC_HEADERS': json.dumps({'X-OpenGenCanvas-Realtime': key}),
    'CENTRIFUGO_CHANNEL_PROXY_PUBLISH_HTTP_STATIC_HEADERS': json.dumps({'X-OpenGenCanvas-Realtime': key}),
    'CENTRIFUGO_CONSUMERS_CANVAS_POSTGRESQL_DSN': dsn,
}
revision = hashlib.sha256(json.dumps(values, sort_keys=True).encode()).hexdigest()
existing = subprocess.run(['docker', 'inspect', '--format', '{{json .Config.Labels}}', name], capture_output=True, text=True)
if existing.returncode == 0:
    labels = json.loads(existing.stdout)
    running = subprocess.check_output(['docker', 'inspect', '--format', '{{.State.Running}}', name], text=True).strip()
    if labels.get('opengencanvas.realtime.config') == revision and running == 'true':
        print('Local realtime sidecar is already running.')
        raise SystemExit(0)
    subprocess.run(['docker', 'rm', '-f', name], stdout=subprocess.DEVNULL, check=True)
options = []
for key in values:
    options += ['--env', key]
subprocess.run([
    'docker', 'run', '--detach', '--name', name, '--restart', 'unless-stopped',
    '--label', 'opengencanvas.realtime.config=' + revision,
    '-p', f'127.0.0.1:{realtime_port}:8000', '-v', str(root / 'deploy/realtime/config.json') + ':/centrifugo/config.json:ro',
    *options, 'centrifugo/centrifugo:v6.8.3@sha256:723aac6035075d62f5aba0e36a60be05d62019df86fe7a59f34857a6a099a10e',
    'centrifugo', '-c', '/centrifugo/config.json',
], env={**env, **values}, stdout=subprocess.DEVNULL, check=True)
print(f'Local realtime sidecar started on 127.0.0.1:{realtime_port}.')
