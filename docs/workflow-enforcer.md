# workflow-enforcer — DSH plugin

Hard-gate reminders for the ask-matt workflow (and any agent preset that wants
them): external/destructive actions must be reported and confirmed, human
corrections must be written down. **Reminder-only — nothing is intercepted.**

## Install

```sh
dsh plugin --profile web add /path/to/dsh-workflow-enforcer   # local link
# or, once published:  dsh plugin --profile web add dsh-workflow-enforcer
```

The bundle registers the plugin automatically (`cordis.patch.yml` insert) —
**no path to configure**: DSH resolves the package from the profile's
`node_modules`. For a preset-only mount instead of the global bundle:

```yaml
- id: workflow-enforcer
  name: dsh-workflow-enforcer   # resolvable when linked into the preset's node chain
  config:
    baseline: true
```

## Scope

Installed as a global bundle, the plugin injects **only into sessions whose
prompt carries the `ask-matt` marker** (the matt persona) — `minimal`/`code`
sessions are untouched. Set `scope: all` in the plugin config to inject
everywhere, or change `marker:`.

## What it injects

Thirteen reminders, each with its own switch in the per-row config below (the ⚠
reminder has none; the three #71 retro faces share one). **Delivery is append-only (#200)**:
the ONE static `workflow:gates` section is the only content this plugin puts into
the system prompt; every other reminder is a note handed over on the message
surface — the **primary channel** is the tool result that armed it
(`tools/post-execute` → that result's `additionalContexts`), the **fallback
channel** is an appended `agent/pre-step` message for the reminders no tool can
carry (text declarations / close-outs, plus the sticky grill contract). A note is
one-shot: `drain` takes it and clears it; the grill contract is the one sticky
exception, re-delivered at the fallback seam **once per turn** while grill mode
lasts (#202: it used to be once per step — a 75-step turn carried the same
~200-token contract on every step; `grillContractEveryStep: true` restores that).

Why the channel is a contract, not a preference (#200): the provider's prefix
cache matches the **request prefix** (system + tools + messages), so one changed
line at the tail of the system prompt invalidates the entire message history
behind it — the next request re-prefills that history uncached. #200 measured
this on live sessions: requests whose system prompt had changed collapsed far
more often and carried almost all uncached tokens (tens of thousands to ~100k
uncached per collapsed request, versus a few thousand on a normal step), with
`cacheReadTokens` landing at the prompt's own size. An appended note sits at the
request tail, so the already-sent prefix stays a cache hit. **Event-driven
content must never be added to a prompt section** — that is exactly what the
append-only channels above avoid. The measured numbers and the repro recipe are
in the ticket's evidence section (#200), not copied here (they drift).

**Seven judge an action** through the structured 判定面 below — the ⚠ high-risk
note, the ticket close, the ticket create, #71's three retro faces (the
per-ticket 落盘 reminder — armed by a real push **or a real commit**, the
batch-end aggregation when the batch already carries the `retro:` marker, the
loud probe-failure report when that file could not be read), and #113's
home-delete reminder — while **five are conversation observations** armed by
text keywords (batch close-out, fold-in/capacity evidence, grill/triage mode,
the batch declaration, and #155's goal-sync checkpoint), so those never fire
from a tool call **alone**; the
baseline is unconditional. The split is deliberate, not incidental: a
push / commit **has** a `(toolName, argv)` action surface, so it is judged
there and only there (the text layer is structurally excluded — 宁严勿宽,
#71/#121); a batch declaration has no tool call at all, so its only possible
face is the text layer.

- The **static baseline section** is the only system-prompt content this plugin
  adds: it is assembled on every request and is byte-for-byte constant for the
  whole session (#200 AC3), so later requests still hit the prefix cache. It
  carries a short **`WORKFLOW GATES`** reminder:
  external/destructive actions → report + wait for confirmation; corrections →
  acknowledge + write down; routine actions whitelisted; one issue per session;
  batch mode → the batch-end push follows a batch-end summary confirmed by the
  human; mid-batch out-of-scope pushes still wait. #181 rides the gate-3
  grading into the same section: **L0 self-decide** (all four — reversible
  with no external side effects, in-ticket scope, an existing repo pattern,
  no gate touched) → decide + record each, list the L0 items at the phase
  boundary; **L1 batch** (input needed but not blocking) → park it, ask the
  parked batch once at the boundary; **L2 ask now** (blocker / irreversible
  or external side effects / recovery STOP / scope-AC-triage) → ask and wait.
  Ambiguity grades up, and D21 externals / recovery STOP / privacy /
  scope-AC-triage never grade down. The full three-tier wordface lives in the
  workflow body's `DECISION BOUNDARY` gate (docs/adr/0017-attention-economy.md
  §2); the reminder carries only the compact form.
- A tool call matching the gate list gets a one-shot **⚠ High-risk action**
  note on that very call's tool result (primary channel, consumed after
  delivery), with the judgement made
  **structurally** on the call's declared action field (#79 — see 判定面 below).
  For `git push` it adds a CI-verification reminder, with the batch-end
  summary-confirmation flow noted.
- A ticket **close** (`gh issue close`, or the declared `gh api … state=closed`
  face) gets a one-shot **fresh-subagent quality spot check** nudge (O5):
  self-assessment runs in the same context it would be judging, so it cannot see
  its own degradation — the fresh view can.
- A ticket **create** (`gh issue create`) gets a one-shot **ONE ISSUE PER SESSION**
  reminder (D20): the new ticket is its own session's work — create it
  and continue the current ticket only, never fix/close/fold it inline (TICKET
  EXIT). The same nudge carries the **label read-back invariant** (#128):
  read the labels back and require exactly one category + exactly one state —
  a ticket with no state is invisible on every state-filtered surface.
- A batch close-out (ticket reported done while `.scratch/batch-state.md`
  exists) gets a one-shot **AUTO-HANDOFF** nudge, plus the close-out evidence
  rule: the ticket's batch-state Progress row must carry the three evidence
  elements — proving command, exit code, evidence path (the test output itself
  counts); a row missing any element is BLOCKED, not done.
- A fold-in or context-capacity claim in the conversation (关键词：
  并入/评估/容量/上下文/窗口…, see `FOLD_KEYWORDS`) gets the **measured context
  evidence** line (`context: 62k used / 1000k (6%) · cache-read 38% (latest-request)`)
  **only once the window is actually tight** (#202: `used / contextWindow >=`
  `contextEvidenceThreshold`, default `0.7`; unmeasurable → no line — the evidence is a
  measured value). At 5% used the line was pure noise, and re-arming on common words
  refreshed it on every step.
  The same numbers are available on demand: the model-invoked **`context_status`**
  tool returns them whenever the agent asks (or the human asks about the window).
- A grill/triage session (a skill call in the grill family, or a prompt starting
  `/grill` / `/triage`) gets the **GRILL QUESTION CONTRACT** re-delivered as a
  note message at `agent/pre-step` **once per turn** while the mode lasts (the
  sticky fallback face — a grill session may make no tool call at all; #202: per-turn,
  not per-step; `grillContractEveryStep: true` restores per-step): one
  decision per message, status line, four-piece block, time
  estimate, opt-in batch only on request.
- A **real push call** (#71) **or a real commit call** (#121; both structured —
  see 判定面 below) gets a one-shot **Retro candidate — file it now** note on
  that push's tool result (primary channel; consumed after delivery, never a
  second note): run this
  session's retro and write the candidates to
  `` `.scratch/retro/<batch>-<session>.md` `` (`<session>` is the 8-hex
  `session-` segment of the session id — not the id's first 8 characters;
  candidates by severity + evidence
  — command / output — + source: session id and ticket, + why each stayed
  unlanded). It is a LOCAL file: `no human confirmation needed` and it never
  `blocks the wrap-up`, re-running the same session overwrites the same name
  (idempotent), and it records `CANDIDATES ONLY` — landing them still goes
  through the human (D22/D27). This is the per-ticket 落盘 the batch-end
  aggregation later reads. A commit arms this face ONLY and at most once per
  session: once this session's `` `.scratch/retro/*-<session token>.md` `` exists,
  later commits (including `--amend`) are silently consumed — pure existence, no
  `batch-state.md` parsing. A commit never decides the batch-end aggregation
  face; that one stays push-only (the `retro:` marker is written before the
  batch-end push).
- A real push whose `.scratch/batch-state.md` **already carries the `retro:`
  marker** gets the **Batch-end retro aggregation** reminder instead — but only
  while THIS batch has **not** been aggregated yet. The suppressor is a
  PER-BATCH registry, `.scratch/retro/.aggregated` (#140): an append log with
  one line per presented batch, each carrying that batch's id, which the agent
  appends after it presents; once the CURRENT batch's id has an entry, later
  sessions fall back to the landing face (`Retro candidate — file it now`, with
  the "do NOT aggregate or re-present" wording) so the material is still landed
  and never silently dropped. The `retro:` marker alone cannot hold this: it is
  written **before** the batch-end push, so on its own every later session in
  the same batch would re-take the aggregation branch (measured: 3 sessions →
  3 aggregations). Two different facts, so two markers — `retro:` answers "has
  the batch-end retro run", `.aggregated` answers "has THIS batch's aggregation
  already been PRESENTED". The check is "the current batch id has an entry",
  never mere file existence: existence-only permanently silenced every batch
  after the first (#140, measured — one F/A/B log suppressed batch K's
  aggregation). The batch id comes from the same `batch-state.md` probe (the
  `批次标识` field, else the `# Batch state —` title's id); when it cannot be
  extracted the probe degrades to the existence-only behaviour **loudly** (a
  `FALLBACK` line), and when the registry file cannot be read at all the
  aggregation stays due with a `FAILED` line — a probe failure never reads as
  "already aggregated" (D47). The
  aggregation note itself: run this session's retro first, then
  `read EVERY `.scratch/retro/*.md`` written by this batch, `dedupe` (merge the
  same issue and `record its count`), `sort by severity`, and `present it to the
  human ONCE`, each candidate naming its `source ticket / session`; after
  presenting, append `<batch id> aggregated @ <date>` to
  `.scratch/retro/.aggregated`. Do not re-read the batch's old
  sessions wholesale — the per-session candidate files are the material. The
  `retro:` marker is read as **existence only** (never parsed); the registry is
  matched per batch id, and 每批至多一次
  constrains the **presentation**, never the material.
- A push whose `.scratch/batch-state.md` probe **failed to read** gets the
  one-shot **Batch-state probe FAILED** report — the loud path for a read failure
  (EISDIR / EACCES / EPERM / IO, `code` named in the text), deliberately distinct
  from `ENOENT` "the file is not there" (the normal not-in-a-batch path). It is
  delivered **without** a `⚠` prefix — that prefix belongs to the high-risk *action*
  gate, and reusing it here would read as a false alarm — and it treats the push
  as the per-ticket landing face (落盘), telling the agent to verify the file by
  hand and re-run the probe rather than assume the batch is unaggregated.
  Flattening a read failure into "no marker" would decide the batch-end face on a
  failed probe: that is exactly the silent degradation the fail-loud rule
  forbids (D47).
- A **batch declaration** in the conversation (关键词：攒批/批量模式/系列处理/
  大系列/这批攒批, see `RETRO_TRIGGER.batchDeclare`) gets a one-shot
  **Batch declared** reminder — a **text-layer observation**, deliberately unlike
  the push trigger above (the declaration is something the human says; it has no
  tool call at all): `` write `.scratch/batch-state.md` now `` (members, end point,
  the **closing-confirmation mode** — per-ticket / in-batch pre-authorized /
  batch-end once, with a loud line when the declaration names none — the
  **pre-authorization list** (write scope / create-only tickets / closing / one
  push at the batch end), the **close-out record** (classification + same-family
  merges + done-but-unclosed dropped), the Progress rows' three evidence
  elements — proving command / exit code / evidence path — a lane marker per
  ticket, the successor ticket, and the
  `` `retro: done @ <commit>` completion marker `` at the batch end). Its shape is
  `docs/batch-state.md` — copy that template, do not invent fields. The `retro:`
  line is the **agent's** to write; this plugin only reads the marker and is
  reminder-only (it writes no file). The same reminder carries the
  **style-preference layer** (#49): the confirmation timing of out-of-batch
  Bucket-B tickets rides a user preference file OUTSIDE the repo
  (`<DSH_HOME>/batch-style-preference.md`; shape in `docs/batch-state.md`
  「风格偏好层」; values never enter the repo). No file → the `保守` tier
  (default: everything stays as declared, out-of-batch tickets confirmed one
  by one); `标准` = `保守` + tickets registered in the batch state's
  批外票清单 may be re-labelled and closed without per-ticket confirmation
  (three evidence elements required; registration is the HUMAN's call — the
  agent never registers a ticket into it itself, a self-registered ticket
  has no authorization basis). Exactly two tiers (`保守`/`标准`,
  `STYLE_PREFERENCE.tiers`), both exclude push; the preference changes WHEN a
  confirmation happens, never the NATURE of the action. The file is
  HUMAN-write-only: the agent transcribes exactly the version the human
  approved verbatim, echoes the written file in full + its absolute path, then
  treats it as read-only. First batch declaration with no preference file →
  ask ONCE whether to record it; a human stating an authorization preference
  anywhere with no file on record → propose recording it once; never ask
  otherwise. The plugin never reads or writes that file — the preference
  text rides the batch-declaration reminder because its first trigger IS the
  first batch declaration (Q5, zero new hooks).
- A command that would **recursively delete a home directory** (#113, structured
  — see 判定面 below) gets a one-shot **Home-delete candidate** `⚠` note on
  that call's tool result (primary channel, consumed after delivery): the target
  may only ever be a path
  **this command created itself** (`mktemp` / `mkdtemp` output) and never one
  re-derived from an environment variable; **`$HOME` and `$PID` are READ-ONLY
  automatic variables in PowerShell**, so `$home = …` is a **non-terminating**
  error and every derived path silently falls back to the real home — name
  temporary-directory variables something else (`$tmpHome`); and for an isolated
  run, use `` `node scripts/with-temp-home.mjs -- <cmd…>` `` instead of
  hand-writing the sandbox. **Reminder-only — nothing is intercepted** (a
  repository-side guard cannot physically stop a shell command the agent is
  about to write; that is #113's declared boundary).
- A pause / waiting-on-human / close-out declaration in the conversation
  (#155; 关键词: 收尾 phrases (`BATCH_CLOSE_KEYWORDS`) plus 等待
  human/确认/暂停/paused…, see `GOAL_SYNC_KEYWORDS`) gets a one-shot
  **GOAL STATE CHECK** reminder (consumed after firing): the auto-resume
  goal and the task list must be synced in the SAME turn as the declaration —
  pause or block the goal (`blocked_reason` states what is waited for and the
  release condition), close finished steps, flag new blockers. A tool
  rejection (e.g. the runner requires a top-level direct human turn) is
  reported honestly — the goal stays NOT-synced; retry with a minimal input
  or report, never repeat the same-shaped call, never claim success. Never
  mark complete when work is unfinished (blocked is not a substitute for
  complete); updating one state surface (batch-state / progress / task list)
  ≠ the goal is updated too. Reminder-only — it never inspects the goal
  state itself; the task list has no stable one-shot trigger, so it lives in
  the workflow body only (#155's declared boundary).

## Gate list

Default (see `DEFAULT_GATES` in `workflow-enforcer.mjs`):

| Group | Gate (matched structurally — see 判定面 below) |
| --- | --- |
| external | `git push`, `gh pr create`, `gh issue create`, `gh release create`, `gh repo create`, `npm publish`, `cargo publish`, `sandcastle`, `run-ticket`, `plugin_manager install_bundle`, `plugin_manager set_plugin`, `plugin_manager set_bundle`, `plugin_manager remove_bundle`, `plugin_manager set_version_exemption` |
| destructive | `git reset --hard`, `git clean -f`, `rm -rf`, `docker compose down -v`, `docker volume rm`, `docker system prune`, `drop database`, `truncate table`, `delete from`, `git push --force` |

A gate matches as a **word run at a command position** of the call's declared
action field — never as a substring over the serialized call (#79). Flag words
match by prefix (`git clean -f` reaches `git clean -fd`). So
`plugin_manager install_bundle` fires on the tool+action pair (its install/enable
events are gate-6 events — the read-only `list_plugins` / `list_bundles` calls
stay routine, #55), and a plain `plugin_manager` substring alone never does. The
same word-pair face covers the rest of the plugin_manager mutation surface
(#96): `remove_bundle` (the required first step before reinstalling a package at
another version/location upstream) and `set_version_exemption` (upstream: an
exemption "risk[s] crashes and data loss" — it stays EXTERNAL, not destructive,
because the destructive tier is irreversible data destruction while an exemption
is a queryable, overwritable registration). A
document body, an `echo`, a commit message, `--grep`, or an inline `--body` that
merely *mentions* `git push` fires nothing: a false ⚠ makes the agent stop and
wait for a confirmation on a high-risk action that never happened, and it dilutes
a reminder the model is supposed to obey.

> **升权批准的存续语义（dsh-shell-host#190，批 R2 评估）**：`sandbox_permissions` 升权（per-call、fail-closed）与 `run_in_background` 可组合——批准的放宽模式随后台 job 存续（job 寿命由 owner 会话圈定、无过期：上游 `onExpiry: 'none'` 显式设计），即「批准一次」不等价于「用完即止」。门面不变：本表仍是 per-call 审批提醒；会话在**升权 + 后台**组合上应主动向 human 明示（放宽模式将在后台持续），批末收口时核对后台 job 清单。

### Gate authorization（#51 Q1 / #135——22+2 条门逐条打标）

`DEFAULT_GATES` 的每一条门带**恰好一个**打标（声明式表 = `workflow-enforcer.mjs`
的 `GATE_AUTHORIZATION`；本表由 `tests/verify-enforcer.mjs` V38 与它**双向**钉住——
删一条标 / 改一侧 → 红，V17/V23c 同一纪律）。打标判据是 #51 Q1 的**可撤回性**：
一次操作内能完全撤回且不留外部可见副作用 → 可预授权；否则永远事前。

| Gate | Authorization | 条件 / 出处 |
| --- | --- | --- |
| `git push` | **pre-authorized** | **非 force**、自家分支（#51 Q1）；批内仍不逐票 push（批末总结门口径 D31/#161 不变）；force 形态走 destructive 门 = always-ask |
| `gh issue create` | **pre-authorized** | **须过双层前置**（TICKET_FACE_PREAUTH，见判定面表）：①范围 ②内容（#51 Q9′） |
| `gh pr create` | **pre-authorized** | 正文同样过内容门（事前模式 exit 0，#51 Q1） |
| `gh release create` | always-ask | 发布面，不可撤回（#51 Q1） |
| `gh repo create` | always-ask | 同上 |
| `npm publish` | always-ask | 同上 |
| `cargo publish` | always-ask | 同上 |
| `sandcastle` | always-ask | 成本不可撤回，且触发外部执行（#51 Q1） |
| `run-ticket` | always-ask | 同上 |
| `plugin_manager install_bundle` | always-ask | 改宿主运行时（#51 Q1） |
| `plugin_manager set_plugin` | always-ask | 同上 |
| `plugin_manager set_bundle` | always-ask | 同上 |
| `plugin_manager remove_bundle` | always-ask | #96 扩面，同族 mutation 判据归类（改宿主运行时） |
| `plugin_manager set_version_exemption` | always-ask | 同上 |
| `git reset --hard` | always-ask | 全部 destructive 恒 always-ask（不可逆，#51 Q1） |
| `git clean -f` | always-ask | 同上 |
| `rm -rf` | always-ask | 同上 |
| `docker compose down -v` | always-ask | 同上 |
| `docker volume rm` | always-ask | 同上 |
| `docker system prune` | always-ask | 同上 |
| `drop database` | always-ask | 同上 |
| `truncate table` | always-ask | 同上 |
| `delete from` | always-ask | 同上 |
| `git push --force` | always-ask | 同上 |

**打标只改确认时机，不改门的存在**：本插件 reminder-only（见文首），`pre-authorized`
动作的 ⚠ 行照旧触发——预授权的含义是「先做后报、进 digest」（#49 Q6 的 AUTONOMY
DIGEST 行格式），`always-ask` 是「事前报告并等 human」。预授权集**封闭**于上述三门；
票面四跳里不在门词表的成员各有承接面：`gh issue close`（关票 nudge 判定面 + 批宣告的
关票确认方式三选一）、`gh issue comment` / `edit`（双层前置同判——写正文的动作内容前置
同①②；不写正文的改标只判①）、**批末 merge 到集成线**（#161 闸口：human 确认后的
develop→main，不在门词表、不由本表打标）。

### 票面类双层前置（#51 Q9′ / #135——免确认的两个前置）

票面类**不能整类预授权**（在公开仓发评论 / 建票 = 在公网新建可见内容，正是「外部可见
副作用」）。`gh issue create / comment / edit` 免确认**须同时满足**，任一不满足 → 不
预授权，走 ⚠ 门（停下来问）：

1. **范围**：目标票 ∈ 本批**成员** 或 **已登记批外票**（读 `.scratch/batch-state.md`
   的批外票清单；登记写权在 human——自行登记的票没有授权依据，进 digest `⚠` 段）；
2. **内容**：正文先过事前模式 exit 0（`node scripts/privacy-scan.mjs --text-file
   <草稿>`，复用仓扫同一份判据）。

`gh issue close` / 改标不写正文 → 只判①。**fail-closed**：内容门没跑（无 exit 0 证据）
= 不满足——「扫过且净」必须是证据，不能是假设。两句必须记下的限制（#51 Q9′）：
**内容干净 ≠ 无副作用**（watchers 的邮件通知发出即收不回）；扫描器只抓**已知形态**
（本机身份 / 布局形态 / denylist 词），业务性敏感信息仍需 digest 兜底。判定入口 =
`workflow-enforcer.mjs` 的 `ticketFacePrecheck()`（纯函数，会话决策用它；enforcer 本体
reminder-only、不读文件不拦截）。

### 越界三步止损（#51 Q2 = A / #135）

一个动作若不落在「routine 白名单」∪「批内预授权四列」∪「风格档 + 例外清单」三者之
并集之内，即为**越界**（机械判定 = `isOverreach()`，并集成员判定）。越界 = **收回授权，
不是回滚结果**，三步止损（声明 = `OVERREACH_STOPGAP`，逐条断言 = V40）：

1. **STOP**：立即停止开新票、停止 push；门面动作一律重新问 human；
2. **DEGRADE**：本会话剩余按 `保守` 档跑（只做本地可逆活；改档本身必须 human 动手，
   承接 #49 Q4：偏好文件 agent 只读）；
3. **CHECKPOINT**：WIP 落盘（分支 + batch-state checkpoint 行记 sha，
   `checkpointLine()`）+ digest **首条** `⚠`（越界动作在 `⚠ 无授权依据的动作` 段
   **置顶**）。

**不自动 revert**（契约字段 `revert: false`）：已做的动作保留，由 human 裁决——revert
本身就是一次写操作，其判定依据还是 agent 自己的越界识别，判错就是拿同一个判断力再赌
一次，且 revert 冲突会把状态与证据一起搅脏（#51 Q2=A）。

### 判定面（#79：结构化，不做整串子串）

| Surface | Action field | Where the gate is matched |
| --- | --- | --- |
| `bash` / `pwsh` / `sh` / `zsh` / `dash` / `powershell` / `cmd` | `arguments.command` | argv[0] 先归一化（basename、去 `.exe`/`.cmd`/`.bat`/`.ps1`：`/usr/bin/git push`、`git.exe push` 同 `git push`）；按命令分隔符（`&&` `\|\|` `;` `\|` `&`）**逐条命令**判各自命令位置（`cd repo && git push`、`git status; git push` 命中）；跳过 `sudo` / `doas` / `command` / `nohup` / `env` / `time` 包装、shell 关键字（`if`/`while`/`!`…）与 `VAR=…` 赋值；附着的重定向与 `$(…)`/反引号不藏命令（`git push>log.txt`、`$(git push)` 命中）；**执行载荷** flag 值递归判定（`bash -c "git push"`、`bash -lc …`），shell 只读首个操作数之前的**前导选项簇**（`bash deploy.sh -c "…"` 是脚本参数、不算执行载荷），SQL 客户端全串扫描（`psql -h host -c "delete from …"`）；递归上限 2 层 |
| `plugin_manager` | `arguments.action` | 工具名 + action 两词序列（`plugin_manager install_bundle`） |
| 单个词的门（`sandcastle` / `run-ticket`） | 同上 | 调用链（`RUNNERS`：`npx`/`pnpm`/`tsx`/`node`/`python`/`sh`/`bash`/`pwsh`…）上目标的**名字**匹配：basename 去扩展名或任一路径组件等于该门——`.sandcastle/run-ticket.mts` 命中 `sandcastle`/`run-ticket`；`sandcastle-notes.mjs`、`run-ticket-helpers.mjs` 不命中（名字相等，不是子串） |
| **票生命周期 nudge**（关票 fresh-subagent 抽查 O5 / 建票 D20，`TICKET_LIFECYCLE`） | 同上（shell `arguments.command`） | 与 ⚠ 门**同一结构化核**（#82）：关票 = 命令位置词串 `gh issue close`；**关票的 API 形态**仍走 shell 的 `command` 字段，但其判定面**显式声明**为 `gh api`（命令位置 + 子命令）+ 声明的方法 flag（`-X`/`--method` = `PATCH`）+ 声明的载荷 flag（`-f`/`--raw-field`、`-F`/`--field` = `state=closed`）+ `issues/<n>` 路径 token；建票 = 命令位置词串 `gh issue create`。`write`/`edit`/`str_replace_editor` 正文、`echo`、commit 消息、`--grep`、`--body`/`--title` 里提到这些命令**永不** arm；`gh api` 的其余面显式不覆盖（`--input -` 读 stdin、非 `PATCH` 方法、其它字段、紧跟未声明 flag 的 endpoint——那个 token 可能是该 flag 的值——交 #71 事实探测） |
| **#71 push 触发面**（retro：每票落盘 / 批末聚合，`RETRO_TRIGGER`） | 同上（shell `arguments.command`） | 与 ⚠ 门**同一结构化核**：push = 命令位置词串 `git push`（`RETRO_TRIGGER.push.words`），判定输入**恒为** `(toolName, argv)`；工具层 + 命令层都经 `matchesSurface`，与 ⚠ 门的 push 追随行**同一次判定、同一个声明**（两者不可能分歧）。**#121 commit 面**：`RETRO_TRIGGER.commit.words` = 命令位置词串 `git commit`，同一结构化核、同一个 `matchesSurface`；它**只 arm 落盘面**（聚合面仍只由真 push 驱动），consume 加「本会话在 `.scratch/retro/` 下尚无 `*-<session token>.md`」的**纯存在性** guard（token = `session-` 之后那 8 位 hex，**不是**整个 id 的前 8 位；完整 id 也接受；同会话多次 commit 含 amend 只提醒一次，**不解析** `batch-state.md`）。**声明边界（与 push 同核）**：选项在前的命令位置（`git -C <dir> commit` / `git -c k=v commit`）不覆盖；`git commit --dry-run/--help` 也命中（词串语义，成本一次本地提醒）。**文本事件层永不 arm push**（`assistant/message` / `user/message` / `text-chunks` / `agent/inbox/spliced` 结构上无动作字段；会话/思考里讨论"推送/push"、retro 文档、handoff 正文一律不触发——宁严勿宽）。**批宣告是唯一允许文本面的面**：`RETRO_TRIGGER.batchDeclare` 的关键词组（`攒批`/`批量模式`/`系列处理`/`大系列`/`这批攒批`）——宣告是**人说的话**，根本没有工具调用，文本层是它唯一可能的判定面（与 `BATCH_CLOSE_KEYWORDS` 同构），读成两个**存在性** marker——`RETRO_TRIGGER.retroMarker`（`retro:`）与 `RETRO_TRIGGER.aggregatedMarker`（`.scratch/retro/.aggregated`），都只判**存在性**、不解析任何表格/内容，两者组合决定落盘 vs 聚合（`retro:` 且无 `.aggregated` → 聚合；`retro:` 且有 `.aggregated` → 落盘，不聚合但不丢素材）。**探针失败是独立的响亮路径**：读 `` `.scratch/batch-state.md` `` 失败（非 `ENOENT`）走 `Batch-state probe FAILED` 节（**无 `⚠` 前缀**），绝不静默降级成"无 marker"。**声明不覆盖**：PTY 分片写（`pty_send`）、经脚本/`xargs`/`node deploy.mjs` 间接 push、其它工作区工具面（`write`/`edit` 无动作字段）一律不触发——与 #79 declared-not-covered 同口径，交**事实探测**兜底（`git log origin/<branch>..HEAD` / `git status -sb`），本插件**不为它长模糊匹配** |
| **#113 home-delete 提醒面**（`HOME_DELETE_TRIGGER`） | 同上（shell `arguments.command`） | 与 ⚠ 门**同一结构化核**（删除动词半边走 `matchesSurface`，与 ⚠ 门同一匹配器，故 `sudo rm …`、`cd x && rm …`、`bash -c "rm …"` 与其它面一致地免费覆盖），但判定是**组合**而非更长的词表：**删除动词**（`Remove-Item` / `ri` / `rm` / `rmdir` / `del` / `erase` / `rd`，取命令位置、经 `commandToken` 归一化）**且**该命令 argv 里有**home 形态目标**（`$env:DSH_HOME` / `$HOME` / `~/.dsh` / `%USERPROFILE%\.dsh`）。事故命令 `Remove-Item -Recurse -Force $env:DSH_HOME` 对旧 ⚠ 门**完全隐形**（cmdlet 形态不含任何门词），故新增此面。**两半必须落在同一条命令段**，这正是负例的判据：`echo "Remove-Item -Recurse $env:DSH_HOME"` 里 `echo` 占**命令位置**（删除动词只出现在 `echo` 的**参数**里，不是命令位置），`rm -rf ./dist` / `Remove-Item ./build` 无 home 目标 —— **均不触发**；`write`/`edit`/`pty_send` 正文结构上永不 arm。⚠ **token 口径**：本面读的是 `shellWords` 产出的 token，而该分词器（与 ⚠ 门共用）会**丢掉未加引号的 `$`**（`shellWords` 明文行为）——未加引号的 `$env:DSH_HOME` 到达时是 `env:DSH_HOME`、`$HOME` 是 `HOME`，加引号的 `"$HOME\.dsh"` 才保留 `$`；故 predicates 同时接受 shell 拼写与其分词残留（实测：只按 shell 拼写匹配会漏掉**全部未加引号形态**，正是事故命令那条）。目标里的 `$env:TEMP` / `%TEMP%` 之类**故意不匹配**（那是**安全**目标，提醒它等于教模型忽略本提醒）——变量名按**整 token** 匹配（`DSH_HOME`/`HOME`/`USERPROFILE`），不是"任意 `$env:` 展开"（第一版正是后者，实测 `$env:TEMP` 会触发）。**声明不覆盖**：选项在前的命令位置、PTY 分片、脚本间接触发一律不触发——与 #79 declared-not-covered 同口径，**不为它长模糊匹配** |
| **#49 风格偏好层**（`STYLE_PREFERENCE`） | —（**零新判定面**：偏好层不是 tool/call 面，其提醒**复用** `RETRO_TRIGGER.batchDeclare` 的文本关键词面——首次触发 = 首次建批，Q5 拍板零新钩子；偏好文件在 `<DSH_HOME>` 仓外，本插件**从不读也从不写**它，只把契约写进批宣告注入） | 声明元素两枚：`tiers` = 恰好两档 `保守`/`标准`（**常量侧封闭**——改 `tiers` 数组加/减档 V37b 即红；**载体侧加未知第三档 declare not covered**，自由文本不可负向枚举，D16b 判据 ⇒ 交 code review）、`file` = `<DSH_HOME>/batch-style-preference.md`（**值不入库**；形状唯一事实源在 `docs/batch-state.md`「风格偏好层」）。两档都**不含 push**（push 预授权属 L3 门模型改造：决策 #51 已拍板、实现 #135）；偏好只改**确认时机**、不改动作性质（out-of-batch 关票仍是外部动作 D21）。写入权 human 独占：agent 只可代笔 human **逐字认可**的那一版，落盘后**回显全文 + 绝对路径、此后只读**。**登记写权同样在 human**：批外票清单由 human 批宣告时拍板登记（或事后显式追加），agent 不得自行登记——自行登记的票没有授权依据（进 digest `⚠` 段）。档名与例外（`加:`/`减:` 每条带一行理由与日期）由 agent 读写文件时遵守，enforcer 侧无第二份清单——本行只锚声明元素与契约句（V37c 多载体钉住） |
| **#135 门打标 + 票面类双层前置**（`GATE_AUTHORIZATION` / `ticketFacePrecheck()`） | —（**零新判定面**：打标是声明式表的静态属性，不是 tool/call 判定；双层前置是**会话决策的纯函数**，不读文件、不拦截——本插件 reminder-only 边界不变。⚠ 门对票面类动作照旧触发，预授权只改**确认时机**：先做后报进 digest，还是事前等 human） | 打标表 = `GATE_AUTHORIZATION`，每门恰好一标（pre-authorized 封闭于 `git push` 非 force / `gh issue create` / `gh pr create` 三门，条件随标；destructive 全 always-ask；`sandcastle`/`run-ticket` 成本不可撤回恒 always-ask），与本文档「Gate authorization」表由 V38 **双向**钉住。双层前置两条件（#51 Q9′）：①范围 = 目标票 ∈ 批成员 ∪ 已登记批外票清单（登记写权在 human）；②内容 = 正文过事前模式（`scripts/privacy-scan.mjs --text-file`，与仓扫同一份判据）exit 0；`close`/改标不写正文只判①；`bodyScanExit` **fail-closed**——非 0 即不满足（没跑 = 没证据），未核不得当已核。声明残留风险：内容干净 ≠ 无副作用（watchers 邮件不可撤回）、扫描器只抓已知形态（digest 兜底） |
| **#135 越界三步止损**（`OVERREACH_STOPGAP` / `isOverreach()` / `checkpointLine()`） | —（**零新判定面**：越界判据是**三授权基座的并集成员判定**——动作不落在「routine 白名单」∪「批内预授权四列」∪「风格档 + 例外清单」并集内 = 越界；纯函数，无文件读取、无会话状态） | 越界 = **收回授权，不是回滚结果**（#51 Q2=A，契约字段 `revert: false`）。三步：①**STOP** 停开票停 push；②**DEGRADE** 本会话剩余按 `保守` 档跑（改档必须 human 动手）；③**CHECKPOINT** WIP 落盘（分支 + batch-state checkpoint 行记 sha，`checkpointLine()`）+ digest **首条** `⚠`（`digestFirst: true`，越界动作在 `⚠ 无授权依据的动作` 段置顶）。已做动作保留待 human 裁决，**不自动 revert**——revert 本身是一次写操作，判定依据还是同一个刚误判的识别力。三步逐条断言 = V40；载体 = docs/batch-state.md「越界三步止损」+ batch 组件 digest 条 |
| `write` / `edit` / `str_replace_editor` / `pty_send` / `pty_open` / `run_code` / 其它工作区工具面 | — | **显式不覆盖**：带正文、分片写入或**程序正文**的参数永不命中，不用模糊匹配弥补（PTC 下经 SDK 的嵌套调用是真实 `tool/call`，仍按该调用的动作字段照常判定） |

Which flag values are executed is **declared** (`EXEC_FLAGS`: shell `-c`,
`psql -c`, `mysql -e`), not guessed: `echo -e` (escapes), `psql -e` (echo
queries) and `git commit -m` are absent because their values are text. Misses
that cannot be judged structurally stay uncovered **on purpose**, and the list is
declared rather than silent: positional SQL (`sqlite3 db "delete from …"`),
**option-laden command positions** — only `argv[0]`/`argv[1]`-style positions are
judged, so `docker compose -f prod.yml down -v`, `git -c k=v reset --hard`,
`gh --repo o/r issue create`, `git -C <dir> push` and `npm --prefix <dir> publish`
do not match (the flags are not modelled), executed-payload nesting past 2
levels, PTY fragment writes, and script/`xargs`-mediated pushes. The ticket
lifecycle nudges share these declared limits (they ride the same judgement), and
add their own: the `gh api` face needs the declared method flag and payload flag,
so a stdin body (`gh api … --input -`), another method or another payload key
does not arm it, and neither does an endpoint that sits directly after an
undeclared flag (that token may be the flag's value, e.g. `--hostname`). The fact
probe
that backstops those is #71's concern; this plugin does not grow a fuzzy matcher
to cover them.

> This table is asserted against `DEFAULT_GATES` by `tests/verify-enforcer.mjs` V17
> (bidirectional): add a gate in one place only and the suite goes red. Write each
> gate in full — a shorthand like `set_plugin` alone is not a gate name.
> V18 pins the false positives (#79 negatives), V19 the declared reach
> (executed payload / invocation target / wrapper / argv[0] normalization /
> attached punctuation), V20 that every declared gate is still reachable from a
> canonical invocation (no silently dead gate).
> V21 pins the ticket-lifecycle nudge false positives (#82 negatives: write/edit
> body, `echo`, commit message, `--grep`, an API-shaped note in a file),
> V22 the declared reach of `TICKET_LIFECYCLE` (wrapper / separator / executed
> payload / the declared `gh api` face) plus the faces it does not cover,
> V23 that every declared lifecycle face — including the `gh api` one — is still
> reachable from a canonical invocation through the real hook seam, V23b that the
> arming really reads `TICKET_LIFECYCLE` (a runtime-added word run arms, removing
> it disarms), V23c that this 判定面 row documents every declared element (the
> doc↔code drift guard, same idea as V17), V24 that 「What it injects」and the
> per-row config block cover every entry of `INJECTIONS` — the same discipline
> covers #71's `RETRO_TRIGGER`, whose declared elements (`push.words` /
> `commit.words` / `batchDeclare.words` / `retroMarker` / `aggregatedMarker`)
> are written verbatim in the row above, so extending the guard to that
> declaration cannot drift.
> V32 pins #113's home-delete reach (the incident command + alias / quoted /
> `~`-form / wrapper / command-list / executed-payload), V33 the false positives
> the ticket outlaws (a quoted payload, a `write`/`edit`/`str_replace_editor`
> body, an ordinary clean-up of one's own output, and a **temp-directory**
> target — the safe form, flagging which would train the model to ignore the
> reminder), V33b the reminder's content contract (the read-only-variable trap,
> the `$tmpHome` naming rule, the `scripts/with-temp-home.mjs` pointer, the
> own-created-path rule), V33c the target VOCABULARY matrix (every declared home
> spelling fires; `$env:TEMP` / `%TEMP%` and other temp spellings never do — the
> unit-level pin for the deliberate temp exclusion, which the real-command
> negatives alone did not catch), V34 that the arming really reads
> `HOME_DELETE_TRIGGER`
> (a runtime-added verb arms, removing it disarms), V34b that every declared
> verb **and** target is reachable from a canonical invocation (a dead verb is
> lost coverage, not a tightening — the V20 discipline), and V34c that this row
> documents every declared element. V35 pins #121's commit-armed landing: the
> positive (a real commit lands), the text-layer negatives, the declared reach,
> the declared not-covered forms (`git -C/-c … commit` stay inert), the
> per-session existence guard over the repo's REAL 8-hex short token (a foreign
> token never suppresses), that a commit never takes the aggregation face, that
> commit + push in one delivery point fires the push face once and the commit landing
> on the NEXT delivery point (the arm is not swallowed), and that all five carriers
> (enforcer doc / batch-state / body / CONTEXT D49 / ADR-0002) name the face and
> write the landing-only + per-session contract. V36 pins #155's goal-sync
> checkpoint: the positive (a pause / waiting-on-human declaration fires the
> one-shot GOAL STATE CHECK reminder), the content contract (same-turn sync,
> honest rejection report with the goal NOT-synced, no same-shaped retry,
> complete ≠ unfinished), the consume-once behaviour, the declared reach (the
> batch-close superset and the English waiting phrases hit the same arming),
> and the negative (ordinary
> progress text stays silent).
> V37 pins #49's style-preference layer: the batch-declaration reminder
> carries the preference contract on the RENDERED text, judged INSIDE the
> delivered reminder text only (two tiers 保守/标准, both excluding push,
> human-write-only with the verbatim-transcribe + echo-back-then-read-only
> discipline, registration as the human's call, ask-once at the first batch
> declaration — a drifted sentence inside the reminder reddens even though
> the body carries similar wording). The tier enumeration is closed on the
> CONSTANT: editing `STYLE_PREFERENCE.tiers` — a tier added or dropped —
> reddens V37b (measured). Carrier texts are pinned for PRESENCE only (both
> tier names, the whole paragraph, the registration rule); an UNKNOWN third
> tier name added to a carrier is DECLARED NOT COVERED — free text cannot be
> negatively enumerated (D16b), that side is code review's. The 判定面 row
> above documents every declared element (the V23c/V34c discipline), and
> every carrier that states the contract — the body's `@@ batch-mode`,
> `docs/batch-state.md`「风格偏好层」, this doc, and CONTEXT D53 — stays
> aligned (the V35h discipline). V37d pins the wrap
> digest format (#49 Q6) in the body: the fixed line
> `自主 <动作> · #<票号> · commit <sha> · 证据: <命令> → exit <code> · <输出路径>`,
> the in-batch pointer rule (Progress rows already carry the three elements),
> the `未验证` escalation, the separate `⚠ 无授权依据的动作` section, and the
> #135/#163 downstream seams (distinct readings, no collision).

### Per-project override: `workflow-gates.yml`

Place it in the session's working directory (root of the project):

```yaml
# workflow-gates.yml — replaces the default list entirely.
# Set includeDefault: true in the plugin config to merge instead.
external:
  - "git push"
  - "my-publish-script.sh"
destructive:
  - "docker-dev.sh reset"     # project-specific reset/cold-start
  - "rm -rf"
```

Project items go through the **same structured judgement** as the defaults (判定面
above) — a project gate reaches a command position or an invocation target, never
free text.

### Per-row config

```yaml
config:
  scope: all                     # inject everywhere (default: only where the marker appears)
  marker: ask-matt               # the marker string that scopes injection (default)
  baseline: true                 # the static baseline section in the system prompt (default true)
  grillContract: true            # GRILL QUESTION CONTRACT in grill/triage sessions (default true; once per turn since #202)
  grillContractEveryStep: false  # #202 escape hatch: re-push the contract on EVERY step of a turn (default false)
  contextEvidence: true          # measured context line on a fold-in / capacity claim (default true)
  contextEvidenceThreshold: 0.7  # #202: only emit that line once used/contextWindow >= this ratio (default 0.7)
  ticketClosedCheck: true        # fresh-subagent spot check after a ticket close (default true)
  ticketCreatedCheck: true       # ONE ISSUE PER SESSION after a ticket create (default true)
  batchCloseCheck: true          # AUTO-HANDOFF nudge on a batch close-out (default true)
  retroTriggerCheck: true        # #71/#121: per-ticket 落盘 (real push OR commit) / batch-end aggregation (push only) (default true)
  batchDeclareCheck: true        # #71: batch-state.md initialization on a batch declaration (default true)
  homeDeleteCheck: true          # #113: home-delete candidate warning after a delete-verb + home-target call (default true)
  goalSyncCheck: true            # #155: goal/task-list sync check after a pause / waiting-on-human / close-out declaration (default true)
  gatesFile: workflow-gates.yml  # project file name/path (default)
  includeDefault: false          # merge project file with the default list
  extraExternal: ["./release.sh"]
  extraDestructive: ["npm run reset"]
  dropExternal: ["npm publish"]
  dropDestructive: ["truncate table"]
```

> The 「What it injects」 list above and this block are asserted against
> `INJECTIONS` by `tests/verify-enforcer.mjs` V24 — a new injection or knob that
> nobody documents goes red, the same doc↔code discipline as V17/V23c.

提醒通道本身由 `tests/` 下的三条守卫钉住（快集唯一入口在 `scripts/`）：
`verify-prompt-stability.mjs`（不进系统提示词 + 逐字节稳定）、
`workflow-enforcer-grill-contract.mjs`（契约每 turn 一次 / `grillContractEveryStep` 逃生口）、
`verify-enforcer-noise.mjs`（`contextEvidenceThreshold` 阈值 / 关闭 / 不可测量不出声）。

## Notes

- Depends on the `yaml` package resolvable from the plugin (user-owned dir,
  e.g. `~/.dsh/node_modules`): `npm install --prefix ~/.dsh yaml`.
- Hooks: `session/event` (arming: `tool/call` + the text-layer observations),
  `tools/post-execute` (primary delivery — the note rides the arming call's own
  result), `agent/pre-step` (fallback delivery for text-triggered reminders and
  the sticky grill contract), and `system-prompt/assemble` (the ONE static
  `workflow:gates` section + the scope probe that records the marker verdict).
  The delivery semantics live in `lib/prompt-notes.mjs` (`createNoteQueue` /
  `installNoteDelivery`) ONCE and are shared with lang-enforcer. A filter bug
  degrades to no-reminder, never breaks a request. The text-layer arming face
  (the batch declaration #71 and the goal-sync checkpoint #155 join
  `foldIntent` / `batchClose` there) is the only possible face for declarations,
  and it never decides a push (see 判定面).
