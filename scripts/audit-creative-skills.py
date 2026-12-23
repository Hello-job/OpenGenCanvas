#!/usr/bin/env python3
"""Audit imported skills without executing their code or altering original packages."""
import argparse
import ast
import csv
import json
from pathlib import Path
import re
import sys
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'apps/server/internal/agent/skills'
INSTALLED = set('numpy PIL scipy cv2 yaml pptx playwright imageio_ffmpeg skia librosa soundfile pyloudnorm pedalboard matplotlib faster_whisper numba soxr'.split())
SPECIAL = {
    'voice-design': ('缺供应商接口', '自定义音色设计/保存尚未接入；已有音色试听可用。'),
    'voice-clone': ('需网页原生入口', '原生音色库完成授权、样本上传和克隆后，Agent 可查询并复用。'),
    'director-stage': ('需绑定网页导演台', '通过目标导演台节点的专用对话执行；普通 Skill 会话不能修改场景。'),
    'depth-guided-animation-generator': ('缺深度模型及输入链路', '无预装深度权重；还需已选视频模型实际支持深度视频+风格图联合输入。'),
}
OPTIONAL = {
    'torch': '深度模型未预装', 'transformers': '深度模型未预装',
    'rembg': '抠图模型未预装，需透明素材或已选去背模型',
    'edge_tts': '网络 TTS 改走已选音频模型',
    'kokoro_onnx': '本地配音改走已选音频模型',
    'espeakng_loader': '本地配音改走已选音频模型',
    'bpy': '通过 Blender 后台执行', 'mathutils': '通过 Blender 后台执行',
}


def inspect(entry):
    directory = BASE / entry['directory']
    files = sorted(p for p in directory.rglob('*') if p.is_file())
    main = (directory / 'SKILL.md').read_text()
    local = {p.stem for p in files} | {p.name for p in directory.rglob('*') if p.is_dir()}
    imports, syntax, tools = set(), [], set()
    for path in files:
        if path.suffix not in {'.py', '.md', '.sh', '.mjs', '.js', '.cjs'}:
            continue
        if path.stat().st_size > 150000 or 'vendor' in path.parts or 'upstream' in path.parts:
            continue
        text = path.read_text(errors='replace')
        tools.update(re.findall(r'\bhub_[a-zA-Z0-9_]+\b', text))
        if path.suffix != '.py':
            continue
        try:
            tree = ast.parse(text)
        except SyntaxError:
            syntax.append(str(path.relative_to(directory)))
            continue
        for node in ast.walk(tree):
            names = ([x.name.split('.')[0] for x in node.names] if isinstance(node, ast.Import)
                     else [node.module.split('.')[0]] if isinstance(node, ast.ImportFrom) and node.module and not node.level else [])
            imports.update(n for n in names if n not in sys.stdlib_module_names and n not in local)
    missing = []
    for target in re.findall(r'\]\(([^)]+)\)', main):
        target = unquote(target.split('#')[0])
        # Templates intentionally contain URLs to fill after generation.
        if not target or re.match(r'[a-z]+:', target) or target.startswith(('/', '<')) or '{' in target or '地址' in target:
            continue
        if not (directory / target).exists():
            missing.append(target)
    status, caveat = SPECIAL.get(entry['directory'], ('网页共用链路已适配，完整创作待验收',
        '依具体流程选择媒体/视觉模型与素材；未逐项执行付费生成或验收完整成片。'))
    dependency_notes = sorted({OPTIONAL[n] for n in imports if n in OPTIONAL})
    unknown = sorted(imports - INSTALLED - OPTIONAL.keys())
    return {
        'skill_id': entry['id'], '名称': entry['name'], '源目录': entry['directory'],
        '状态': status, '限制与验收范围': caveat, '文件数': len(files),
        '主入口需分页': len(main.encode()) > 16384,
        '正文相对链接缺失': '; '.join(sorted(set(missing))),
        '原平台工具': '; '.join(sorted(tools)),
        '脚本外部Python依赖': '; '.join(sorted(imports)),
        '已识别依赖处理': '; '.join(dependency_notes),
        '未识别依赖': '; '.join(unknown), 'Python语法待处理': '; '.join(syntax),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    rows = [inspect(e) for e in json.loads((BASE / 'catalog.json').read_text()) if not e.get('disabled')]
    args.output.mkdir(parents=True, exist_ok=True)
    with (args.output / '166个Skill网页适配检查.csv').open('w', encoding='utf-8-sig', newline='') as file:
        writer = csv.DictWriter(file, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    issues = [{k: row[k] for k in ['skill_id', '正文相对链接缺失', '未识别依赖', 'Python语法待处理']}
              for row in rows if any(row[k] for k in ['正文相对链接缺失', '未识别依赖', 'Python语法待处理'])]
    print(json.dumps({'skills': len(rows), 'files': sum(r['文件数'] for r in rows), 'issues': issues}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
