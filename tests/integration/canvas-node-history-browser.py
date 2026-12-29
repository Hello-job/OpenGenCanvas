"""Run against the local TestImageGenerationIntegration browser fixture."""

import json
import re
import sys
import time
import uuid
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


WEB = 'http://127.0.0.1:3133'
HEADERS = {'Origin': WEB, 'X-OpenGenCanvas-Request': '1'}


def read(request, path):
    response = request.get(WEB + path)
    assert response.ok, (path, response.status, response.text())
    return response.json()


def saved_node(request, canvas_path, node_id, task_id, expected_asset=None):
    for _ in range(160):
        nodes = read(request, canvas_path)['nodes']
        node = next((item for item in nodes if item['id'] == node_id), None)
        if node and node.get('taskId') == task_id and node['data'].get('assetId') == expected_asset:
            return node
        time.sleep(0.25)
    raise AssertionError(('canvas did not settle', node_id, task_id, expected_asset, node))


def verify_kind(page, kind, artifact_dir):
    request = page.context.request
    canvas_id = str(uuid.uuid4())
    canvas_path = '/api/v1/canvases/' + canvas_id
    response = request.put(WEB + canvas_path, headers=HEADERS, data={'name': f'节点历史验收 {kind}'})
    assert response.status == 201, (response.status, response.text())
    # The generation-only fixture does not register the separate Agent API.
    page.route(f'**/api/v1/agent/canvases/{canvas_id}/operations',
               lambda route: route.fulfill(json={'operations': []}))
    page.route(f'**/api/v1/agent/canvases/{canvas_id}/media',
               lambda route: route.fulfill(json={'requests': []}))
    page.goto(WEB + '/canvas/' + canvas_id)
    add = page.get_by_role('button', name='添加节点', exact=True)
    initial_notice = page.get_by_role('alertdialog', name='操作提示')
    add.or_(initial_notice).first.wait_for(timeout=25_000)
    page.wait_for_timeout(900)
    if initial_notice.is_visible():
        print('Generation-only fixture startup notice:', initial_notice.inner_text(), flush=True)
        initial_notice.get_by_role('button', name='知道了').click()
    expect(add).to_be_enabled(timeout=25_000)
    add.click()
    page.get_by_role('menuitem', name='图片' if kind == 'image' else '视频', exact=True).click()
    node = page.locator(f'.react-flow__node-{kind}')
    expect(node).to_have_count(1)
    node_id = node.get_attribute('data-id')
    prompt = page.get_by_role('textbox', name='提示词', exact=True)
    if not prompt.count():
        node.click()
    model = page.get_by_role('button', name='选择模型', exact=True)
    target_model = 'Seedream 4.5' if kind == 'image' else 'Seedance 1.5 Pro'
    if target_model.lower() not in model.inner_text().lower():
        model.click()
        page.get_by_role('option', name=re.compile(target_model, re.I)).first.click()
    generate = page.get_by_role('button', name='生成', exact=True)
    attempts = []
    generated_posts = []
    def count_submission(req):
        if req.method == 'POST' and req.url.endswith(f'/api/v1/{kind}-tasks'):
            generated_posts.append(req.url)
    page.on('request', count_submission)
    for label in ('历史结果 A', '历史结果 B'):
        prompt.fill(label)
        expect(generate).to_be_enabled(timeout=15_000)
        with page.expect_response(lambda reply: reply.request.method == 'POST'
                                  and reply.url.endswith(f'/api/v1/{kind}-tasks'), timeout=15_000) as submitted:
            generate.click()
        assert submitted.value.status == 201, submitted.value.text()
        task = submitted.value.json()['id']
        end = time.monotonic() + 40
        while time.monotonic() < end:
            result = read(request, f'/api/v1/{kind}-tasks/{task}')
            if result['status'] == 'succeeded':
                break
            assert result['status'] not in ('uncertain', 'failed', 'cancelled'), result.get('errorCode')
            time.sleep(0.25)
        else:
            raise AssertionError(('generation did not finish', task, result.get('status')))
        asset = result['result']['id']
        saved_node(request, canvas_path, node_id, task, asset)
        attempts.append((task, asset))

    (first_task, first_asset), (second_task, second_asset) = attempts
    assert first_asset != second_asset and first_task != second_task
    history = node.get_by_role('button', name='查看全部 2 个生成结果', exact=True)
    expect(history).to_be_visible(timeout=15_000)
    history.click()
    dialog = page.get_by_role('dialog', name='节点生成历史')
    primary = '当前主图' if kind == 'image' else '当前主视频'
    expect(dialog.get_by_text(primary, exact=True)).to_be_visible()
    active_media = dialog.locator('[aria-pressed=true] img' if kind == 'image' else 'video')
    expect(active_media).to_have_attribute('src', re.compile(second_asset))
    dialog.get_by_role('button', name='下一个结果').click()
    expect(active_media).to_have_attribute('src', re.compile(first_asset))
    dialog.get_by_role('button', name='设置为主图' if kind == 'image' else '设置为主视频').click()
    expect(dialog.get_by_text(primary, exact=True)).to_be_visible()
    selected = saved_node(request, canvas_path, node_id, second_task, first_asset)
    assert selected['data']['outputSelection'] == {
        'taskId': first_task, 'assetId': first_asset, 'baseTaskId': second_task
    }
    assert selected['data']['prompt'] == '历史结果 A'
    if artifact_dir:
        page.screenshot(path=str(artifact_dir / f'node-history-{kind}.png'))
    page.keyboard.press('Escape')
    expect(history).to_be_focused()
    page.get_by_role('button', name='撤销', exact=True).click()
    saved_node(request, canvas_path, node_id, second_task, second_asset)
    page.get_by_role('button', name='重做', exact=True).click()
    saved_node(request, canvas_path, node_id, second_task, first_asset)
    page.reload()
    expect(node.locator('img' if kind == 'image' else 'video').first).to_have_attribute('src', re.compile(first_asset), timeout=25_000)
    assert saved_node(request, canvas_path, node_id, second_task, first_asset)['data']['assetId'] == first_asset
    assert len(generated_posts) == 2, generated_posts
    print(f'{kind}: same node, two real queued tasks, restored prior output and prompt, undo/redo and reload passed, no extra task submissions', flush=True)
    page.remove_listener('request', count_submission)


def verify_agent_history(playwright):
    cfg = json.load(sys.stdin)
    browser = playwright.chromium.launch(channel='chrome', headless=True)
    context = browser.new_context(viewport={'width': 1440, 'height': 1000})
    context.add_cookies([{'name': cfg['cookie'], 'value': cfg['token'],
                          'url': cfg['base'], 'httpOnly': True}])
    page = context.new_page()
    try:
        path = cfg['base'] + '/canvas/' + cfg['canvas'] + '?agentSession=' + cfg['session']
        page.goto(path, wait_until='domcontentloaded')
        panel = page.locator('#ogc-canvas-assistant')
        opener = page.get_by_role('button', name='Agent 创作', expanded=False)
        panel.or_(opener).first.wait_for(timeout=20_000)
        initial_notice = page.get_by_role('alertdialog', name='操作提示')
        if initial_notice.is_visible():
            initial_notice.get_by_role('button', name='知道了').click()
        if not panel.is_visible():
            opener.click()
        panel.locator(f'img[src*="{cfg["asset"]}"]').first.wait_for(timeout=20_000)
        expect(panel.get_by_text('画布保存未完成，已有素材保留。', exact=True)).to_have_count(0)
        page.screenshot(path='/tmp/node-history-agent.png')
        print('agent: original thumbnail present after the same node was regenerated, no unsaved warning', flush=True)
    except Exception:
        print(page.url, page.locator('body').inner_text()[-1200:], flush=True)
        raise
    finally:
        browser.close()


if __name__ == '__main__' and sys.argv[1:] == ['agent']:
    with sync_playwright() as playwright:
        verify_agent_history(playwright)
elif __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True)
        context = browser.new_context(viewport={'width': 1440, 'height': 1000})
        login = context.request.post(WEB + '/api/v1/auth/login', headers=HEADERS,
                                     data={'email': 'images-user@example.test',
                                           'password': 'Image fixture password 123!'})
        assert login.status == 200, (login.status, login.text())
        kinds = sys.argv[1:] or ['image', 'video']
        for media_kind in kinds:
            page = context.new_page()
            page.on('pageerror', lambda error: print(f'Browser exception: {error}', flush=True))
            try:
                verify_kind(page, media_kind, Path('/tmp'))
            except Exception:
                print(page.url, page.locator('body').inner_text()[-1200:], flush=True)
                page.screenshot(path='/tmp/opengencanvas-node-history-failed.png')
                raise
            page.close()
        browser.close()
