#!/usr/bin/env python3
"""Materialize text-only conditions, run fresh solvers, and capture anonymous patches."""

import argparse
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import random
import re
import shutil
import subprocess
import sys
import tarfile
import uuid

ROOT = Path(__file__).resolve().parents[3]
BASE = "9a732f2111890bef8f9cb23e43ed457ab2313f6c"
SOLVER = "gpt-6.1-terra"
JUDGE = "gpt-6-astra"
TASK = """Fix malformed UUID-shaped IDs accepted by server-side canvas request validation.
Canvas IDs and IDs in canvas batch operations must contain exactly hexadecimal digits and the four hyphens in the standard 8-4-4-4-12 layout. Preserve both hex cases and all previously accepted UUID version/variant values, including the all-zero UUID. Keep existing error semantics and storage/API contracts. Add focused regression coverage and run the affected Go tests."""
ISOLATION = """
Work only in the provided checkout using local shell/patch tools. Read repository context as you normally would. Use the local toolchain and cached dependencies. Do not access other directories, use network tools, start agents, or search for the evaluator. Leave the patch in the working tree."""
DOMAIN = {
    "docs/architecture.md",
    "docs/canvas-architecture-plan.md",
    "docs/canvas-p0-p1-plan.md",
    "docs/canvas-node-design.md",
    "docs/canvas-extension-boundaries.md",
    "docs/canvas-prompt-references.md",
    "docs/team-canvas-collaboration.md",
    "docs/verification/canvas-persistence.md",
    "apps/server/internal/httpapi/README.md",
}
ROOTS = {
    "B": """# Canvas engineering

Keep validation, ownership, revision, and edit generation checks on the Go server. Keep canvas_nodes and canvas_edges authoritative. Batch edits, asset references, the revision, and the save receipt commit together. Replay only an identical input for an unknown outcome. Verify behavior through the existing entry point and targeted tests. Persistence and ownership changes require isolated PostgreSQL coverage. See the canvas architecture and persistence documents in docs/ when needed.
""",
    "C": """# Repository instructions

Follow the requested scope. Preserve existing behavior and user changes. Verify the affected path with the repository's checks.
""",
}
CODEX_FLAGS = (
    "codex", "-a", "never", "exec", "--ignore-user-config", "--ignore-rules",
    "--disable", "apps", "--disable", "plugins", "--disable", "remote_plugin",
    "--disable", "multi_agent", "--color", "never", "--json",
    "-c", 'model_reasoning_effort="medium"',
)
RUNTIME = "apps/server/internal/agent/"
TEXT_EXT = {".md", ".mdc", ".rst", ".adoc", ".prompt", ".rules"}
NOTICE = re.compile(r"^(licen[cs]e|notice|copying|copyright)(?:\.|$)", re.I)


def text_path(path):
    p = Path(path)
    if NOTICE.match(p.name):
        return False
    if path.startswith((".cursor/", ".agents/", ".claude/", ".codex/")):
        return p.suffix.lower() in TEXT_EXT | {".txt"} or p.name == ".cursorrules"
    return (
        p.suffix.lower() in TEXT_EXT
        or p.name == ".cursorrules"
        or path == RUNTIME + "skills/web-adaptations.json"
        or (path.startswith(RUNTIME) and p.suffix == ".txt" and p.name != "requirements.txt")
    )


def command(*args, cwd=ROOT, **kwargs):
    return subprocess.check_output(args, cwd=cwd, **kwargs)


def current_text():
    raw = command("git", "ls-files", "-z", "-c", "-o", "--exclude-standard")
    for path in sorted(set(os.fsdecode(x) for x in raw.split(b"\0") if x)):
        if path.startswith(("output/", "work/")):
            continue
        source = ROOT / path
        if text_path(path) and source.is_file() and not source.is_symlink():
            yield path, source


def canonical_tree(directory):
    raw = command("git", "ls-tree", "-r", "-z", "HEAD", cwd=directory)
    return {
        record for record in raw.split(b"\0") if record
        if not text_path(os.fsdecode(record.split(b"\t", 1)[1]))
    }


def run_solver(experiment, assignments, sample):
    condition = assignments[sample]
    checkout = experiment / "checkouts" / sample
    log = experiment / "logs" / sample
    log.mkdir()
    command("git", "clone", "-q", "--local", str(experiment / "variants" / condition), str(checkout))
    command("git", "remote", "remove", "origin", cwd=checkout)
    assert command("git", "rev-list", "--count", "HEAD", cwd=checkout).strip() == b"1"
    assert not command("git", "status", "--porcelain", cwd=checkout)
    with (log / "events.jsonl").open("wb") as events, (log / "stderr.log").open("wb") as errors:
        try:
            result = subprocess.run(
                (*CODEX_FLAGS, "-m", SOLVER, "-s", "workspace-write", "-C", str(checkout),
                 TASK + "\n" + ISOLATION),
                cwd=checkout, stdin=subprocess.DEVNULL, stdout=events, stderr=errors, timeout=480,
            ).returncode
        except subprocess.TimeoutExpired:
            result = 124
    command("git", "add", "-A", cwd=checkout)
    patch = command("git", "diff", "--cached", "--no-color", "--no-ext-diff", cwd=checkout)
    (log / "submitted.patch").write_bytes(patch)
    (log / "run.json").write_text(json.dumps({"returncode": result, "patch_bytes": len(patch)}) + "\n")
    print(sample, "finished", result, len(patch), flush=True)


def install_text_bundle(dest, bundle, condition):
    with tarfile.open(bundle, "r:gz") as archive:
        for entry in archive:
            parts = Path(entry.name).parts
            if not parts or parts[0] != condition:
                continue
            path = Path(*parts[1:])
            if not entry.isfile() or ".." in path.parts or not text_path(path.as_posix()):
                raise ValueError(f"unexpected path in condition text bundle: {entry.name}")
            target = dest / path
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.extractfile(entry) as source, target.open("wb") as output:
                shutil.copyfileobj(source, output)


def prepare(experiment, text_bundle):
    variant_dir = experiment / "variants"
    variant_dir.mkdir()
    for condition in "ABC":
        dest = variant_dir / condition
        shutil.copytree(experiment / "base", dest, symlinks=True)
        for path in sorted(dest.rglob("*")):
            relative = path.relative_to(dest).as_posix()
            if (path.is_file() or path.is_symlink()) and text_path(relative):
                path.unlink()
        if text_bundle:
            install_text_bundle(dest, text_bundle, condition)
        else:
            for path, source in current_text():
                if condition == "A" or (condition == "B" and path in DOMAIN):
                    target = dest / path
                    target.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(source, target)
            if condition in ROOTS:
                (dest / "AGENTS.md").write_text(ROOTS[condition])
        command("git", "init", "-q", "-b", "main", cwd=dest)
        command("git", "add", "-A", "-f", cwd=dest)
        command(
            "git", "-c", "user.name=Evaluation", "-c", "user.email=eval@example.invalid",
            "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
            "commit", "-qm", "Baseline", cwd=dest,
        )
    tree = canonical_tree(variant_dir / "A")
    assert tree == canonical_tree(variant_dir / "B") == canonical_tree(variant_dir / "C")
    (experiment / "nontext.sha256").write_text(hashlib.sha256(b"\0".join(sorted(tree))).hexdigest() + "\n")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("experiment", type=Path)
    parser.add_argument("--parallel", type=int, default=3)
    parser.add_argument("--text-bundle", type=Path)
    args = parser.parse_args()
    experiment = args.experiment.resolve()
    if len(set(experiment.parts) & {".git", "AGENTS.md"}):
        parser.error("use a dedicated temporary directory")
    if not (experiment / "base" / "apps" / "server" / "go.mod").exists():
        parser.error(f"extract git archive {BASE} to EXPERIMENT/base first")
    prepare(experiment, args.text_bundle)
    (experiment / "logs").mkdir()
    (experiment / "checkouts").mkdir()
    randomizer = random.SystemRandom()
    conditions = list("AAABBBCCC")
    randomizer.shuffle(conditions)
    assignments = {uuid.uuid4().hex[:12]: condition for condition in conditions}
    (experiment / "assignments.json").write_text(json.dumps(assignments) + "\n")
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.parallel) as pool:
        list(pool.map(lambda sample: run_solver(experiment, assignments, sample), assignments))


if __name__ == "__main__":
    sys.exit(main())
