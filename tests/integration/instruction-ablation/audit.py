#!/usr/bin/env python3
"""Audit which repository instructions entered the recorded solver context."""

import argparse
import csv
import json
from pathlib import Path
import re

from run import command, text_path

LISTING = re.compile(r"(?:^|[;&|])\s*(?:ls|find|git (?:status|ls-files)|rg --files)\b")
READ = re.compile(r"(?:^|[;&|])\s*(?:cat|sed|head|tail|less|nl)\b")


def jsonl(path):
    return [json.loads(line) for line in path.read_text().splitlines() if line.startswith("{")]


def messages_before_task(rollout):
    initial = []
    for record in rollout:
        payload = record["payload"]
        if record["type"] == "response_item" and payload.get("type") == "message":
            contents = "\n".join(part.get("text", "") for part in payload.get("content", []))
            if contents.startswith("Fix malformed UUID-shaped IDs"):
                break
            initial.append((payload.get("role"), contents))
    return initial


def candidate_reads(item, paths):
    shell = re.sub(r"^/\S+ -lc [\"']?", "", item.get("command", ""))
    output = item.get("aggregated_output", "")
    observed = set()
    direct = set()
    # Grep snippets have a content-bearing line number. Plain listings are just filenames.
    for path in paths:
        if path not in shell and path not in output:
            continue
        if re.search(rf"(?m)^{re.escape(path)}[:\-]\d+[:\-].+", output):
            observed.add(path)
        for statement in re.split(r"\s+(?:&&|\|\||\|)\s+|;\s*", shell):
            if not READ.search(statement) or LISTING.search(statement) or re.search(r"(?<![<])>(?![>&])", statement):
                continue
            pattern = rf"(?<![\w./-])(?:\./)?{re.escape(path)}(?![\w./-])"
            if re.search(pattern, statement) and item.get("exit_code") == 0:
                observed.add(path)
                direct.add(path)
    return observed, direct


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("experiment", type=Path)
    parser.add_argument("sessions", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    experiment = args.experiment.resolve()
    assignments = json.loads((experiment / "assignments.json").read_text())
    args.output.mkdir(parents=True, exist_ok=True)
    paths = {}
    for condition in "ABC":
        variant = experiment / "variants" / condition
        tracked = command("git", "ls-tree", "-r", "--name-only", "-z", "HEAD", cwd=variant)
        paths[condition] = {name for name in tracked.decode().split("\0") if name and text_path(name)}
    all_paths = set.union(*paths.values())

    results = {}
    with (args.output / "exposure.tsv").open("w", newline="") as report:
        writer = csv.writer(report, delimiter="\t")
        writer.writerow(["path", "condition", "injected_trials", "explicit_reads", "snippet_reads", "available"])
        for sample, condition in assignments.items():
            events = jsonl(experiment / "logs" / sample / "events.jsonl")
            thread_id = next(event["thread_id"] for event in events if event["type"] == "thread.started")
            session, = args.sessions.rglob(f"*{thread_id}*.jsonl")
            rollout = jsonl(session)
            initial = messages_before_task(rollout)
            variant = experiment / "variants" / condition
            root = (variant / "AGENTS.md").read_text().strip()
            injected = set()
            if any(root in contents for _, contents in initial):
                injected.add("AGENTS.md")
            other_roots = {
                other for other in "ABC" if other != condition and any(
                    (experiment / "variants" / other / "AGENTS.md").read_text().strip() in contents
                    for _, contents in initial
                )
            }
            commands = [
                event["item"] for event in events if event["type"] == "item.completed"
                and event.get("item", {}).get("type") == "command_execution"
            ]
            observed, direct = set(), set()
            for item in commands:
                read, explicitly = candidate_reads(item, all_paths)
                observed.update(read)
                direct.update(explicitly)
            turn = next(event for event in events if event["type"] == "turn.completed")
            first_usage = next(
                record["payload"]["usage"] for record in rollout if record["type"] == "token_usage_record"
            )
            results[sample] = {
                "condition": condition, "injected": sorted(injected), "explicit_reads": sorted(direct),
                "snippet_reads": sorted(observed - direct), "other_root_injected": sorted(other_roots),
                "unexpected_reads": sorted(observed - paths[condition]), "tool_commands": len(commands),
                "first_usage": first_usage, "usage": turn["usage"],
            }
        for path in sorted(all_paths):
            for condition in "ABC":
                trials = [row for row in results.values() if row["condition"] == condition]
                writer.writerow([
                    path, condition, sum(path in row["injected"] for row in trials),
                    sum(path in row["explicit_reads"] for row in trials),
                    sum(path in row["snippet_reads"] for row in trials), path in paths[condition],
                ])
    (args.output / "transcript-audit.json").write_text(json.dumps(results, indent=2) + "\n")


if __name__ == "__main__":
    main()
