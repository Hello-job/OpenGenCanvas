"""Dedicated local New API with a loopback-only, fixed-reply supplier."""
import http.cookiejar
import json
import os
import secrets
import subprocess
import time
import urllib.error
import urllib.request

ORIGIN = 'http://127.0.0.1:3048'
CONTAINER = 'opengencanvas-recharge-gateway'
LABEL = 'dev.opengencanvas.recharge-sandbox'
MODEL = 'gpt-6-astra'
IMAGE_MODEL = 'gemini-2.5-flash-image'
SUPPLIER = 'http://127.0.0.1:18251'


def session(origin, headers=None):
    client = urllib.request.build_opener(urllib.request.ProxyHandler({}),
                                         urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    defaults = {'Content-Type': 'application/json', **(headers or {})}

    def request(path, body=None, method=None):
        data = None if body is None else json.dumps(body).encode()
        query = urllib.request.Request(origin + path, data, defaults, method=method)
        with client.open(query, timeout=10) as response:
            return json.load(response)
    return defaults, request


def wait_ready(request, path):
    for _ in range(100):
        try:
            return request(path)
        except (ConnectionError, urllib.error.URLError):
            time.sleep(.3)
    raise RuntimeError(f'Timed out waiting for {path}')


def gateway_environment(root, runtime, image, secret_file):
    def output(args):
        return subprocess.check_output(args, text=True).strip()

    found = output(['docker', 'ps', '-aq', '--filter', f'name=^/{CONTAINER}$'])
    if found and output(['docker', 'inspect', '-f', '{{index .Config.Labels "' + LABEL + '"}}', found]) != '1':
        raise RuntimeError('Sandbox container name already in use')
    fixture = runtime / 'chat-supplier'
    source = root/'tests/integration/fixtures/new-api-chat/main.go'
    rebuild = not fixture.exists() or source.stat().st_mtime_ns > fixture.stat().st_mtime_ns
    if rebuild:
        arch = output(['docker', 'image', 'inspect', image, '--format', '{{.Architecture}}'])
        subprocess.run(['go', 'build', '-o', fixture, source],
                       env={**os.environ, 'GOOS': 'linux', 'GOARCH': arch, 'CGO_ENABLED': '0'}, check=True)
    if found:
        subprocess.run(['docker', 'restart' if rebuild else 'start', found], check=True, stdout=subprocess.DEVNULL)
    else:
        subprocess.run(['docker', 'run', '-d', '--name', CONTAINER, '--label', LABEL+'=1',
                        '--restart', 'unless-stopped', '-p', '127.0.0.1:3048:3000',
                        '-v', 'opengencanvas-recharge-gateway-data:/data',
                        '-v', f'{fixture}:/usr/local/bin/chat-supplier:ro', '--entrypoint', '/bin/sh',
                        image, '-c', '/usr/local/bin/chat-supplier & exec /new-api'], check=True)
    headers, request = session(ORIGIN)

    def api(path, body=None, method=None):
        result = request(path, body, method)
        if not result['success']:
            raise RuntimeError(f'Sandbox gateway rejected {path.split("?")[0]}')
        return result.get('data')

    setup = wait_ready(request, '/api/setup')['data']
    password = secret_file('gateway-password', secrets.token_hex(24)).read_text().strip()
    if not setup['status']:
        api('/api/setup', {'username': 'fixture', 'password': password, 'confirmPassword': password})
    login = api('/api/user/login', {'username': 'fixture', 'password': password})
    headers.update({'New-Api-User': str(login['user']['id']), 'Authorization': 'Bearer '+login['access_token']})
    channels = api('/api/channel/')
    rows = channels['items'] or []
    if len(rows) != channels['total'] or any(c['base_url'] != SUPPLIER for c in rows):
        raise RuntimeError('Test recharge requires a dedicated gateway containing only the loopback supplier')
    for name, model in [('checkout-fixture', MODEL), ('checkout-image-fixture', IMAGE_MODEL)]:
        if not any(c['name'] == name and c['models'] == model for c in rows):
            api('/api/channel/', {'mode': 'single', 'channel': {'name': name, 'type': 1,
                'group': 'default', 'models': model, 'base_url': SUPPLIER, 'key': 'sandbox-only', 'status': 1}})
    api('/api/option/', {'key': 'RetryTimes', 'value': '0'}, 'PUT')
    api('/api/option/', {'key': 'ModelPrice', 'value': json.dumps({MODEL: .001, IMAGE_MODEL: .005})}, 'PUT')
    tokens = api('/api/token/')['items']
    if not any(t['name'] == 'checkout-media' for t in tokens):
        api('/api/token/', {'name': 'checkout-media', 'unlimited_quota': True, 'expired_time': -1,
                            'group': 'default', 'model_limits_enabled': True, 'model_limits': ','.join([MODEL, IMAGE_MODEL])})
        tokens = api('/api/token/')['items']
    token_id = next(t['id'] for t in tokens if t['name'] == 'checkout-media')
    key = api(f'/api/token/{token_id}/key', {}, 'POST')['key']
    return {'NEW_API_BASE_URL': ORIGIN, 'NEW_API_TOKEN': 'sk-'+key.removeprefix('sk-'),
            'NEW_API_CHAT_PROFILES': json.dumps({MODEL: {'compatibilityProfile': 'openai-chat-v1',
                'maxTokensField': 'max_completion_tokens', 'contextWindow': 128000,
                'maxOutputTokens': 4096, 'capabilitySource': 'Local checkout fixture',
                'allowedReasoningEfforts': [], 'reasoningEffort': 'provider-default'}}),
            'NEW_API_CHAT_RESERVE_MINOR': '1250', 'NEW_API_IMAGE_RESERVE_MINOR': '10000'}


def configure_wallet(api_origin, web, password):
    _, request = session(api_origin, {'Origin': web, 'X-OpenGenCanvas-Request': '1'})
    wait_ready(request, '/healthz')
    request('/api/v1/auth/login', {'email': 'checkout@example.test', 'password': password})
    path = '/api/v1/admin/credits/pricing-policy'
    terms = request(path)
    if not terms['policy'].get('markupPercent'):
        terms['policy'].update(cnyPerUsd='7', cnyPerCredit='0.01', markupPercent='20')
        terms['preview'] = request(path+'/preview', terms)['preview']
        request(path, terms, 'PUT')
    path = '/api/v1/admin/settings/runtime-policy'
    policy = request(path)
    if policy['policy']['creditBillingMode'] != 'enforced':
        policy['policy']['creditBillingMode'] = 'enforced'
        request(path, {'version': policy['version'], 'policy': policy['policy']}, 'PUT')
