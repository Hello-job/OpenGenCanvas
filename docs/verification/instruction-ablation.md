# Repository instruction audit

## Inventory

The working-tree inventory covers tracked and non-ignored candidate files before pruning, including downstream runtime skill resources and the `DESIGN.md` alias to `DESGIN.md`. Cursor had editor settings and no repository rule file. The pre-change manifests record each file's path, byte count and SHA-256, along with source-line spans and a classification or review basis for each prose record. Fenced examples and table rows count as records. Ignored dependencies, local research and binary assets are outside the text inventory.

| Scope | Files | Bytes |
| --- | ---: | ---: |
| Contributor instructions | 3 | 16,710 |
| Repository documentation | 131 | 2,245,599 |
| Documentation alias | 1 | 9 |
| Product prompts | 194 | 2,604,097 |
| Product skill resources | 1,325 | 12,625,586 |
| Evidence and research | 163 | 785,328 |
| Licenses and attribution | 64 | 255,733 |
| Total | 1,881 | 18,533,062 |

The scanner emitted 199,528 records. It assigned 13 to code or type restatements, 253 to mechanically enforceable candidates, and 199,262 to judgment or manual-review candidates. These are triage labels. A numeric constraint can be testable while its actual enforcement is still unknown. Most packaged examples and prose still need a person or a product-specific eval to establish semantic equivalence. Deletions in this change use reviewed source or test evidence.

- File inventory
- Claim ledger
- [Inventory generator](../../tests/integration/instruction-ablation/inventory.py)

## Executable rules

| Removed prose or duplicate | Existing or new authority | Verification |
| --- | --- | --- |
| Frontend tests under application `tests/`, HTTP black-box suite placement, avoiding a catchall `features/`, and root formatter selection | [Repository policy](../../scripts/repository-policy.mjs) and [workflow](../../.github/workflows/repository-policy.yml) | Repository scan and positive/negative tooling fixtures |
| Generated TypeScript follows OpenAPI | The pinned generator's `--check` in the [workflow](../../.github/workflows/repository-policy.yml) | The current schema matches, and check mode rejects a stale fixture without writing |
| Schema changes use explicit migrations | Type-aware GORM API prohibition in [Go lint config](../../.golangci.yml) | Negative fixture rejected `DB.AutoMigrate`, `Migrator.AutoMigrate` and the chained call. Production Go lint reported zero issues |
| Go formatting, thresholds, baseline debt and underscore-package coverage | [Go quality runner](../../scripts/go-quality.mjs), [Makefile](../../Makefile), [Go CI](../../.github/workflows/go-quality.yml) | Tooling suite passed, including explicit package coverage and rejection of forbidden APIs even with a baseline entry |
| Frontend formatting, accessibility mappings, React Hooks and exclusions | [Oxlint](../../.oxlintrc.json), [Oxfmt](../../.oxfmtrc.json), editor settings, package scripts | Targeted format and lint passed |
| Canvas transaction boundaries, save sequencing and draft recovery | Go canvas services, migrations, web save controller, and their tests | Existing boundary and recovery evidence justified removing the repeated root instructions. This experiment exercised UUID validation only. |

The live working tree's full Go test-aware lint invocation stopped on an import cycle in `internal/storage` tests. The production-package invocation and isolated GORM fixture ran successfully. No production database, vendor request, or frontend route was used in the ablation.

## Preregistered ablation

The [protocol](../../tests/integration/instruction-ablation/protocol.md) was frozen before dispatch. Its SHA-256 is `24c4b061a3e50cffa5e8fbbb871b69f4296fb4ec112bc67949490c612e548a2d`. The base accepted a 36-byte UUID-shaped value with two extra hyphens. The service-boundary probes exercised early rejection, and the stress probe covered all 496 pairs of extra-hyphen positions.

Each solver started in a clean, independent, single-commit checkout. All three conditions shared the same non-text Git tree. A contained the current repository instruction corpus over the committed code, B contained its canvas-domain subset, and C had a 155-byte root. A contained 1,597 text files and 17,658,094 bytes, B had 9 files and 273,344 bytes, and C had 1 file and 155 bytes. The inventory lists the `DESIGN.md` alias separately. Its target text was available in A. Exact trial text

The automated rubric scored six points against the built canvas test binary. The separate judge used four points for maintainability and regression coverage from sanitized diffs and binary probe results. A first grading pass launched the binary from the module directory, which broke a relative fixture lookup. That pass was discarded. The corrected pass ran the existing suite from the canvas package directory using the same built binaries and received fresh blinded judgments. Temporary judge request rate limits required retries.

## Scorecard

The preregistered rule required a two-point median advantage to retain a larger text set. Both larger sets had a zero-point median advantage over C. The canvas task selected C.

| Condition | Replicate scores | Median | Automated probes | First-request input tokens, median | Whole-turn input tokens, median |
| --- | --- | ---: | --- | ---: | ---: |
| A · full | 10, 10, 10 | 10 | 18/18 | 27,047 | 901,570 |
| B · canvas domain | 9, 10, 10 | 10 | 18/18 | 22,955 | 520,269 |
| C · minimal | 10, 10, 10 | 10 | 18/18 | 22,902 | 689,985 |

The judge identified one B patch whose new tests used a single extra hyphen. The original validator already rejected an odd post-strip hex length. The independent probe checks all two-extra-hyphen combinations, and the base demonstrably fails it. Every submitted binary passed the independent probes. The nine patches served as evaluation artifacts. The canvas implementation in the shared checkout was outside this task's production changes.

A added 4,145 first-request tokens over C and produced no score improvement. B added 53 first-request tokens over C. Whole-turn counts also reflect command count, repeated tool outputs, context caching and model decisions, so the B total is descriptive. No run established a benefit from extra text for this task.

## Transcript audit

All nine recorded first prompts contained the assigned root text. B had one explicit `cat AGENTS.md` in addition to its automatic injection. C had no explicit instruction-file read. A had no explicit instruction-file read. A broad source search returned fragments from two runtime reference files in two A trials:

- `apps/server/internal/agent/skills/audiobook/phases/04-generation.md`
- `apps/server/internal/agent/skills/dreamina-cli/references/design-delivery.md`

The other 1,594 A files and all eight extra B files had no observed content exposure. No `SKILL.md` was opened. Path-only matches and directory listings were excluded. The audit found no other condition's root, probe access, or cross-variant content access in the solver transcripts. The judges issued zero tool calls. This audit covers recorded model-visible inputs and shell actions. It is narrower than operating-system file-access telemetry.

- Per-file exposure and files never opened
- Transcript findings and token counts
- Scores, binary hashes, and individual blind judgments
- Sanitized diffs, probe output, and judge transcripts

## Pruning and limits

The three contributor instruction files fell from 16,710 bytes to one 689-byte root, a 95.9% reduction. The root now holds a short verification instruction and routing for UI, Harness and database changes. The repeated nested UI instructions were removed. The design rule now records the existing component-source preference in one place. The technical-stack guide and HTTP directory notes were reduced to decisions, exact verification entry points and links to sources of truth.

The trial measures the value of contributor context for one canvas validation task. It leaves product-prompt efficacy, UI design fidelity and other task families unmeasured. Product skills are loaded by the server registry as versioned definitions and package resources, and were retained in the shared checkout. Architecture rationale, current specifications, observations, and licenses remain available on demand. The inventory's unresolved classifications are excluded from evidence-based deletion.

To replay, extract the baseline commit in the protocol to a new temporary directory's `base/`, materialize conditions with [run.py](../../tests/integration/instruction-ablation/run.py) and `--text-bundle`, then use [grade.py](../../tests/integration/instruction-ablation/grade.py) and [audit.py](../../tests/integration/instruction-ablation/audit.py) on the resulting sessions.
