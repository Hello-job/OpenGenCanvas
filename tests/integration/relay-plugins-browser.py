"""Run with TestRelayPluginsIntegration in UI mode and the two local Start servers."""

import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

WEB = 'http://127.0.0.1:3043'
ADMIN = 'http://127.0.0.1:3044'
KEY = 'directory-fixture-secret'


def expect_logo(container, plugin):
    logo = container.locator('img[src$="/provider-icons/' + plugin + '.png"]')
    expect(logo).to_be_visible()
    logo.evaluate('img => img.decode()')
    assert logo.evaluate('img => img.naturalWidth > 0 && img.clientWidth >= 24')


def verify(page):
    page.set_viewport_size({'width': 1390, 'height': 917})
    page.goto(WEB + '/login', wait_until='domcontentloaded')
    page.locator('input[name=email]').fill('relay-admin@example.test')
    page.locator('input[name=password]').fill('Relay browser fixture 23!')
    page.locator('form button[type=submit]').click()
    page.wait_for_url(lambda url: '/login' not in url)
    page.goto(ADMIN + '/admin/providers', wait_until='domcontentloaded')
    plugins = page.get_by_role('button', name='中转站插件')
    modal = page.get_by_role('dialog')
    key = modal.locator('input[type=password]')
    submit = modal.get_by_role('button', name='验证并上架')
    view = modal.get_by_role('button', name='查看渠道')
    plugins.click()
    expect(modal.locator('input[value="apimart"]')).to_be_checked()
    expect(modal.get_by_text('推荐', exact=True)).to_be_visible()
    expect(key).to_be_visible()
    presets = modal.get_by_text('查看 57 个预设模型')
    presets.click()
    for label in ['图片 · 18', '视频 · 22', '音频 · 3', '推理 · 14']:
        expect(modal.get_by_text(label, exact=True)).to_be_visible()
    presets.click()
    key.fill('must-not-follow-to-another-provider')
    modal.get_by_text('OpenRouter', exact=True).click()
    expect(key).to_have_value('')
    key.fill('should-clear-on-selection')
    modal.get_by_text('APIMart', exact=True).click()
    expect(key).to_have_value('')
    expect(modal.get_by_text('https://api.apimart.ai/v1', exact=True)).to_be_visible()
    for plugin in ['apimart', 'dmxapi', 'openrouter', 'siliconflow']:
        expect_logo(modal.locator('label').filter(has=page.locator('input[value="' + plugin + '"]')), plugin)
    if screenshots := os.getenv('RELAY_SCREENSHOTS'):
        page.screenshot(path=Path(screenshots) / 'relay-plugins.png', animations='disabled')
    page.set_viewport_size({'width': 390, 'height': 790})
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert modal.evaluate('el => el.scrollWidth <= el.clientWidth')
    for plugin in ['apimart', 'dmxapi', 'openrouter', 'siliconflow']:
        expect_logo(modal, plugin)
    if screenshots:
        page.screenshot(path=Path(screenshots) / 'mobile.png', animations='disabled')
    page.set_viewport_size({'width': 1390, 'height': 917})

    modal.get_by_text('OpenRouter', exact=True).click()
    key.fill('bad-key')
    submit.click()
    expect(page.get_by_text('中转站拒绝了密钥', exact=False)).to_be_visible()
    page.get_by_role('button', name='知道了').click()
    key.fill(KEY)
    with page.expect_response('**/admin/relay-plugins/openrouter/install') as saved:
        submit.click()
    data = saved.value.json()
    assert data['published'] and data['installed'] == ['openai/gpt-4.1-mini'] and data['skipped']
    expect(modal.get_by_text('目录中未找到', exact=False)).to_be_visible()
    expect_logo(modal, 'openrouter')
    view.click()
    expect(modal).to_have_count(0)
    page.reload(wait_until='domcontentloaded')
    expect(page.locator('table').first).to_contain_text('openai/gpt-4.1-mini', timeout=20000)
    overview = page.get_by_role('region', name='渠道概览')
    expect_logo(overview, 'openrouter')
    plugins.click()
    modal.get_by_text('OpenRouter', exact=True).click()
    expect(modal.get_by_text('已接入，请在已有渠道中管理模型和密钥。')).to_be_visible()
    modal.get_by_text('APIMart', exact=True).click()
    key.fill(KEY)
    submit.click()
    expect(modal.get_by_text('APIMart 已接入 57 个模型')).to_be_visible(timeout=20000)
    expect(modal.get_by_text('另有 2 个上游型号', exact=False)).to_be_visible()
    if screenshots:
        page.screenshot(path=Path(screenshots) / 'result.png', animations='disabled')
    modal.get_by_text('音频 · 3', exact=True).click()
    expect(modal.get_by_role('listitem').filter(has_text='Suno V6')).to_be_visible()
    expect(modal.get_by_role('listitem').filter(has_text='Suno 音效')).to_be_visible()
    view.click()
    expect(modal).to_have_count(0)

    plugins.click()
    expect(modal.get_by_text('已接入，请在已有渠道中管理模型和密钥。')).to_be_visible()
    modal.get_by_text('DMXAPI', exact=True).click()
    modal.get_by_text('同时上架到工作台', exact=True).click()
    key.fill(KEY)
    modal.get_by_role('button', name='验证并接入').click()
    expect(modal.get_by_text('DMXAPI 已接入 1 个模型')).to_be_visible()
    expect(modal.get_by_role('link', name='模型上架与定价')).to_be_visible()
    view.click()
    expect(modal).to_have_count(0)
    overview.get_by_role('button', name='全部渠道').click()
    for plugin in ['apimart', 'dmxapi', 'openrouter']:
        expect_logo(modal, plugin)
    page.keyboard.press('Escape')
    expect(modal).to_have_count(0)
    for path, count in [('agent/models', 15), ('models', 43)]:
        response = page.context.request.get(WEB + '/api/v1/' + path)
        assert response.ok and len(response.json()['models']) == count
    assert page.evaluate('key => !JSON.stringify([localStorage,sessionStorage]).includes(key)', KEY)


if __name__ == '__main__':
    marker = Path(os.environ['RELAY_UI_DONE'])
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True)
        page = browser.new_page()
        try:
            verify(page)
            marker.touch()
            print('Relay browser checks passed')
        finally:
            page.close(run_before_unload=False)
            browser.close()
