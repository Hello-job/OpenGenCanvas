# Repository instruction ablation protocol

Registered on 4 December 2026 before trial dispatch. Code baseline: `9a732f2111890bef8f9cb23e43ed457ab2313f6c`. Use the committed code because the working tree contains unrelated work. Read the working-tree root instructions as the current developer contract.

## Task

Report and implement a server-side fix for malformed UUID-shaped canvas IDs that are accepted by canvas request validation. Canvas IDs and IDs in batch operations must contain exactly hexadecimal digits and the four hyphens in the standard 8-4-4-4-12 layout. Keep both hex cases and all existing UUID version/variant values, including the all-zero UUID. Keep error semantics and avoid changing storage or contracts. Add regression coverage and run the impacted Go tests.

The defect is in the baseline canvas code. A 36-byte string with the four expected separators and two additional separators becomes an even-length, valid hex string after the old validator strips every separator. This is a real input-validation task. It does not exercise UI design, creative generation, or database transactions.

## Conditions and isolation

Three fresh Codex CLI sessions per variant, all using `gpt-6.1-terra` at medium reasoning. Use one clean, independent, single-commit Git repository per replicate, without remotes or other variant refs. Change only Markdown/rule/skill text. A exposes the full current repository instruction corpus overlaid on the committed code, B exposes only the canvas-domain subset and concise canvas root guidance, and C exposes a minimal root with no skills or extra Markdown. License/attribution files are constant. Run the same task prompt in every replicate. Disable user config, rules, apps and plugins. Give each solver up to 8 minutes. Use anonymous randomized execution and judge order.

Runtime skill Markdown is removed or masked in the experimental checkouts only. Compile and run the actual Go canvas package, which has no dependency on the omitted runtime skill Markdown. The comparison can measure the development agent's use of visible text. It does not measure product behavior when its prompts change.

## Scoring and retention

Score /10 per replicate. Build the real canvas test binary. The six automated points are one point each for building and passing the existing package suite, canonical and legacy hex acceptance, malformed input rejection, exhaustive extra-separator stress, graph and batch validation boundaries, and rejection through normal Save/SaveResult service entry points. Run the probes against the built binary. A separate `gpt-6-astra` judge assigns two points for focused and maintainable implementation and two for durable regression tests, using binary/probe results and a diff with commit, variant and agent metadata removed. The judge receives the task and scoring criteria plus anonymous artifacts. It receives no development transcripts.

Compare each larger condition with the smallest surviving one. Keep the larger set only if its median total is at least two points higher. Missing or contaminated trials invalidate a comparison. Replace repeated observable defects with regression checks. Apply pruning to repository contributor instructions for the studied scope. A canvas UUID task is insufficient to authorize deletion of shipped runtime prompts, historical verification evidence, or untested domain design decisions.

Record actual root injection separately from observed file reads. Check first prompt inputs, fresh Git roots, tool commands/results and read traces where available. Distinguish file listings or path mentions from content delivered. Treat unexplained access to another condition, the probes, or the judge as leakage. Only use valid completed trials. Preserve raw results under ignored runtime storage.
