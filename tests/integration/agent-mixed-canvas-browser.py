"""Real Chromium client for TestAgentMixedCanvasBrowser. No routes are intercepted."""
import json
import os
from pathlib import Path
import sys
import time

from playwright.sync_api import sync_playwright


def drive(page, cfg):
    base, canvas = cfg['base'], cfg['canvas']
    query = '?canvasId=' + canvas
    canvas_path = '/api/v1/canvases/' + canvas

    def get(path):
        response = page.request.get(base + path)
        assert response.ok, (response.status, path)
        return response.json()

    def wait_for(condition):
        until = time.monotonic() + 70
        while time.monotonic() < until:
            snapshot = get(diag)['runs'][0]
            if condition(snapshot):
                return snapshot
            if snapshot['status'] in ('failed', 'blocked', 'uncertain', 'interrupted', 'cancelled'):
                break
            page.wait_for_timeout(250)
        raise AssertionError((snapshot['status'], snapshot['errorCode'], snapshot['nextAction'],
                              [(m['kind'], m['status'], m['generationStatus'], m['canvasResultState'])
                               for m in snapshot['media']], page.locator('body').inner_text()[-700:]))

    def reload():
        page.reload(wait_until='domcontentloaded')
        page.locator('.react-flow__node').first.wait_for(timeout=35000)
        assert page.evaluate("performance.getEntriesByType('navigation')[0].type") == 'reload'
        page.get_by_role('button', name='Agent 创作', exact=True, expanded=False).click()
        page.locator('#ogc-canvas-assistant').get_by_text(cfg['instruction'], exact=True).first.wait_for()
        assert (get(diag)['runId'], get(prefix + query)['run']['sessionId']) == (run, cfg['session'])

    page.goto(f'{base}/canvas/{canvas}', wait_until='domcontentloaded')
    page.get_by_role('button', name='Agent 创作', exact=True, expanded=False).click()
    page.get_by_role('button', name='历史对话').click()
    page.get_by_role('list', name='历史对话').get_by_title('harness-missing').click()
    page.locator('.react-flow__node').first.wait_for(timeout=45000)
    source = page.locator(f'.react-flow__node[data-id="{cfg["node"]}"]')
    with page.expect_response(lambda r: r.url.endswith('/api/v1/system/browser-errors'), timeout=8000) as report:
        page.evaluate("window.dispatchEvent(new ErrorEvent('error', {message:'private-test-value'}))")
    assert report.value.status == 204, report.value.status
    assert report.value.request.post_data_json == {'app': 'web', 'kind': 'error'}
    assert not report.value.request.header_value('referer'), 'telemetry must omit the page URL'
    source.click(timeout=8000)
    editor = page.locator('#ogc-canvas-assistant [contenteditable=true]').last
    editor.fill(cfg['instruction'])
    with page.expect_response(lambda r: r.url.endswith('/api/v1/agent/runs') and r.request.method == 'POST',
                              timeout=15000) as accepted:
        editor.press('Enter')
    assert accepted.value.status == 202, (accepted.value.status, accepted.value.text())
    run = accepted.value.json()['id']
    submission = accepted.value.request.post_data_json
    prefix = '/api/v1/agent/runs/' + run
    diag = prefix + '/diagnostics' + query
    if cfg['mode'] == 'ask':
        before = wait_for(lambda r: r['status'] == 'waiting_input')
        assert not before['media']
        question = get(prefix + query)['interactions'][0]
        reload()
        pending = get(prefix + query)['interactions']
        assert len(pending) == 1 and pending[0]['id'] == question['id'] and pending[0]['status'] == 'pending'
        assert not get(diag)['runs'][0]['media']
        page.get_by_role('button', name='生成的第一张图').click(timeout=15000)
        page.get_by_role('button', name='确认并继续').click(timeout=5000)
        refresh = {'at': 'waiting_input', 'interactionId': question['id']}
    else:
        before = wait_for(lambda r: len(r['media']) == 3 and
                          all(m['canvasResultState'] == 'saved' for m in r['media'][:2]) and
                          r['media'][2]['generationStatus'] == 'processing')
        refresh = {'at': 'video_in_flight', 'requestIds': [m['id'] for m in before['media']],
                   'taskIds': [m['generationTaskId'] for m in before['media']],
                   'videoStatusBeforeReload': before['media'][2]['generationStatus']}
        reload()
        after = get(diag)['runs'][0]
        assert refresh['taskIds'] == [m['generationTaskId'] for m in after['media']]
        assert after['media'][2]['generationStatus'] != 'succeeded'
        Path(cfg['gate']).touch()

    finished = wait_for(lambda r: r['status'] == 'succeeded')
    media = finished['media']
    assert [m['kind'] for m in media] == ['image', 'image', 'video']
    assert all(m['canvasId'] == canvas and m['canvasResultState'] == 'saved' and
               m['generationStatus'] == 'succeeded' and len(m['outputAssetIds']) == 1 for m in media)
    assert len({m['generationTaskId'] for m in media}) == 3
    if cfg['mode'] == 'explicit':
        assert refresh['requestIds'] == [m['id'] for m in media]
        assert refresh['taskIds'] == [m['generationTaskId'] for m in media]
    assert all(m['inputAssetIds'] == [cfg['reference']] for m in media[:2])
    outputs = [m['outputAssetIds'][0] for m in media]
    selected = 1 if cfg['mode'] == 'explicit' else 0
    assert len(set(outputs + [cfg['reference']])) == 4
    assert media[2]['inputAssetIds'] == [outputs[selected]] and media[2]['durationMs'] == 5000
    nodes = {n['id']: n['data'].get('assetId') for n in get(canvas_path)['nodes']}
    assert len(nodes) == 4 and set(nodes.values()) == set(outputs + [cfg['reference']])
    assert all(nodes[m['canvasNodeId']] == m['outputAssetIds'][0] for m in media)
    assert page.locator('.react-flow__node').count() == 4
    replay = page.request.post(base + '/api/v1/agent/runs', data=submission,
                               headers={'Origin': base, 'X-OpenGenCanvas-Request': '1'})
    assert replay.status == 202 and replay.json()['id'] == run and replay.json()['status'] == 'succeeded'
    return dict(canvasId=canvas, sessionId=cfg['session'], runId=run, status=finished['status'],
                traceId=accepted.value.headers['x-trace-id'], browserReport=report.value.status,
                reload=refresh, canvasNodeCount=len(nodes), replayedRunId=replay.json()['id'], sourceAsset=cfg['reference'], selectedImage=selected+1, media=media)


cfg = json.load(sys.stdin)
with sync_playwright() as playwright:
    chrome = os.environ.get('CHROME_BIN')
    if not chrome and sys.platform == 'darwin':
        chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    browser = playwright.chromium.launch(executable_path=chrome)
    context = browser.new_context(viewport={'width': 1440, 'height': 1000})
    context.add_cookies([{'name': cfg['cookie'], 'value': cfg['token'], 'url': cfg['base'], 'httpOnly': True}])
    try:
        page = context.new_page()
        try:
            print(json.dumps(drive(page, cfg)))
        except Exception:
            print(page.locator('body').inner_text()[-1200:], file=sys.stderr)
            raise
    finally:
        browser.close()
