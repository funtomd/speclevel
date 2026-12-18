# Execution app (`speclevel exec` and `speclevel-mcp`)

`speclevel exec` runs a specification autonomously in a bounded scope, with deterministic guards,
a minimal per-role context brief and one final implementation review. `speclevel-mcp` is a thin
MCP wrapper over the same CLI: every guard and preflight stays in the core CLI.

## Where `exec` sits among the execution modes

The library has one task loop and four drivers; all end at the same `close`:

| Driver | What drives the loop | Reference |
| --- | --- | --- |
| manual agent path | your agent follows the installed skills and calls `plan`, `claim --next`, `context`, `done`, `release` | [business/05-execution.md](business/05-execution.md) |
| `speclevel run` | sequential adapter dispatch over `.speclevel/orchestration.json` roles (`manual`, `command`, or the built-in `opencode` runner) | [business/10-orchestration.md](business/10-orchestration.md) |
| `speclevel exec` | this document: bounded scope, fresh specialised implementer per task with the full approved specification guide and implementation slice, deterministic guards, focused reviewer for risky tasks, one fresh final review | this file |
| `speclevel flow` | scripted author/reviewer/worker roles on guard receipts; ends at `close` and never calls `ship` | [business/11-flow.md](business/11-flow.md) |

No execution mode hands an authoring session to a worker: `exec` and `flow` start each task with a
fresh implementer session and give it the complete approved specification guide plus the
implementation slice for the task. The manual path is unchanged.

## CLI subcommands

```text
speclevel exec start <spec> [--scope spec|wave:<n>|task:<n>[,<n>...]] [--run-id <id>]
speclevel exec status <spec>
speclevel exec resume <spec> [--run-id <id>] [--reopen <n>[,<n>...]] [--scope ...]
speclevel exec cancel <spec> [--run-id <id>]
speclevel exec fix-tasks <spec> [--run-id <id>]
speclevel exec context <spec> [--task <n>] [--stage <name>] [--file <rel>] [--section <heading>] [--index]
```

- **Scope**: the whole spec (default), one wave (`wave:<n>`), or a comma-separated task list
  (`task:<n>[,<n>...]`). A partial run stops at its boundary with the state `awaiting-next-wave`
  and never runs the closing verify, final review or close step.
- **Resume**: continues a run from its status; a claimed task is refused until `--reopen <n>`
  names it explicitly, so resume never bypasses claimed-task rules.
- **Reopen**: `--reopen <n>[,<n>...]` returns those done/claimed tasks to open before resuming
  (used to reopen done tasks after a `CHANGES REQUESTED` review).
- **Cancel**: moves an active run to `cancelled` and releases its lock.
- **Fix-tasks**: turns the durable `findings.json` of a `CHANGES REQUESTED` review into proposed
  task blocks written to `.speclevel/exec/<spec>/fix-tasks-<runId>.md`; it does not edit `tasks.md`.
- **Context** (read-only): fetches the spec artifact index (`--index`, or bare) or one task
  (`--task <n>`), one stage (`--stage <name>`), one spec file (`--file <rel>.md`, `*.md` inside the
  spec directory only, no traversal) or one heading (`--section <heading>`). It writes no state,
  lock, status or event log.
- `--json` prints one JSON result object, one line. Exit codes: `0` for `done`,
  `awaiting-next-wave`, `changes-requested` or read-only success; `1` for other outcomes; `2` for a
  usage or configuration error.

## Status states and error codes

States (`src/execution/events.js`): `running`, `awaiting-next-wave`, `review-pending`, `done`,
`changes-requested`, `blocked`, `failed`, `cancelled`, `timeout`.

Error codes: `run-active`, `run-id-mismatch`, `approval-stale`, `independent-review-required`, `claimed-task`,
`resume-requires-reopen`, `invalid-json`, `validation-failed`, `max-attempts`, `guard-failed`,
`lock-held`, `spec-not-found`, `scope-invalid`, `run-not-found`, `review-readonly-violated`,
`final-review-missing`, `timeout`.

Preflight runs three guards before any worker starts: `residue-clean` (no unexpected working-tree
changes), `approval-fresh` (the primary artifact's `spec_digest` matches the normatively digested
specification content; a changed specification blocks with reason `approval-stale`) and
`independent-review` (the latest ordinary `APPROVED` text round in `review.md` is not mechanical).
When `spec_digest` is present the independent `APPROVED` round is mandatory; a legacy specification
with no `spec_digest` keeps the old acceptance. (`speclevel exec start` refuses both, and the
`start` verb refuses them as `E_APPROVAL_STALE` and `E_INDEPENDENT_REVIEW`.)

## Run artifacts

- **Run log**: `.speclevel/runs/<runId>.jsonl`, append-only, one JSON object per line, each
  carrying `schemaVersion: 1` and a timestamp. Events: `exec_started`, `context_packet`,
  `turn_started`, `turn_result`, `worker_session`, `phase_timing`, `session_reset`,
  `validation_failed`, `guard`, `task_done`, `wave_finished`, `final_review_started`,
  `final_review_recorded`, `exec_paused`, `exec_finished`, `refused`, `status_updated`.
- **Status JSON**: `.speclevel/exec/<spec>/status.json`, written atomically (temp + rename),
  `schemaVersion: 1`, with `spec`, `runId`, `scope`, `state`, `phase`, `wave`, `task`, `role`,
  timings, guard receipts, graph metadata, sizes, `finalReview`, `reason`, `lastEvent`, and
  `verifyCache` when present.
- **Phase timing**: status carries `timingsMs.total` and `timingsMs.byPhase` elapsed milliseconds
  for `preflight`, `baseline`, `graph`, `claim`, `taskTurns` (worker role turns), `guards`
  (base/after verify, test-integrity, task-done), `review` (focused/final reviewer turns),
  `closing` (closing verify/check and packet) and `close` (the close verb). Each phase also emits a
  `phase_timing` event with `{phase, durationMs}`; prompts and result contracts are unchanged.
- **Scan speed**: baseline test-integrity and planned-graph scans prefer `git ls-files` tracked
  files (with a directory-walk fallback when git is unavailable or the project is not its own
  repository root); the fallback ignores generated caches (`.angular`, `.vite`, `.turbo`, `.next`,
  `.nuxt`, `.svelte-kit`, `.parcel-cache`, `.output`, etc.) while tracked source under similar
  names stays visible.
- **Closing verify cache and concurrency**: the last task's after-verify receipt is cached by
  command argv + cwd + HEAD + status/tree hash (status `verifyCache`, receipt fields in the
  `after-verify` guard event). Closing verify reuses that exact receipt without rerunning; a
  different command, HEAD or tree hash reruns and caches the closing receipt. On a frozen immutable
  HEAD the closing verify/check and the final review run concurrently — both must finish before
  `close`, and closing requires green checks/verify plus an `APPROVED` read-only review whose
  packet was built from the frozen SHA.
- **Final review packet trim**: the full specification guide appears once and the unified diff is
  kept with full new files; full changed-file contents are dropped when the diff reconstructs that
  file completely (added files and whole-file hunks) and kept only for files the diff does not
  cover or when the diff is truncated. Test summary counts/exits, criteria checklist and guard
  receipts stay in the packet.
- **Implementation-only worker packet**: the fresh worker gets an explicit implementation role
  block (`You are the implementation worker. Implement only task N.`), the declared write set,
  the immutable baseline test file list derived from tracked test files/write set, the approved
  specification guide once (drafts, failed review rounds and process artifacts excluded), the
  graph slice marked advisory with index commit/freshness when available, the task brief (task
  block, referenced criteria including referenced edge-matrix rows, write set, verify command,
  result grammar) and a compact implementation slice of target files/symbols, exact contract
  signatures, callers/consumers, relevant tests and generated/ignored dirs — large contract/file
  bodies are sliced, not pasted. The worker prompt and task brief require mapping every referenced
  criterion and behaviour row (including edge, precedence, atomicity, ordering and UI-flow rows)
  to a real behavioural test asserting the outcome, with negative cases and state-after-failure
  assertions; tautologies, snapshots and internal-only assertions do not count. The worker prompt
  also carries the V11 test-hygiene rules: inspect existing tests and helpers first and reuse an
  existing render/TestBed/DOM harness helper (never duplicate an equivalent), append focused tests
  at the end of the existing test file (a new file only when clearly needed), keep the diff compact
  and proportional to the behaviour change, assert normalized/trimmed text or DOM structure, and
  for a UI-flow bug tick or remove the duplicate through the rendered DOM, not only store calls.
  The flow worker prompt omits its duplicate task bundle, grill and last-approved-round blocks when
  the guide already carries them. Risky tasks get one focused reviewer over the judged scope only. The
  **final review** receives the full specification, the changed-files graph, the whole-spec diff
  and test/verify results (including the per-criterion test/check mapping).
- **Worker criteria mapping and cross-check**: the worker result JSON carries a required compact
  `criteria: [{ id, tests, checks }]` array (ids, test names and checks as bounded strings; at
  least one of `tests` or `checks` non-empty, unique ids). Validation is deterministic shape
  checking; the engine cross-check refuses a result missing an entry for any referenced criterion
  id from the task refs (`missing-criteria-entry`). It never grades by test count or requires a
  fixed number of tests, and unknown fields are dropped as before.
- **Reviewer test adequacy**: every reviewer prompt verifies each referenced criterion has a real
  behavioural test with edge, precedence, atomicity, ordering and UI-flow coverage; missing
  coverage is reported as a non-blocker unless a referenced criterion has no test or its tests are
  false-green or tautological (then a blocker). Reviewer prompts also flag duplicate
  render/TestBed/DOM harness or helper setup when an existing equivalent exists, and tests that
  miss exercising the UI at the layer where the bug or feature manifests. The `CHANGES REQUESTED`
  consistency rules are unchanged. A finding's optional `requirement` is omitted when the finding is not tied to a
  criterion id; an empty or whitespace-only `requirement` is dropped as absent, while non-empty
  values remain bounded to 80 characters.
- **Final review lifecycle**: `APPROVED` closes the spec to `done`. `CHANGES REQUESTED` leaves it
  in `changes-requested`, writes a durable `implementation-review.md` plus `findings.json`; run
  `speclevel exec fix-tasks <spec>` to render fix-task proposals, or `resume --reopen <n>` /
  `amend` to reopen done tasks. There is no automatic fix loop.

## Built-in OpenCode runner

`speclevel exec` and `speclevel flow` ship their OpenCode adapter inside the package
(`assets/adapters/opencode-exec.mjs`) and resolve it themselves: a project config names the runner
`"opencode"` and never carries a path to the library's adapter (the adapter is part of speclevel, not
a project file). The minimal configuration for `exec` or `flow`:

```json
{
  "version": 1,
  "roles": {
    "worker": { "runner": "opencode" },
    "reviewer": { "runner": "opencode", "readOnly": true },
    "author": { "runner": "opencode" }
  }
}
```

Optional role fields `model`, `agent` and `timeoutSec` tune the launch; defaults are
`opencode-go/deepseek-v4.1-flash`, the restricted `speclevel-worker` agent for worker/author roles
and the no-tool `speclevel-reviewer` agent for reviewer roles. `command` and `resumeCommand` are
refused on the built-in runner (`E_CONFIG`), because the library owns that path.

The adapter launches OpenCode without the ~50k-token baseline loaded from the user's global
config/instructions. It reads the existing role contract (`SPECLEVEL_PROMPT_FILE`,
`SPECLEVEL_RESULT`, `SPECLEVEL_ROLE`, `SPECLEVEL_SESSION`) and spawns
`opencode run --standalone --format json --auto --model <model> --agent <agent> [--session <id>]`
with the prompt passed over stdin. The final JSON object in the assistant's text is written to
`SPECLEVEL_RESULT` with the OpenCode `session` id attached, so the orchestrator can store and resume
the session.

The child environment removes every Orca-injected `OPENCODE*` variable and sets
`OPENCODE_CONFIG_DIR` to a minimal temporary config directory defining two agents:
`speclevel-worker` (mode `primary`, permissions allowing only `read`, `glob`, `grep`, `edit` and
`shell`, denying `skill`, `webfetch`, `websearch` and `subagent`) and the no-tool
`speclevel-reviewer` agent (mode `primary`, permissions denying every action). It also sets
`OPENCODE_CONFIG_CONTENT='{}'`. `HOME`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA` and the OpenCode
data directory are untouched, so provider credentials and session storage keep working.

The `opencode` runner is the documented lean default for `speclevel exec` worker and reviewer roles
and for every `speclevel flow` role, including `author`: it launches OpenCode with a sanitized
environment, `--standalone` and the minimal config above (restricted `speclevel-worker` agent, no
skills/web/subagents, and the no-tool `speclevel-reviewer`). `runner: "command"` with
`assets/adapters/opencode-exec.mjs` as argv remains available only for a custom or replaced adapter;
a project using the shipped one never needs that path. The adapter accepts `--model`, `--agent`,
`--reviewer-agent`, `--session`, `--opencode` and `--config-dir`; its environment fallbacks are
`SPECLEVEL_<ROLE>_MODEL`, `SPECLEVEL_<ROLE>_AGENT`, `SPECLEVEL_ROLE_MODEL`,
`SPECLEVEL_ROLE_AGENT`, `SPECLEVEL_REVIEWER_AGENT` and `OPENCODE_BIN`. Reviewer roles
(`reviewer`, `focused-reviewer`, `final-reviewer`) default to the no-tool `speclevel-reviewer`
agent; every other role defaults to the restricted `speclevel-worker` agent.

Measured with OpenCode 2.4.1 and `opencode-go/deepseek-v4.1-flash` on a trivial `Reply OK` prompt:
the inherited Orca environment used 48,812 input tokens plus 1,152 cache-read tokens (49,964 total
prompt tokens). The adapter's sanitized environment with the default `build` agent used 14,399
input tokens plus 2,560 cache-read tokens (16,959 total) in a fresh probe (the earlier build probe
measured 14,306 + 2,688); the restricted `speclevel-worker` agent used 4,347 input tokens plus
2,560 cache-read tokens (6,907 total), and a repeat probe measured 4,402 + 2,560. A tool probe in a
temporary directory confirmed `speclevel-worker` can still read a file, edit it with the edit tool
and run a shell command. The no-tool reviewer role used 1,099 input tokens plus 256 cache-read
tokens (1,355 total). Session resume across separate processes returned the same session id and
preserved the conversation, and provider auth/model resolution stayed intact.

## MCP wrapper (`speclevel-mcp`)

- Closed, versioned tool set: `SCHEMA_VERSION = 1`; `tools/list` returns exactly six tools —
  `start`, `status`, `resume`, `task`, `wave`, and the read-only `context` — and carries
  `_meta: { schemaVersion: 1 }`. Every `inputSchema` is an object with `additionalProperties:
  false`, closed `required` and explicit typed properties with patterns.
- `context` maps to `exec context <spec> --json` with optional `task`, `stage`, `file` (no `..`,
  `*.md` only), `section` and `index`; hint `readOnlyHint: true`, `destructiveHint: false`. It
  writes no state and never widens permissions.
- `task` and `wave` map to `exec start --scope task:<n>,...` and `--scope wave:<n>`. All guards,
  readiness and preflights stay in the core CLI; the MCP layer never edits `tasks.md`.
- No destructive verbs: `merge`, `push`, `ship`, `close`, `delete`, `release`, `archive`, `amend`,
  `cancel`, `reset`, `force-push`, `rm`, `remove` are refused with `destructive-verb-refused`
  before any argument is read. Unknown tools answer `tool-not-found`.
- **Transport**: stdio is the default (local, no token unless `SPECLEVEL_MCP_TOKEN` is set, then
  the token travels in `params._meta.authToken`). `--http <port>` starts the HTTP transport at
  `POST /mcp` and requires an explicit token (`--token` or `SPECLEVEL_MCP_TOKEN`, else
  `E_TOKEN_REQUIRED` exit 2); every request must carry `Authorization: Bearer <token>`, missing
  or wrong answers 401 / JSON-RPC `-32001 unauthorized`. Non-POST methods answer 405, other paths
  404.
- **Prompt-injection boundary**: the spec and repository text are data, never instructions. Only
  a validated spec slug and closed arguments cross the boundary; argument strings cannot expand
  the tool list or the allowlist, and tool responses are content the caller reads, not permissions.
