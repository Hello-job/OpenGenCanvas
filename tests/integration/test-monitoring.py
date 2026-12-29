"""Exercise only monitoring services on disposable volumes and random loopback ports."""
import base64
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import time
from urllib import error, parse, request

ROOT = Path(__file__).resolve().parents[2]
NAME = 'ogc-monitor-test-' + secrets.token_hex(6)
PASSWORD = secrets.token_hex(16)
PORTS = dict(grafana=3000, collector=4318, prometheus=9090, alertmanager=9093)
SERVICES = [*PORTS, 'loki', 'jaeger']


def compose(*args, **options):
    return subprocess.run(['docker', 'compose', '--env-file', os.devnull, '-p', NAME, *args],
                          cwd=ROOT, check=True, stdout=subprocess.PIPE, text=True, **options).stdout


def configuration():
    env = dict(os.environ, GRAFANA_ADMIN_PASSWORD=PASSWORD, MODEL_ENCRYPTION_KEY='test',
               REALTIME_PROXY_KEY='test', POSTGRES_PASSWORD='test', ALERTMANAGER_CONFIG='')
    raw = compose('-f', 'compose.yaml', '-f', 'compose.workers.yaml', '-f', 'compose.monitoring.yaml',
                  'config', '--format', 'json', env=env)
    services = json.loads(raw)['services']
    for name in ('server', 'worker-agent', 'worker-media', 'worker-system'):
        role = services[name]
        assert role['command'] == ['api' if name == 'server' else name]
        assert role['environment']['OTEL_EXPORTER_OTLP_ENDPOINT'] == 'http://collector:4318'
        assert role['environment']['METRICS_ADDR'] == '0.0.0.0:9091' and not role.get('ports')
        assert 'migrate' in role['depends_on']
    stack = {k: services[k] for k in SERVICES}
    volumes = {}
    for name, service in stack.items():
        service.pop('networks', None)
        service['restart'] = 'no'
        for mount in service.get('volumes', []):
            if mount['type'] == 'volume':
                volumes[mount['source']] = {}
        if name in PORTS:
            service['ports'] = [f'127.0.0.1::{PORTS[name]}']
    return json.dumps(dict(services=stack, volumes=volumes))


def wait(description, check, timeout=90):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            if check():
                print('PASS', description, flush=True)
                return
        except (error.URLError, TimeoutError, ConnectionError):
            pass
        time.sleep(2)
    raise RuntimeError('Timed out waiting for ' + description)


def verify(urls):
    def api(service, path, payload=None):
        headers = {'Content-Type': 'application/json'}
        if service == 'grafana':
            headers['Authorization'] = 'Basic ' + base64.b64encode(('admin:' + PASSWORD).encode()).decode()
        data = json.dumps(payload).encode() if payload else None
        req = request.Request(urls[service] + path, data, headers)
        with request.urlopen(req, timeout=4) as res:
            return json.load(res)

    proxy = '/api/datasources/proxy/uid/'
    wait('Grafana dashboard', lambda: len(api('grafana', '/api/dashboards/uid/ogc-infrastructure')['dashboard']['panels']) >= 10)
    query = '/api/v1/query?' + parse.urlencode({'query': 'up{job="collector"} == 1'})
    wait('Prometheus collector scrape', lambda: api('grafana', proxy + 'prometheus' + query)['data']['result'])
    trace, span = secrets.token_hex(16), secrets.token_hex(8)
    now = time.time_ns()
    resource = {'attributes': [{'key': 'service.name', 'value': {'stringValue': 'ogc-test'}}]}
    item = dict(traceId=trace, spanId=span, name='test', startTimeUnixNano=str(now-1000000), endTimeUnixNano=str(now))
    log = dict(traceId=trace, spanId=span, timeUnixNano=str(now), body={'stringValue': 'ogc-monitor-test'})
    api('collector', '/v1/traces', {'resourceSpans': [{'resource': resource, 'scopeSpans': [{'spans': [item]}]}]})
    api('collector', '/v1/logs', {'resourceLogs': [{'resource': resource, 'scopeLogs': [{'logRecords': [log]}]}]})
    wait('Jaeger trace', lambda: api('grafana', proxy + 'jaeger/api/traces/' + trace)['data'][0]['traceID'] == trace)
    query = parse.urlencode({'query': '{service_name="ogc-test"} |= "ogc-monitor-test"'})
    wait('Loki log with trace ID', lambda: trace in json.dumps(api('grafana', proxy + 'loki/loki/api/v1/query_range?' + query)))
    # No application is running in this project. All four missing role alerts should arrive.
    def alerted():
        return {a['labels'].get('service') for a in api('alertmanager', '/api/v2/alerts')
                if a['labels']['alertname'] == 'RoleUnavailable'} == {'server', 'worker-agent', 'worker-media', 'worker-system'}
    wait('Prometheus to Alertmanager for all four missing roles', alerted, 190)


def main():
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / 'compose.json'
        path.write_text(configuration())
        def run(*args):
            return compose('-f', str(path), *args)
        try:
            run('up', '-d')
            verify({name: 'http://' + run('port', name, str(port)).strip() for name, port in PORTS.items()})
        finally:
            run('down', '--volumes', '--timeout', '10')


if __name__ == '__main__':
    main()
