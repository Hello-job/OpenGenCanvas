"""Start the isolated local checkout with an OpenGenCanvas login and a test-only wallet."""
import argparse
import base64
import os
from pathlib import Path
import secrets
import subprocess
from urllib.parse import parse_qs, unquote, urlsplit

from recharge_gateway import configure_wallet, gateway_environment

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--gateway', action='store_true', help='Enable the local fixed-reply New API supplier')
args = parser.parse_args()

root = Path(__file__).resolve().parents[1]
runtime = root / '.runtime' / 'recharge-sandbox'
runtime.mkdir(mode=0o700, parents=True, exist_ok=True)
settings = dict(line.split('=', 1) for line in (root / '.env').read_text().splitlines()
                if '=' in line and not line.startswith('#'))
db = urlsplit(settings['DATABASE_URL'])
if db.hostname not in ('localhost', '127.0.0.1', '::1'):
    raise SystemExit('This local sandbox requires a loopback PostgreSQL server.')
env = {k: os.environ[k] for k in ('HOME','PATH','TMPDIR','LANG') if k in os.environ}
db_name = 'opengencanvas_recharge_test'
pg = {**env, 'PGHOST': db.hostname, 'PGPORT': str(db.port or 5432),
      'PGDATABASE': unquote(db.path[1:]), 'PGUSER': unquote(db.username or ''),
      'PGPASSWORD': unquote(db.password or ''),
      'PGSSLMODE': parse_qs(db.query).get('sslmode', ['prefer'])[0]}
def run(args, **kwargs):
    return subprocess.run(args, check=True, **kwargs)
def secret_file(name, value):
    file = runtime / name
    try:
        fd = os.open(file, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    except FileExistsError:
        return file
    with os.fdopen(fd, 'w') as f:
        f.write(value + '\n')
    return file

if not run(['psql','-XAtc',"SELECT 1 FROM pg_database WHERE datname='opengencanvas_recharge_test'"],
           env=pg, capture_output=True).stdout.strip():
    run(['createdb', db_name], env=pg)
api = 'http://127.0.0.1:8099'
web = 'http://localhost:3049'
env.update(DATABASE_URL=db._replace(path='/'+db_name).geturl(), OPENGENCANVAS_TEST_RECHARGE='true',
           HTTP_ADDR='127.0.0.1:8099', PUBLIC_URL=web, ADMIN_PUBLIC_URL='http://localhost:3050',
           API_INTERNAL_URL=api, API_PROXY_TARGET=api,
           NEW_API_CONSOLE_URL='http://127.0.0.1:3048' if args.gateway else '',
           LOCAL_STORAGE_PATH=str(runtime/'media'), AGENT_RUNTIME_PATH=str(root/'apps/agent-runtime/dist/index.js'),
           MODEL_ENCRYPTION_KEY=secret_file('encryption-key',base64.b64encode(secrets.token_bytes(32)).decode()).read_text().strip())
if args.gateway:
    env.update(gateway_environment(root, runtime, settings.get('NEW_API_IMAGE') or
                                   'opengencanvas-new-api:v1.0.0-rc.52-1', secret_file))
binary = runtime / 'opengencanvas'
run(['go','build','-o',str(binary),'./cmd/opengencanvas'],cwd=root/'apps/server',env=env)
run([binary,'migrate'],env=env)
if args.gateway:
    run([binary, 'import-legacy-gateway'], env=env)
pg['PGDATABASE'] = db_name
password = secret_file('password', secrets.token_urlsafe(36))
if not run(['psql','-XAtc',"SELECT 1 FROM users WHERE role='admin'"],env=pg,capture_output=True).stdout.strip():
    run([binary,'admin','init','--email','checkout@example.test','--password-file',password],env=env)
run(['node','scripts/sync-ui-assets.mjs','web'],cwd=root,env=env)
run(['node','scripts/sync-ui-assets.mjs','admin'],cwd=root,env=env)
print('OpenGenCanvas sandbox admin http://localhost:3050/admin/providers', flush=True)
print('OpenGenCanvas checkout sandbox '+web+'/credits', flush=True)
server = subprocess.Popen([binary,'serve'],env=env,cwd=root)
admin = None
try:
    if args.gateway:
        configure_wallet(api, web, password.read_text().strip())
    admin = subprocess.Popen([root/'apps/admin/node_modules/.bin/vite','--host','127.0.0.1','--port','3050','--strictPort'],
                             cwd=root/'apps/admin',env=env)
    run(['pnpm','exec','vite','--host','127.0.0.1','--port','3049','--strictPort'],cwd=root/'apps/web',env=env)
finally:
    if admin is not None:
        admin.terminate()
        admin.wait()
    server.terminate()
    server.wait()
