#!/usr/bin/env python3
"""Verify execution accounting against real business handlers in isolated databases."""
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
query = parse_qs(url.query)
# Use the same host for database lifecycle commands and Go, including isolated Unix sockets.
admin_env = {
    **env,
    'PGHOST': query.get('host', [url.hostname or '127.0.0.1'])[0],
    'PGPORT': str(url.port or 5432),
    'PGUSER': unquote(url.username or ''),
    'PGPASSWORD': unquote(url.password or ''),
    'PGDATABASE': unquote(url.path.lstrip('/')),
    'PGSSLMODE': query.get('sslmode', ['prefer'])[0],
    'PGCONNECT_TIMEOUT': '5',
}


def check_gateway_dependencies():
    graph = subprocess.check_output(
        ['go', 'list', '-deps', './internal/gateway', './internal/httpapi/gateway'],
        cwd=root / 'apps/server', env=env, text=True,
    )
    forbidden = {'opengencanvas.local/server/internal/' + name for name in ('credits', 'sales', 'storefront')}
    leaked = forbidden.intersection(graph.splitlines())
    if leaked:
        raise SystemExit('Gateway imports business packages: ' + ', '.join(sorted(leaked)))


def sql(command):
    # No DSN or credentials in the process arguments or output.
    subprocess.run(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-q', '-c', command], env=admin_env, check=True)
# Each top-level fixture owns its database. Other integration fixtures also write
# platform settings and provider keys; sharing their database invalidates tests.
checks = [
    ('./internal/httpapi/__test__', '^TestCreditExecutionIntegration$'),
    ('./internal/httpapi/__test__', '^TestAgentBillingIntegration$'),
    ('./internal/httpapi/__test__', '^TestAgentEnforcedCreditIntegration$'),
    ('./internal/httpapi/__test__', '^TestAgentMeteredCreditIntegration$'),
    ('./internal/httpapi/__test__', '^TestAgentAstraIntegration$'),
    ('./internal/httpapi/__test__', '^TestAgentGatewayCreditIntegration$'),
    ('./internal/httpapi/__test__', '^TestProviderPricingIntegration$'),
    ('./internal/httpapi/__test__', '^TestAdminModelTrialIntegration$'),
    ('./internal/gateway', '^TestGatewayWithoutRetailPostgres$'),
    ('./internal/storefront', '^TestChannelAdmissionPostgres$'),
    ('./internal/httpapi/__test__', '^TestGatewayStorefrontIntegration$'),
    ('./internal/database', '^TestOfferCutover$'),
    ('./internal/agent', '^TestAgentMemoryBillingIntegration$'),
    ('./internal/agent', '^TestRefreshProviderLogsIntegration$'),
    ('./internal/httpapi/__test__', '^TestVoiceLibraryIntegration$'),
    ('./internal/httpapi/__test__', '^TestAudioGenerationIntegration$'),
    ('./internal/httpapi/__test__', '^TestImageGenerationIntegration$'),
    ('./internal/httpapi/__test__', '^TestVideoToolIntegration$'),
    ('./internal/httpapi/__test__', '^TestImageOperationsIntegration$'),
    ('./internal/httpapi/__test__', '^TestRepaintIntegration$'),
    ('./internal/httpapi/__test__', '^TestScriptTasksIntegration$'),
    ('./internal/httpapi/__test__', '^TestDirectorTasksIntegration$'),
    ('./internal/httpapi/__test__', '^TestStudioIntegration$'),
    ('./internal/httpapi/__test__', '^TestCreditsIntegration$'),
    ('./internal/database', '^TestCanvasImagePriceUpgrade$'),
    ('./internal/database', '^TestResourceScopesMigrationPreservesPersonalData$'),
]

# Include the complete wallet, payment, routing and Agent media journey on demand.
if env.get('CREDIT_EXECUTION_EXTENDED') == '1':
    checks += [
        ('./internal/httpapi/__test__', '^TestAgentUsageIntegration$'),
        ('./internal/httpapi/__test__', '^TestAgentMediaIntegration$'),
        ('./internal/httpapi/__test__', '^TestAgentImageAcceptanceHTTP$'),
        ('./internal/httpapi/__test__', '^TestAgentCodeAcceptanceHTTP$'),
        ('./internal/httpapi/__test__', '^TestLogicalAgentIntegration$'),
        ('./internal/httpapi/__test__', '^TestPaymentsIntegration$'),
        ('./internal/httpapi/__test__', '^TestImageReferencePricingIntegration$'),
        ('./internal/httpapi/__test__', '^TestAgentSessionTitleIntegration$'),
        ('./internal/credits', '^TestCommerceProtocol$'),
    ]
if env.get('RESOURCE_SCOPE_UI_DONE'):
    checks = checks[:1]
elif env.get('CREDIT_EXECUTION_CHECK'):
    checks = [check for check in checks if env['CREDIT_EXECUTION_CHECK'] in check[1]]
    if not checks:
        raise SystemExit('Unknown CREDIT_EXECUTION_CHECK')

if any(package == './internal/gateway' for package, _ in checks):
    check_gateway_dependencies()

for package, pattern in checks:
    name = 'opengencanvas_auth_test_' + uuid.uuid4().hex[:12]
    sql('CREATE DATABASE "' + name + '"')
    try:
        env['TEST_DATABASE_URL'] = urlunsplit((url.scheme, url.netloc, '/' + name, url.query, url.fragment))
        result = subprocess.run(['go', 'test', '-race', package, '-run', pattern, '-timeout', '30m' if env.get('RESOURCE_SCOPE_UI_DONE') else '10m', '-count=1', '-v'], cwd=root / 'apps/server', env=env)
        if result.returncode:
            raise SystemExit(result.returncode)
    finally:
        sql('DROP DATABASE "' + name + '" WITH (FORCE)')
