#!/usr/bin/env python3
"""List repository prose and conservatively triage its individual statements."""

import argparse
import csv
import hashlib
import os
from pathlib import Path
import re

from run import ROOT, RUNTIME, NOTICE, command, text_path

RESTATES = "restates-code-or-types"
ENFORCE = "mechanically-enforceable"
JUDGMENT = "irreducible-judgment-candidate"

# Exact, manually traced rules. A file mention alone is never counted as coverage.
EVIDENCE = [
    (r"AutoMigrate|不使用 Auto\s*Migrate", ENFORCE, ".golangci.yml + scripts/go-quality.mjs"),
    (r"Go 的 .*默认忽略.*__test__|Go 的 .*会跳过下划线目录", RESTATES, "Makefile; .github/workflows/go-quality.yml; scripts/go-quality.mjs"),
    (r"前端和 Node 测试集中|HTTP 黑盒/集成测试集中|不再新增.*features", ENFORCE, "scripts/repository-policy.mjs (placement only)"),
    (r"不要并行添加 ESLint、Prettier 或 Biome", ENFORCE, "scripts/repository-policy.mjs (configuration placement)"),
    (r"API 与生成 TypeScript 类型同步|openapi-typescript openapi\.yaml", ENFORCE, "packages/contracts/package.json; .github/workflows/repository-policy.yml"),
    (r"格式采用 2 空格|Oxfmt 自动排序 Tailwind|不启用 .jsx-a11y/prefer-tag-over-role|不强制其 .react/set-state-in-effect|要推荐.*oxc\.oxc-vscode|使用仓库推荐的 .oxc\.oxc-vscode", RESTATES, ".oxfmtrc.json; .oxlintrc.json; .vscode/"),
    (r"120列、函数100行/60语句|既有 Go 可读性问题记录|pnpm go:lint:baseline:prune", RESTATES, ".golangci.yml; scripts/go-quality.mjs; tests/scripts/go-quality.test.mjs"),
    (r"pnpm check.（格式、lint、类型、测试、生产构建）|pnpm format. / .format:check. / .lint. / .check.", RESTATES, "package.json; Makefile"),
    (r"^\s*[|] .{0,100}\.go. [|] |^\s*[|] .{0,180}\.tsx?. [|] ", JUDGMENT, "source-path map; verify semantic description before removal"),
    (r"同一页面串行提交增量|响应未知时复用同一 requestId|409/423 暂停写入", ENFORCE, "apps/web/src/pages/canvas/__tests__/save-controller.test.ts (client behavior)"),
    (r"服务端权威存储为 canvas_nodes|节点仅存素材 ID", JUDGMENT, "apps/server/internal/canvas/; storage design choice across future changes"),
    (r"字节|毫秒|行宽|不得超过|最大值|最小值|枚举|@returns|must be (?:positive|negative|unique|between)|return(?:s)? (?:404|400|409|423)", ENFORCE, "testable behavior candidate; no coverage asserted"),
]

# Split CJK sentences and clear English prose boundaries. Keep markdown table rows,
# configuration fields and fenced examples together so their source remains traceable.
SENTENCES = re.compile(r"(?<=[。！？；])\s*|(?<=[.!?;])\s+(?=[A-Z\x80-\uffff])")
INSTRUCT_FILE = re.compile(r"(?:^|/)(?:AGENTS(?:\.override)?\.md|CLAUDE\.md|GEMINI\.md|SKILL\.md|\.cursorrules|.*\.mdc)$", re.I)


def inventory_scope(path):
    name = Path(path).name
    if NOTICE.match(name) or "/licenses/" in path:
        return "license-or-attribution"
    if path.startswith(RUNTIME + "skills/") or path.startswith(RUNTIME + "studio-skills/"):
        return "product-prompt" if name in {
            "SKILL.md", "common.md", "compatibility.md", "web-adaptations.json",
        } or "/prompts/" in path else "product-skill-resource"
    if path.startswith(("docs/verification/", "docs/research/", "output/", "work/")):
        return "evidence-or-research"
    if INSTRUCT_FILE.search(path) or path.startswith((".cursor/", ".agents/", ".claude/", ".codex/")):
        return "contributor-instructions"
    return "repository-documentation"


def discover():
    raw = command("git", "ls-files", "-z", "-c", "-o", "--exclude-standard")
    for path in sorted(set(os.fsdecode(x) for x in raw.split(b"\0") if x)):
        if path.startswith(("docs/verification/instruction-ablation", "tests/integration/instruction-ablation/")):
            continue
        file = ROOT / path
        if not file.is_file() and not file.is_symlink():
            continue
        p = Path(path)
        packaged = path.startswith((RUNTIME + "skills/", RUNTIME + "studio-skills/"))
        if (
            text_path(path)
            or NOTICE.match(p.name)
            or p.suffix.lower() in {".txt", ".mdx", ".markdown"}
            or (packaged and (p.name == "meta.yaml" or "/agents/" in path and p.suffix in {".yaml", ".yml"}))
        ):
            yield path, file


def claims(content):
    lines = content.splitlines()
    paragraph = []
    fence = None
    for number, raw in enumerate(lines, 1):
        line = raw.strip()
        if fence:
            if line.startswith(fence):
                yield paragraph[0][0], number, "example", "\n".join(x[1] for x in paragraph)
                paragraph, fence = [], None
            else:
                paragraph.append((number, raw))
            continue
        if paragraph and (
            not line or line.startswith(("#", ">", "|", "```", "~~~"))
            or re.match(r"(?:[-*+] |\d+[.)] )", line)
        ):
            yield from split(paragraph)
            paragraph = []
        if line.startswith(("```", "~~~")):
            paragraph, fence = [(number, line)], line[:3]
        elif line.startswith("|") and not re.fullmatch(r"[| :\-]+", line):
            yield number, number, "table", line
        elif line and not line.startswith("|") and line not in {"---", "***"}:
            paragraph.append((number, line))
    if paragraph:
        yield from split(paragraph)


def split(paragraph):
    text = " ".join(value for _, value in paragraph).strip()
    for phrase in SENTENCES.split(text):
        if phrase.strip():
            yield paragraph[0][0], paragraph[-1][0], "prose", phrase.strip()


def classify(scope, kind, claim):
    if scope == "license-or-attribution":
        return JUDGMENT, "license or provenance; do not infer redundancy from an ablation"
    if scope == "evidence-or-research":
        return JUDGMENT, "observations, history or human-facing evidence; not a runtime instruction"
    if kind == "example":
        return JUDGMENT, "worked example or embedded artifact; compare to executable reference before pruning"
    for pattern, classification, evidence in EVIDENCE:
        if re.search(pattern, claim, re.I):
            return classification, evidence
    if scope.startswith("product-"):
        return JUDGMENT, "product behavior or reference; requires runtime evaluation"
    return JUDGMENT, "manual review required; no mechanically equivalent behavior established"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    with (args.output / "inventory.tsv").open("w", newline="") as index, (args.output / "claims.tsv").open("w", newline="") as details:
        manifest = csv.writer(index, delimiter="\t")
        claim_table = csv.writer(details, delimiter="\t")
        manifest.writerow(["path", "bytes", "sha256", "scope", RESTATES, ENFORCE, JUDGMENT])
        claim_table.writerow(["path", "start_line", "end_line", "classification", "basis", "claim"])
        for path, file in discover():
            if file.is_symlink():
                target = os.fsencode(os.readlink(file))
                manifest.writerow([
                    path, len(target), hashlib.sha256(target).hexdigest(), "documentation-alias",
                    0, 0, 0,
                ])
                continue
            data = file.read_bytes()
            scope = inventory_scope(path)
            totals = dict.fromkeys([RESTATES, ENFORCE, JUDGMENT], 0)
            for start, end, kind, claim in claims(data.decode("utf-8-sig", errors="replace")):
                classification, basis = classify(scope, kind, claim)
                totals[classification] += 1
                claim_table.writerow([path, start, end, classification, basis, claim])
            manifest.writerow([path, len(data), hashlib.sha256(data).hexdigest(), scope, *totals.values()])


if __name__ == "__main__":
    main()
