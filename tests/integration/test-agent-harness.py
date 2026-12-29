#!/usr/bin/env python3
"""Verify Agent acceptance with isolated PostgreSQL and Pi/River. No paid provider."""
import argparse
import json
import os
import pathlib
import signal
import socket
import subprocess
import sys
import time
from urllib import request, error
import uuid
from urllib.parse import parse_qs, unquote, urlsplit, urlunsplit

root = pathlib.Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
mode = parser.add_mutually_exclusive_group()
mode.add_argument('--core', action='store_true', help='require the fixed HTTP acceptance cases and their receipts')
mode.add_argument('--run', default='^TestAgent(Code|ImageAcceptance|Orchestration|ExplicitMemory|DeliverableReview|Role)')
mode.add_argument('--browser', action='store_true', help='keep the verified image scenario open at API port 18191')
mode.add_argument('--mixed-browser', action='store_true', help='verify multi-image and video delivery across real page reloads')
args = parser.parse_args()
env = os.environ.copy()
env.setdefault('GIN_MODE', 'release')
local = root / '.env'
for line in local.read_text().splitlines() if local.exists() else []:
    if '=' in line and not line.lstrip().startswith('#'):
        key, value = line.split('=', 1)
        env.setdefault(key, value)
core_cases = {
    'TestAgentCodeAcceptanceHTTP': ('exact-file-25-bytes', 'report.json'),
    'TestAgentImageAcceptanceHTTP': ('two-images-one-size-mismatch', 'image-report.json'),
}
video_cases = {
    'video_harness_stalled': ('blocked', 'new_run'),
    'video_harness_repaired': ('succeeded', 'none'),
    'video_harness_model-unknown': ('uncertain', 'check_result'),
    'video_harness_uncertain': ('uncertain', 'check_result'),
}
directory = root / '.runtime/agent-harness'
if args.mixed_browser:
    directory /= 'mixed-browser-' + uuid.uuid4().hex
    directory.mkdir(parents=True)
    print(f'Browser receipts: {directory}', flush=True)
if args.core:
    directory /= 'core-' + uuid.uuid4().hex
    directory.mkdir(parents=True)
    summary = {'status': 'setup_incomplete', 'cases': {
        test: {'case': case, 'status': 'not_run'} for test, (case, _) in core_cases.items()
    }}
    summary['video'] = {test: {'status': 'not_run'} for test in video_cases}
    summary_path = directory / 'summary.json'
    summary_path.write_text(json.dumps(summary, indent=2) + '\n')
    print(f'Harness report: {summary_path}', flush=True)

if not env.get('DATABASE_URL'):
    sys.exit('DATABASE_URL is required to create an isolated Harness database')
url = urlsplit(env['DATABASE_URL'])
name = 'opengencanvas_auth_test_harness_' + uuid.uuid4().hex[:8]
admin = {**env, 'PGHOST': parse_qs(url.query).get('host', [url.hostname or '127.0.0.1'])[0], 'PGPORT': str(url.port or 5432),
         'PGUSER': unquote(url.username or ''), 'PGPASSWORD': unquote(url.password or ''),
         'PGDATABASE': unquote(url.path.lstrip('/')), 'PGCONNECT_TIMEOUT': '5',
         'PGSSLMODE': parse_qs(url.query).get('sslmode', ['prefer'])[0]}
env['TEST_DATABASE_URL'] = urlunsplit((url.scheme, url.netloc, '/' + name, url.query, url.fragment))


def sql(command):
    subprocess.run(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-q', '-c', command], env=admin, check=True)


def run_core():
    pattern = '^(' + '|'.join(core_cases) + ')$'
    command = ['go', 'test', '-json', './internal/httpapi/__test__', '-run', pattern,
               '-count=1', '-timeout=5m']
    with subprocess.Popen(command, cwd=root / 'apps/server', env=env, stdout=subprocess.PIPE,
                          text=True) as process:
        for line in process.stdout:
            event = json.loads(line)
            if event.get('Action') in ('output', 'build-output'):
                print(event.get('Output', ''), end='', flush=True)
            test, _, child = event.get('Test', '').partition('/')
            if test not in core_cases:
                continue
            case = summary['cases'][test]
            action = event['Action']
            if test == 'TestAgentImageAcceptanceHTTP' and child in video_cases and action in ('pass', 'skip', 'fail'):
                summary['video'][child]['status'] = action
            if child and action in ('skip', 'fail'):
                case.setdefault('subtests', {})[child] = action
            if not child and action in ('pass', 'skip', 'fail'):
                case.update(status=action, seconds=event.get('Elapsed', 0))
        code = process.wait()
    for test, (case_id, filename) in core_cases.items():
        case = summary['cases'][test]
        if case['status'] == 'pass' and not case.get('subtests'):
            evidence = directory / filename
            try:
                receipt = json.loads(evidence.read_text())
            except FileNotFoundError:
                case['status'] = 'missing_evidence'
            except (UnicodeError, json.JSONDecodeError):
                case['status'] = 'invalid_evidence'
            else:
                if isinstance(receipt, dict) and receipt.get('case') == case_id:
                    case['evidence'] = filename
                else:
                    case['status'] = 'invalid_evidence'
        if case['status'] != 'pass' or case.get('subtests'):
            code = code or 1
    for test, (status, next_action) in video_cases.items():
        entry = summary['video'][test]
        filename = 'video-' + test.removeprefix('video_harness_') + '.json'
        if entry['status'] == 'pass':
            try:
                receipt = json.loads((directory / filename).read_text())
                run = receipt['runs'][0]
                if run['runId'] == receipt['rootRunId'] and run['status'] == status and run['nextAction'] == next_action:
                    entry['evidence'] = filename
                else:
                    entry['status'] = 'invalid_evidence'
            except (OSError, ValueError, KeyError, TypeError, IndexError):
                entry['status'] = 'invalid_evidence'
        if entry['status'] != 'pass':
            code = code or 1
    summary['status'] = 'failed' if code else 'passed'
    summary_path.write_text(json.dumps(summary, indent=2) + '\n')
    return code


report = directory / 'report.json'
report.unlink(missing_ok=True)
env['AGENT_HARNESS_REPORT'] = str(report)
pattern = args.run
if args.browser:
    pattern = '^TestAgentImageAcceptance'
    done = root / '.runtime/agent-image-harness-ui.done'
    done.unlink(missing_ok=True)
    env['AGENT_UI_FIXTURE'] = str(done)
# Build the runtime once; never run against stale generated JavaScript.
subprocess.run(['pnpm', '--filter', '@opengencanvas/agent-runtime', 'build'], cwd=root, check=True)
def start_mixed_web():
    address = 'http://127.0.0.1:3038'
    api = 'http://127.0.0.1:18191'
    with socket.socket() as probe:
        probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        probe.bind(('127.0.0.1', 3038))
    vite = subprocess.Popen(['pnpm', 'exec', 'vite', '--host', '127.0.0.1', '--port', '3038', '--strictPort'],
                            cwd=root / 'apps/web', env={**env, 'PUBLIC_URL': address, 'API_INTERNAL_URL': api,
                                                  'API_PROXY_TARGET': api}, start_new_session=True)
    try:
        for _ in range(100):
            if vite.poll() is not None:
                raise RuntimeError('fixture Vite exited')
            try:
                with request.urlopen(address + '/@vite/client', timeout=2):
                    return vite
            except (error.URLError, TimeoutError):
                time.sleep(.2)
        raise RuntimeError('fixture Vite did not start')
    except BaseException:
        stop_web(vite)
        raise


def stop_web(vite):
    if vite.poll() is None:
        os.killpg(vite.pid, signal.SIGTERM)
    vite.wait(timeout=10)


vite = None
sql('CREATE DATABASE "' + name + '"')
try:
    if args.mixed_browser:
        env['AGENT_MIXED_BROWSER'] = '1'
        pattern = '^TestAgentMixedCanvasBrowser$'
        vite = start_mixed_web()
    if args.core:
        env.pop('AGENT_UI_FIXTURE', None)
        raise SystemExit(run_core())
    packages = ['./internal/httpapi/__test__'] if args.mixed_browser else ['./internal/agent', './internal/httpapi/__test__']
    result = subprocess.run(['go', 'test', '-p', '1', *packages,
                             '-run', pattern, '-count=1', '-v', '-timeout=28m' if args.browser else '-timeout=5m'],
                            cwd=root / 'apps/server', env=env)
    if args.mixed_browser and result.returncode == 0:
        for case in ('explicit', 'ask'):
            receipt = json.loads((directory / f'mixed-{case}.json').read_text())
            assert (receipt['status'], receipt['imagePosts'], receipt['videoPosts']) == ('succeeded', 2, 1)
    raise SystemExit(result.returncode)
finally:
    if vite:
        stop_web(vite)
    sql('DROP DATABASE "' + name + '" WITH (FORCE)')
