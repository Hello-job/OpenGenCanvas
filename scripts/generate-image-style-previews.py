#!/usr/bin/env python3
"""Explicit, resumable paid preview generation through the authenticated application API.

Credentials are read from IMAGE_STYLE_EMAIL / IMAGE_STYLE_PASSWORD, never saved.
A manifest is written before every POST. Unknown submissions are only looked up.
See docs/image-styles.md before using --generate.
"""
import argparse
import hashlib
import http.cookiejar
import json
import os
from pathlib import Path
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[1]
BASE_PROMPT = '一只白色陶瓷花瓶，插着三枝黄色花朵，放在木桌上，窗边自然光，背景简洁。'
BASE = '/api/v1/tools/image-generator'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--api', default='http://127.0.0.1:8089')
    parser.add_argument('--origin', default='http://127.0.0.1:3032')
    parser.add_argument('--generate', action='store_true', help='Authorize the 32 initial paid POSTs')
    parser.add_argument('--model-id', help='Required on first preparation; choose from --inspect')
    parser.add_argument('--inspect', action='store_true', help='Read public models only; no generation')
    args = parser.parse_args()
    if urllib.parse.urlsplit(args.api).hostname not in ('127.0.0.1', 'localhost'):
        raise SystemExit('Use a loopback API; credentials are only sent to this local app')
    api = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def request(path, body=None):
        req = urllib.request.Request(args.api + path,
            data=None if body is None else json.dumps(body, ensure_ascii=False).encode(),
            headers={'Origin': args.origin, 'X-OpenGenCanvas-Request': '1', 'Content-Type': 'application/json'})
        with api.open(req, timeout=45) as response:
            return json.load(response)

    request('/api/v1/auth/login', {
        'email': os.environ['IMAGE_STYLE_EMAIL'], 'password': os.environ['IMAGE_STYLE_PASSWORD'],
    })
    me = request('/api/v1/auth/me')
    models = request('/api/v1/models')['models']
    if args.inspect:
        for model in models:
            if model['kind'] == 'image':
                print(json.dumps({k: model.get(k) for k in ('id', 'name', 'revision', 'fields', 'defaults')}, ensure_ascii=False))
        return
    folder = ROOT / '.runtime/image-style-previews'
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / 'manifest.json'

    def save(data):
        tmp = path.with_suffix('.tmp')
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
        tmp.replace(path)

    if path.exists():
        manifest = json.loads(path.read_text())
        if manifest['userId'] != me['id']:
            raise SystemExit('Manifest belongs to another account')
    else:
        if not args.model_id:
            raise SystemExit('Inspect and select --model-id first')
        model = next(m for m in models if m['id'] == args.model_id)
        if 'gpt' not in model['name'].lower() or model['kind'] != 'image' or not model['canGenerate']:
            raise SystemExit('An enabled GPT Image model is required')
        parameters = {f['key']: f['default'] for f in model['fields']}
        # Select only values that the published model actually declares.
        for key, preferred in [('ratio', '1:1'), ('resolution', '1K')]:
            field = next((f for f in model['fields'] if f['key'] == key), None)
            if field and any(o['value'] == preferred for o in field.get('options', [])):
                parameters[key] = preferred
        styles = request(BASE + '/styles')['styles']
        if len(styles) != 32:
            raise SystemExit('Expected exactly 32 styles')
        manifest = {'userId': me['id'], 'modelName': model['name'], 'entries': []}
        for style in styles:
            manifest['entries'].append({'id': style['id'], 'state': 'prepared', 'input': {
                'count': 1, 'scopeId': 'personal:' + me['id'], 'requestId': str(uuid.uuid4()),
                'modelId': model['id'], 'templateRevision': model['revision'],
                'prompt': BASE_PROMPT, 'parameters': parameters, 'inputAssetIds': [],
                'style': {'id': style['id'], 'revision': style['revision']},
            }})
        save(manifest)
    print('Model: ' + manifest['modelName'], flush=True)
    # Keep at most two provider jobs active; do not consume the entire user's quota.
    while True:
        active = 0
        unresolved = False
        for entry in manifest['entries']:
            state, inp = entry['state'], entry['input']
            if state in ('complete', 'failed', 'rejected'):
                continue
            query = '?' + urllib.parse.urlencode({'scopeId': inp['scopeId']})
            if state == 'posting':
                try:
                    receipt = request(BASE + '/requests/' + inp['requestId'] + query)
                except urllib.error.HTTPError as error:
                    if error.code != 404:
                        raise
                    # Absence is not permission to resend an ambiguous paid POST.
                    unresolved = True
                    continue
                entry['taskId'] = receipt['tasks'][0]['id']
                entry['state'] = state = 'accepted'
                save(manifest)
            if state == 'accepted':
                task = request(BASE + '/tasks/' + entry['taskId'] + query)
                if task['status'] == 'succeeded':
                    if task.get('style', {}).get('revision') != inp['style']['revision']:
                        raise SystemExit('Frozen style mismatch')
                    result = task['result']
                    original = folder / (entry['id'] + '.original')
                    # Downloads never receive supplier credentials or custom headers.
                    with api.open(args.api + result['url'], timeout=60) as response:
                        original.write_bytes(response.read())
                    output = ROOT / 'apps/web/public/image-styles' / (entry['id'] + '.webp')
                    subprocess.run(['cwebp', '-quiet', '-q', '84', '-resize', '640', '640',
                                    str(original), '-o', str(output)], check=True)
                    entry.update(state='complete', assetId=result['id'],
                                 sha256=hashlib.sha256(output.read_bytes()).hexdigest())
                    print(entry['id'] + ': complete', flush=True)
                    save(manifest)
                elif task['status'] in ('failed', 'uncertain'):
                    entry.update(state='failed', errorCode=task['errorCode'], status=task['status'])
                    print(entry['id'] + ': ' + task['errorCode'], flush=True)
                    save(manifest)
                else:
                    active += 1
        for entry in manifest['entries']:
            if entry['state'] != 'prepared' or active >= 2 or unresolved:
                continue
            if not args.generate:
                continue
            entry['state'] = 'posting'
            save(manifest)  # A crash after this point can only resume via receipt lookup.
            try:
                receipt = request('/api/v1/admin/image-style-previews', entry['input'])
            except urllib.error.HTTPError as error:
                if error.code < 500:
                    body = json.load(error)
                    entry.update(state='rejected', errorCode=body.get('error', 'unknown'))
                    save(manifest)
                    print(entry['id'] + ': rejected: ' + entry['errorCode'], flush=True)
                    # Stop on policy/configuration failures instead of rejecting the remaining batch.
                    return
                raise
            entry.update(state='accepted', taskId=receipt['tasks'][0]['id'])
            save(manifest)
            active += 1
            print(entry['id'] + ': accepted', flush=True)
        if unresolved:
            raise SystemExit('Unresolved POST found; reconcile manifest before further paid requests')
        if active == 0:
            break
        time.sleep(5)
    complete = [e for e in manifest['entries'] if e['state'] == 'complete']
    public = {'modelName': manifest['modelName'], 'prompt': BASE_PROMPT, 'previews': [{
        k: e[k] for k in ('id', 'taskId', 'assetId', 'sha256')
    } | {'modelId': e['input']['modelId'], 'templateRevision': e['input']['templateRevision'],
         'styleRevision': e['input']['style']['revision'], 'parameters': e['input']['parameters']}
        for e in complete]}
    (ROOT / 'docs/image-style-previews.json').write_text(json.dumps(public, ensure_ascii=False, indent=2) + '\n')
    print(f'{len(complete)}/32 previews complete', flush=True)


if __name__ == '__main__':
    main()
