"""Exercise the catalog entries against the isolated image/video HTTP fixtures."""

import argparse
import io
import re
import struct
import uuid
import wave
import zipfile
from pathlib import Path

from PIL import Image
from playwright.sync_api import expect, sync_playwright


IMAGE_WEB = 'http://127.0.0.1:3046'
VIDEO_WEB = 'http://127.0.0.1:3036'
VIDEO_TEAM = 'team:f3a00000-0000-4000-8000-000000000001'
IMAGE_TOOLS = (
    ('image-generator', '图片生成', 1),
    ('product-set', '商品套图', 1),
    ('detail-page', 'A+/详情页', 4),
    ('hot-seller-replicate', '爆款复刻', 1),
    ('product-retouch', '产品精修', 1),
    ('product-recolor', '产品换色', 1),
)


def button(container, name):
    return container.get_by_role('button', name=name, exact=True)


def acknowledge_issue(page, message):
    issue = page.get_by_role('alertdialog', name='操作提示')
    expect(issue).to_contain_text(message)
    button(issue, '知道了').click()


def open_tool(page, base, name, scope=''):
    page.goto(base + '/ai-tools' + ('?scopeId=' + scope if scope else ''), wait_until='networkidle')
    catalog = page.get_by_role('region', name='AI 工具目录')
    catalog.get_by_role('link', name=name, exact=True).click()
    page.wait_for_load_state('networkidle')


def download(page, control):
    expect(control).to_be_enabled(timeout=35000)
    with page.expect_download() as pending:
        control.click()
    return Path(pending.value.path()).read_bytes()


def upload(control, number):
    sample = io.BytesIO()
    Image.new('RGB', (96, 64), (80 + number, 128, 150)).save(sample, 'PNG')
    control.set_input_files({
        'name': f'sample-{number}.png', 'mimeType': 'image/png', 'buffer': sample.getvalue(),
    })


def check_catalog_generator(page):
    open_tool(page, IMAGE_WEB, '图片生成')
    prompt = page.get_by_role('textbox', name='图片创作要求')
    sample = page.get_by_role('button', name='试一试：设计感产品海报')
    expect(sample).to_be_enabled()
    sample.click()
    expect(prompt).to_have_value(re.compile('普洱'))
    settings = page.get_by_role('button', name=re.compile('图片输出配置'))
    expect(settings).to_contain_text('16:9')
    upload(page.get_by_label('上传参考素材'), 4)
    original = '茶叶商品海报 ' + uuid.uuid4().hex[:8]
    prompt.fill(original)
    submit = page.get_by_role('button', name=re.compile('^生成(图片)?$')).last
    expect(submit).to_be_enabled(timeout=15000)
    with page.expect_response(lambda r: r.request.method == 'POST'
                              and r.url.endswith('/image-generator/tasks')) as accepted:
        submit.click()
    assert accepted.value.status == 201
    tasks = accepted.value.json()['tasks']
    assert tasks and all(t['parameters']['ratio'] == '16:9'
                         and len(t['inputAssetIds']) == 1 for t in tasks)
    detail = page.get_by_role('dialog', name='作品', exact=True)
    assert download(page, detail.get_by_role('button', name=re.compile('下载')).first).startswith(b'\x89PNG')
    detail.get_by_role('button', name=re.compile('复用')).first.click()
    expect(prompt).to_have_value(original)
    print(f'图片生成 · 模板、上传、{len(tasks)} 项任务、下载和复用通过', flush=True)


def check_image(page, slug, name, count):
    if slug == 'image-generator':
        return check_catalog_generator(page)
    open_tool(page, IMAGE_WEB, name)
    form = page.locator('form').filter(has=page.locator('textarea')).first
    prompt = form.locator('textarea')
    expect(prompt).to_be_editable()
    button(page, '新建创作').click()
    confirm = page.get_by_role('alertdialog')
    if confirm.count():
        button(confirm, '新建创作').click()

    if slug == 'product-set':
        expect(page.get_by_role('tab', name='生成历史')).to_have_attribute('aria-selected', 'true')
        expect(form.get_by_label('生成张数')).to_have_text('0 张')
        refs = form.get_by_role('region', name='商品图')
        for number in range(1, 5):
            with page.expect_response(lambda response:
                    response.request.method == 'POST'
                    and response.url.endswith('/image-generator/references')) as accepted:
                upload(refs.get_by_label('上传参考图片'), number)
            assert accepted.value.ok, f'商品图 {number} 上传失败 ({accepted.value.status})'
            if number == 1:
                acknowledge_issue(page, '请输入提示词')
            expect(button(refs, '移除参考图')).to_have_count(number)
        expect(button(refs, '添加商品图')).to_be_disabled()
        expected_main = refs.get_by_alt_text('补充图 3').get_attribute('src')
        refs.get_by_alt_text('补充图 3').hover()
        button(refs, '将补充图 3 设为主图').click()
        expect(refs.get_by_alt_text('商品主图')).to_have_attribute('src', expected_main)
        expect(form.locator('button[type=submit]')).to_be_disabled()
        button(form, '产品海报').click()
        expect(form.get_by_label('生成张数')).to_have_text('1 张')
        button(form, '画面设置').click()
        settings = page.get_by_role('dialog', name='画面设置')
        ratio = button(settings, '1:1')
        ratio.click()
        expect(ratio).to_have_attribute('aria-pressed', 'true')
        button(settings, '4K').click()
        expect(button(settings, '4K')).to_have_attribute('aria-pressed', 'true')
        page.keyboard.press('Escape')
        expected_refs = refs.locator('img').evaluate_all('(images) => images.map(img => img.getAttribute("src").split("/").pop())')
        expect(button(form, '画面设置')).to_contain_text('1:1 · 4K')
    else:
        upload(form.get_by_label('上传参考图片').first, 1)

    if slug == 'hot-seller-replicate':
        acknowledge_issue(page, '请添加模板所需参考图')
        reference = form.get_by_role('region', name='构图参考图')
        upload(reference.get_by_label('上传参考图片'), 2)
        expect(reference.get_by_alt_text('参考图')).to_be_visible()
        button(form, '更换效果预设').click()
        presets = page.get_by_role('dialog', name='选择效果预设')
        button(presets, '使用预设：几何字体海报').click()
        expect(presets).to_have_count(0)
        selected_reference = reference.get_by_alt_text('参考图').get_attribute('src')
    elif slug == 'product-recolor':
        form.get_by_label('目标颜色', exact=True).fill('#2288AA')
        form.get_by_label('换色部位').fill('瓶盖')
    elif slug == 'product-retouch':
        form.get_by_role('checkbox', name='提升整体清晰度').check()

    original = name + ' ' + uuid.uuid4().hex[:8]
    with page.expect_response(lambda response:
            response.request.method == 'PUT'
            and response.url.endswith('/image-generator/draft')
            and (response.request.post_data_json.get('data') or {}).get('prompt') == original) as saved:
        prompt.fill(original)
    assert saved.value.ok, f'{name} 补充要求草稿保存失败 ({saved.value.status})'
    submit = form.locator('button[type=submit]')
    expect(submit).to_be_enabled(timeout=15000)
    with page.expect_response(lambda r: r.request.method == 'POST'
                              and r.url.endswith('/image-generator/tasks')) as response:
        submit.click()
    assert response.value.request.post_data_json['prompt'] == original
    assert response.value.status == 201 and len(response.value.json()['tasks']) == count
    if slug == 'product-set':
        task = response.value.json()['tasks'][0]
        assert task['inputAssetIds'] == expected_refs
        assert task['parameters']['ratio'] == '1:1' and task['parameters']['resolution'] == '4K'
        assert (task['productSet']['platform'], task['productSet']['language']) == ('taobao', 'zh')
    with zipfile.ZipFile(io.BytesIO(download(page, button(page, '下载整组')))) as archive:
        assert len(archive.namelist()) == count
        assert all(archive.read(path).startswith(b'\x89PNG') for path in archive.namelist())
    scope = response.value.json()['tasks'][0]['scopeId']
    creation_id = response.value.json()['creationId']
    history = IMAGE_WEB + '/api/v1/tools/image-generator/creations'
    creation = page.request.get(f'{history}/{creation_id}', params={'scopeId': scope})
    assert creation.ok, f'{name} 作品读取失败 ({creation.status})'
    args = {'scopeId': scope, 'search': creation.json()['title']}
    current = page.request.get(history, params={**args, 'productTool': slug})
    assert current.ok and any(item['id'] == creation_id for item in current.json()['creations']), (
        f'{name} 的作品未出现在所属工具的历史记录中'
    )
    other = 'product-set' if slug != 'product-set' else 'detail-page'
    unrelated = page.request.get(history, params={**args, 'productTool': other})
    assert unrelated.ok and all(item['id'] != creation_id for item in unrelated.json()['creations'])
    if slug == 'detail-page':
        image = Image.open(io.BytesIO(download(page, button(page, '下载长图'))))
        assert image.size == (640, 360 * count)

    prompt.fill('临时修改')
    button(page, '查看第1张详情').click()
    details = page.get_by_role('dialog', name='作品', exact=True)
    assert download(page, button(details, '下载作品')).startswith(b'\x89PNG')
    button(details, '复用设置').click()
    expect(details).to_have_count(0)
    expect(prompt).to_have_value(original)
    if slug == 'product-set':
        expect(refs.get_by_alt_text('商品主图')).to_have_attribute('src', expected_main)
        assert refs.locator('img').evaluate_all('(images) => images.map(img => img.getAttribute("src").split("/").pop())') == expected_refs
        expect(button(form, '画面设置')).to_contain_text('1:1 · 4K')
    if slug == 'hot-seller-replicate':
        expect(button(form, '移除参考图')).to_have_count(2)
        expect(reference.get_by_alt_text('参考图')).to_have_attribute('src', selected_reference)
    if slug == 'product-recolor':
        expect(form.get_by_label('换色部位')).to_have_value('瓶盖')
    expect(form.get_by_text('已保存', exact=True)).to_be_visible()
    print(f'{name} · {count} 张，归档、下载、复用通过', flush=True)


def check_image_remake(page):
    open_tool(page, IMAGE_WEB, '图片复刻')
    form = page.locator('form').filter(has=page.locator('textarea')).first
    reference = form.get_by_role('region', name='参考图', exact=True)
    subjects = form.get_by_role('region', name='主体图片', exact=True)
    submit = form.locator('button[type=submit]')
    preset = button(page, '使用预设：舞台拼贴')
    new = button(page, '新建复刻')
    expect(form.locator('textarea')).to_be_enabled()
    if new.count():
        new.click()
        button(page.get_by_role('alertdialog'), '新建复刻').click()
    expect(preset).to_be_enabled()
    expect(subjects.get_by_alt_text('参考图')).to_have_count(0)
    expect(submit).to_be_disabled()
    # Subject-only drafts must not promote a subject to the reference slot when restored.
    upload(subjects.get_by_label('上传参考图片'), 8)
    expect(subjects.get_by_alt_text('参考图')).to_have_count(1)
    expect(form.get_by_text('已保存', exact=True)).to_be_visible()
    page.reload(wait_until='networkidle')
    expect(subjects.get_by_alt_text('参考图')).to_have_count(1)
    expect(reference.get_by_alt_text('参考图')).to_have_count(0)
    upload(reference.get_by_label('上传参考图片'), 12)
    expect(reference.get_by_alt_text('参考图')).to_have_count(1)
    expect(form.get_by_text('已保存', exact=True)).to_be_visible()
    preset.click()
    expect(preset).to_have_attribute('aria-pressed', 'true')
    other = button(page, '使用预设：复古撞色')
    other.click()
    expect(other).to_have_attribute('aria-pressed', 'true')
    expect(preset).to_have_attribute('aria-pressed', 'false')
    reference_url = reference.get_by_alt_text('参考图').get_attribute('src')
    subject_url = subjects.get_by_alt_text('参考图').get_attribute('src')
    expect(form.get_by_text('已保存', exact=True)).to_be_visible()
    page.reload(wait_until='networkidle')
    expect(other).to_have_attribute('aria-pressed', 'true')
    expect(reference.get_by_alt_text('参考图')).to_have_attribute('src', reference_url)
    expect(subjects.get_by_alt_text('参考图')).to_have_attribute('src', subject_url)
    settings = form.get_by_role('button', name=re.compile('图片输出配置'))
    settings.click()
    options = page.get_by_role('dialog', name='图片输出配置')
    button(options, '16:9').click()
    button(options, '4K').click()
    page.keyboard.press('Escape')
    expect(settings).to_contain_text('16:9 · 4K')
    expect(form.get_by_text('已保存', exact=True)).to_be_visible()
    page.reload(wait_until='networkidle')
    expect(settings).to_contain_text('16:9 · 4K')
    expect(submit).to_be_enabled(timeout=15000)
    with page.expect_response(lambda r: r.request.method == 'POST' and r.url.endswith('/image-generator/tasks')) as receipt:
        submit.click()
    assert receipt.value.status == 201
    task = receipt.value.json()['tasks'][0]
    assert task['inputAssetIds'] == [reference_url.rsplit('/', 1)[1], subject_url.rsplit('/', 1)[1]]
    assert (task['parameters']['ratio'], task['parameters']['resolution']) == ('16:9', '4K')
    assert task['imageTemplate']['id'] == 'image-remake' and task['imageTemplate']['remakeReference']['preset'] == 'retro-collage-motion-film'
    bad = receipt.value.request.post_data_json
    bad['requestId'], bad['creation']['id'] = str(uuid.uuid4()), str(uuid.uuid4())
    bad['creation']['remakeReference']['assetId'] = task['inputAssetIds'][1]
    rejected = page.request.post(IMAGE_WEB + '/api/v1/tools/image-generator/tasks', data=bad,
                                 headers={'Origin':IMAGE_WEB, 'X-OpenGenCanvas-Request':'1'})
    assert rejected.status == 400
    button(page, '查看第1张详情').click()
    detail = page.get_by_role('dialog', name='作品', exact=True)
    assert download(page, button(detail, '下载作品')).startswith(b'\x89PNG')
    button(detail, '复用设置').click()
    expect(detail).to_have_count(0)
    expect(reference.get_by_alt_text('参考图')).to_have_attribute('src', reference_url)
    expect(subjects.get_by_alt_text('参考图')).to_have_attribute('src', subject_url)
    page.set_viewport_size({'width':390,'height':844})
    button(form,'选择效果预设').click()
    expect(other).to_be_in_viewport()
    preset.click()
    expect(button(form,'选择效果预设')).to_be_visible()
    expect(form.get_by_text('已保存', exact=True)).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth === window.innerWidth')
    page.set_viewport_size({'width':1440,'height':940})
    print('图片复刻 · 主体草稿、预设替换、刷新、双图角色校验、下载、复用及手机选图通过', flush=True)


def check_sibling_tools(page):
    for slug, name in [('image-translate','图片翻译'), ('image-resize','图片多尺寸'), ('image-makeover','妆造焕新')]:
        open_tool(page, IMAGE_WEB, name)
        form = page.locator('form').first
        source = form.get_by_role('region', name='人物图' if slug == 'image-makeover' else '原图', exact=True)
        control = source.get_by_label('上传参考图片')
        if slug=='image-makeover':
            expect(form.locator('textarea')).to_be_enabled()
        else:
            expect(form.get_by_role('checkbox').first).to_be_enabled()
        new = button(page, '新建'+name)
        if new.count():
            new.click()
            button(page.get_by_role('alertdialog'), '新建'+name).click()
        expect(form.locator('button[type=submit]')).to_be_disabled()
        upload(control, 19)
        expect(source.get_by_alt_text('参考图')).to_have_count(1)
        if slug == 'image-translate':
            form.get_by_role('checkbox',name='英文',exact=True).check()
            button(form,'更多语言').click()
            form.get_by_role('checkbox',name='阿拉伯语',exact=True).check()
        elif slug == 'image-resize':
            form.get_by_role('checkbox',name='1200 × 1200',exact=True).check()
            button(form,'自定义尺寸').click()
            form.get_by_role('spinbutton',name='宽度').fill('840')
            form.get_by_role('spinbutton',name='高度').fill('480')
            button(form,'添加尺寸').click()
        else:
            button(page,'使用预设：时装造型').click()
            expect(button(page,'使用预设：时装造型')).to_have_attribute('aria-pressed','true')
        expect(form.get_by_text('已保存',exact=True)).to_be_visible()
        page.reload(wait_until='networkidle')
        submit = form.locator('button[type=submit]')
        expect(submit).to_be_enabled(timeout=20000)
        if slug == 'image-resize':
            expect(form.get_by_role('checkbox',name='840 × 480')).to_be_checked()
        with page.expect_response(lambda r:r.request.method=='POST' and r.url.endswith('/image-generator/tasks')) as accepted:
            submit.click()
        assert accepted.value.status==201, (slug,accepted.value.status)
        tasks=accepted.value.json()['tasks']
        assert all(t['imageTemplate']['id']==slug for t in tasks)
        if slug == 'image-makeover':
            assert len(tasks)==1 and len(tasks[0]['inputAssetIds'])==2
            assert tasks[0]['inputAssetIds'][0]==tasks[0]['imageTemplate']['remakeReference']['assetId']
        else:
            assert len(tasks)==2 and [t['imageTemplate']['targetIndex'] for t in tasks]==[1,2]
            if slug=='image-translate':
                assert '目标语言：英文' in tasks[0]['prompt'] and '目标语言：阿拉伯语' in tasks[1]['prompt']
            else:
                assert tasks[0]['parameters']['ratio'] != tasks[1]['parameters']['ratio']
            bad=accepted.value.request.post_data_json
            bad['requestId'],bad['creation']['id']=str(uuid.uuid4()),str(uuid.uuid4())
            bad['creation']['targets'][1]=bad['creation']['targets'][0]
            rejected=page.request.post(IMAGE_WEB+'/api/v1/tools/image-generator/tasks',data=bad,
                headers={'Origin':IMAGE_WEB,'X-OpenGenCanvas-Request':'1'})
            assert rejected.status==400,(slug,rejected.status,rejected.text()[:100])
        packed=download(page,button(page,'下载整组'))
        with zipfile.ZipFile(io.BytesIO(packed)) as archive:
            pixels=[Image.open(io.BytesIO(archive.read(f))).size for f in archive.namelist() if f.endswith(('.png','.jpg','.webp','.jpeg'))]
        assert len(pixels)==len(tasks),pixels
        if slug == 'image-resize':
            assert set(pixels)=={(1200,1200),(840,480)},pixels
        button(page,'查看第1张详情').click()
        detail=page.get_by_role('dialog',name='作品',exact=True)
        button(detail,'复用设置').click()
        expect(source.get_by_alt_text('参考图')).to_have_count(1)
        if slug == 'image-translate':
            expect(form.get_by_role('checkbox',name='阿拉伯语')).to_be_checked()
        elif slug == 'image-resize':
            expect(form.get_by_role('checkbox',name='840 × 480')).to_be_checked()
        else:
            expect(button(page,'使用预设：时装造型')).to_have_attribute('aria-pressed','true')
        button(page,'打开创作记录').click()
        history=page.get_by_role('dialog',name=name+'记录')
        record=history.get_by_role('button',name='打开创作：'+name,exact=True).first
        expect(record).to_be_visible()
        record.click()
        confirm=page.get_by_role('alertdialog')
        if confirm.count():
            button(confirm,'打开创作').click()
        expect(history).to_have_count(0)
        expect(button(page,'下载整组')).to_be_enabled()
        if slug=='image-resize':
            page.set_viewport_size({'width':390,'height':844})
            button(page,'返回编辑').click()
            expect(form.get_by_role('checkbox',name='840 × 480')).to_be_checked()
            assert page.evaluate('document.documentElement.scrollWidth === window.innerWidth')
            page.set_viewport_size({'width':1440,'height':940})
        print(name+' · 素材、草稿、任务、归档下载、复用及历史通过',flush=True)


def check_video(page):
    open_tool(page, VIDEO_WEB, '视频生成', VIDEO_TEAM)
    # The isolated transport implements this seeded model and its first-frame input.
    button(page, '查看作品：paper boat').first.click()
    details = page.get_by_role('dialog', name='作品', exact=True)
    button(details, '复用设置').click()
    form = page.locator('form').first
    prompt = form.locator('textarea')
    expect(prompt).to_have_value('paper boat')
    original = 'boat ' + uuid.uuid4().hex[:8]
    prompt.fill(original)
    submit = form.locator('button[type=submit]')
    expect(submit).to_be_enabled(timeout=15000)
    submit.click()
    assert b'ftyp' in download(page, button(details, '下载作品'))[:24]
    button(details, '关闭作品详情').click()
    prompt.fill('临时修改')
    button(page, '查看作品：' + original).click()
    button(details, '复用设置').click()
    expect(prompt).to_have_value(original)
    print('视频生成 · MP4 归档、下载、复用通过', flush=True)

def check_video_audio(page):
    open_tool(page, VIDEO_WEB, '视频生成')
    picker = page.get_by_label('选择模型', exact=True)
    picker.click()
    picker.fill('Audio reference video')
    page.get_by_role('option', name=re.compile('Audio reference video')).click()

    audio = io.BytesIO()
    with wave.open(audio, 'wb') as fixture:
        fixture.setparams((1, 2, 24000, 24000, 'NONE', 'not compressed'))
        fixture.writeframes(b''.join(struct.pack('<H', i % 3000) for i in range(44, 48044, 2)))
    expect(button(page, '添加参考音频')).to_be_enabled()
    page.locator('form input[type=file][accept*=audio]').set_input_files({
        'name': 'speech.wav', 'mimeType': 'audio/wav', 'buffer': audio.getvalue(),
    })
    expect(button(page, '更换参考音频')).to_be_enabled(timeout=20000)
    form = page.locator('form').first
    form.locator('textarea').fill('browser audio reference')
    submit = form.locator('button[type=submit]')
    expect(submit).to_be_enabled(timeout=20000)
    with page.expect_response(lambda r: r.request.method == 'POST'
                              and r.url.endswith('/video-generator/tasks')) as accepted:
        submit.click()
    assert accepted.value.status == 201
    assert len(accepted.value.json()['inputAudioAssetIds']) == 1
    details = page.get_by_role('dialog', name='作品', exact=True)
    expect(button(details, '下载作品')).to_be_enabled(timeout=30000)
    button(details, '复用设置').click()
    expect(button(page, '更换参考音频')).to_be_enabled(timeout=20000)
    print('视频生成 · 参考音频上传、接单、归档和复用通过', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('fixture', choices=['image', 'image-siblings', 'image-remake', 'product-set', 'video', 'video-audio'])
    mode = parser.parse_args().fixture
    video = mode in ('video', 'video-audio')
    base = VIDEO_WEB if video else IMAGE_WEB
    account, password = (('video-tool-user', 'Video tool fixture 123!') if video
                         else ('image-tool-owner', 'Image tool fixture 123!'))
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True)
        context = browser.new_context(viewport={'width': 1440, 'height': 940}, accept_downloads=True)
        response = context.request.post(base + '/api/v1/auth/login', headers={
            'Origin': base, 'X-OpenGenCanvas-Request': '1',
        }, data={'email': account + '@example.test', 'password': password})
        assert response.ok, f'隔离服务登录失败 ({response.status})'
        page = context.new_page()
        if mode == 'video':
            check_video(page)
        elif mode == 'video-audio':
            check_video_audio(page)
        else:
            if mode in ('image','image-siblings'):
                check_sibling_tools(page)
            if mode in ('image','image-remake'):
                check_image_remake(page)
            for tool in IMAGE_TOOLS:
                if mode == 'image' or tool[0] == mode:
                    check_image(page, *tool)
        browser.close()
