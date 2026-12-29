"""Required suites must execute in fresh local databases, never in a developer's business database."""
import json
import os
from pathlib import Path
import subprocess
import uuid
from urllib.parse import parse_qs, unquote, urlsplit

ROOT = Path(__file__).resolve().parents[2]
HTTP = './internal/httpapi/__test__'
SUITES = [
    ('./cmd/opengencanvas', 'TestRuntimeRoles'),
    ('./internal/agent', 'TestMediaWaitPoolSaturation'),
    ('./internal/agent', 'TestImageParametersGenerationIntegration'),
    ('./internal/jobs', 'TestRiverRoundTripAndRollback'),
    (HTTP, 'TestAccountsIntegration'),
    (HTTP, 'TestCanvasCollaborationIntegration'),
    (HTTP, 'TestImageGenerationIntegration'),
    (HTTP, 'TestCreditsIntegration'),
    (HTTP, 'TestResourceScopesIntegration'),
    (HTTP, 'TestAgentMediaIntegration'),
    (HTTP, 'TestCreditExecutionIntegration'),
]


def run_suite(package, name, env):
    print(f'Running {name}', flush=True)
    command = ['go', 'test', '-json', '-count=1', '-timeout=10m', '-run', f'^{name}$', package]
    passed, skipped = False, []
    with subprocess.Popen(command, cwd=ROOT / 'apps/server', env=env,
                          stdout=subprocess.PIPE, text=True) as process:
        for line in process.stdout:
            event = json.loads(line)
            test = event.get('Test', '')
            if event['Action'] in ('output', 'build-output'):
                print(event['Output'], end='', flush=True)
            if event['Action'] == 'skip':
                skipped.append(test or package)
            if event['Action'] == 'pass' and test == name:
                passed = True
    if process.returncode or not passed or skipped:
        raise SystemExit(f'{name} failed or did not execute completely, skipped={skipped}')


def main():
    url = urlsplit(os.environ.get('CI_DATABASE_URL', ''))
    options = parse_qs(url.query)
    if (url.scheme not in ('postgres', 'postgresql') or url.hostname not in ('127.0.0.1', 'localhost')
            or set(options) - {'sslmode', 'host'} or not options.get('host', ['/'])[0].startswith('/')):
        raise SystemExit('Set CI_DATABASE_URL to a local PostgreSQL admin database URL')
    admin = dict(os.environ, PGHOST=options.get('host', [url.hostname])[0], PGPORT=str(url.port or 5432),
                 PGUSER=unquote(url.username or ''), PGPASSWORD=unquote(url.password or ''),
                 PGDATABASE=unquote(url.path.lstrip('/')), PGCONNECT_TIMEOUT='5',
                 PGSSLMODE=options.get('sslmode', ['prefer'])[0])

    def sql(statement):
        subprocess.run(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-q', '-c', statement], env=admin, check=True)

    for package, test in SUITES:
        name = 'opengencanvas_auth_test_ci_' + uuid.uuid4().hex
        sql(f'CREATE DATABASE "{name}"')
        try:
            env = dict(os.environ, GIN_MODE='release', TEST_DATABASE_URL=url._replace(path='/' + name).geturl())
            run_suite(package, test, env)
        finally:
            sql(f'DROP DATABASE "{name}" WITH (FORCE)')


if __name__ == '__main__':
    main()
