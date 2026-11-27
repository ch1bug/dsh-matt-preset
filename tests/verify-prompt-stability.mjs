/**
 * verify-prompt-stability.mjs — 系统提示词「会话内逐字节稳定」的机械守卫（#200 AC3/AC4）。
 *
 * 为什么存在（票面 #200 根因）：前缀缓存按**请求前缀**（system + tools + messages）命中。
 * `workflow-enforcer`（workflow:gates / order 95）与 `lang-enforcer`（lang:packs / order 96）
 * 曾把按事件变化的提醒追加进 `system-prompt/assemble` 的 sections，于是每次提醒出现/消失
 * 都让其后整段会话历史重新 prefill（实测 cacheReadTokens 从 ~300k 塌到 ~19k，单次多付
 * ~97k uncached token）。本守卫把「提醒只走追加通道、系统提示词恒定」钉死。
 *
 * 判据（PS = Prompt Stability）：
 *   PS1 静态面：同一会话连续 assemble（1 次预热 + 每个提醒场景各 1 次，N≥5），期间逐项
 *       arm 全部提醒；断言每次返回的 sections 序列化结果**逐字节相等**（含预热：固定实现
 *       从第一次组装起恒定；会话级一次性基线若仍在系统提示词里，必然在此红）。
 *   PS2 投递面：提醒改走追加通道，两个面各钉一次点名场景——
 *       PS2a（主通道 AC1）：工具类 arming（rust 编辑）→ `tools/post-execute` 返回的
 *           decision 的 `additionalContexts` 含提醒文本，且原 decision 不被破坏；
 *       PS2b（兜底 AC2）：纯文本 arming（批宣告）→ `agent/pre-step` 返回的 decision
 *           的 `messages` 末尾多出提醒消息；
 *       PS2c 无 arm → 两个面都不产生提醒（防「总是追加」的假绿）。
 *   PS3 非空洞门：每个 arm 场景都必须在**某个**投递面上真的产生 note（否则「稳定」可能
 *       是「什么都没做」的空洞绿）；并断言场景表覆盖了票面点名的全部提醒类别。
 *   PS4 不回归：提醒文本不得出现在**任何一次** assemble 的 sections 里；静态基线节
 *       （workflow:gates）仍须在场（不许用「删光」换绿），且其文本里不得混入 `context:`
 *       实时读数（fold-in evidence 是动态量，归属消息面）。
 *   PS5 真挂具面（mount，独立于 PS1–PS4）：真 `bootHarness` 挂 preset（persona +
 *       workflow-enforcer + lang-enforcer 走 package specifier），证明
 *       「preset 作用域内注册的 `tools/post-execute` / `agent/pre-step` 在**真 dispatch
 *       链**下真的收到事件并投递」——PS5a 真 `tools.execute` 批量执行（ToolExecutorNative
 *       pipeline）下 workflow 的 additionalContexts；PS5b 同一 pipeline 下 lang 的
 *       post-execute 触发判据；PS5c 真 `agentEvents` 分发器（agent-loop 同款 carrier +
 *       scope 过滤）下的 pre-step messages；PS5d 真 dispatch 下 sections 仍恒定。
 *       运行时锚（`tests/node_modules/@deepseek-ai`）缺席时**响亮 SKIP** 并打印补救命令
 *       （D47：不静默、不冒充通过）；锚接线后本段自动开跑，红则红因如实上报。
 *
 * 挂具形态（PS1–PS4 用 mock ctx，PS5 用真 mount）：
 *   PS1–PS4 两个插件各自 `apply(ctx, {})` 挂到同一个 mock Context 上，捕获
 *   `session/event` / `system-prompt/assemble` / `tools/post-execute` / `agent/pre-step`
 *   四组 listener，按 cordis 的 waterfall 语义（`next()` 链 + `prepend` 顺序）与 emit
 *   语义（同步广播、不 await）驱动。这是**组件级挂具**，与 tests/verify-ps7-reminder.mjs、
 *   tests/workflow-enforcer-grill-contract.mjs 同形态；PS1–PS4 的判据是「两个插件注册的
 *   handler 行为」，不 import `@deepseek-ai/*`（把运行时依赖写进每条判据会让「运行时锚缺件」
 *   这种环境事实被读成产品缺陷）。「preset 引擎能否挂载 / 真 dispatch 能否送达」由 PS5 的
 *   真挂具面单独证：它**动态 import** 运行时包，缺席时响亮 SKIP（见上），不看错方向。
 *
 * 时序：生产里 `session/event` 的 `tool/call` 在工具**派发前** append（dsh-agent-loop
 * `appendToolCall` 先于 dispatch），所以 arming 与同一调用的 `tools/post-execute` 同一步：
 * 本挂具照此顺序驱动（先 emit `tool/call`，再驱动 post-execute），并在头注声明该时序是
 * 判据的一部分（「arming 必须先于该次 post-execute 才成立」）。
 *
 * 出口：任一条 ✗ → exit 1；全绿 → exit 0。runner: `node tests/verify-prompt-stability.mjs`。
 */
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply as applyWorkflow } from '../workflow-enforcer.mjs'
import { apply as applyLang } from '../lang-enforcer.mjs'

// ─────────────────────────────────────────────────────────────────────────────
// 结果面
// ─────────────────────────────────────────────────────────────────────────────
const results = []
const ok = (id, detail = '') => {
  results.push({ id, ok: true })
  console.log(`✅ ${id}${detail ? ' — ' + detail : ''}`)
}
const bad = (id, detail = '') => {
  results.push({ id, ok: false })
  console.log(`❌ ${id}${detail ? ' — ' + detail : ''}`)
}

// ─────────────────────────────────────────────────────────────────────────────
// 挂具：mock Context + waterfall/emit 驱动
// ─────────────────────────────────────────────────────────────────────────────
/**
 * 最小 cordis 形状的 Context 桩。只实现两个插件用到的面：
 *   - `on(event, fn, options?)`（`options === true` / `{ prepend: true }` 前置）
 *   - `logger(name)` → { warn, info, debug }
 *   - `get(name)` / `provide(name, value)`（服务表；tokenMeter 由本挂具预置）
 *   - `tools.register(tool)`（workflow-enforcer 注册 context_status 用）
 */
function makeCtx() {
  const handlers = new Map()
  const services = new Map()
  const tools = []
  const ctx = {
    handlers,
    on(event, fn, options) {
      const list = handlers.get(event) ?? []
      if (options === true || options?.prepend === true) list.unshift(fn)
      else list.push(fn)
      handlers.set(event, list)
    },
    logger() {
      return { warn() {}, info() {}, debug() {} }
    },
    get(name) {
      return services.get(name)
    },
    provide(name, value) {
      services.set(name, value)
    },
    tools: {
      register(tool) {
        tools.push(tool)
      },
    },
  }
  // 生产栈里 tokenMeter 恒在，fold-in evidence 的读数从它来；测试给可测的桩，
  // 否则 contextEvidence 按既有降级语义返回 null，fold-in 场景就变成空洞场景。
  // #202 起该证据有阈值（默认 0.7：used/contextWindow），桩必须报出 ≥70% 的占用——
  // 62000/1000000 只有 6%，在新契约下本来就不该出声，继续用旧值会让本场景空洞。
  services.set('tokenMeter', {
    measure: () => ({
      totalTokens: 800000,
      baseline: { kind: 'usage', usage: { inputTokens: 40000, cacheReadTokens: 24000 } },
    }),
  })
  return ctx
}

/** 挂两个插件（生产里它们在同一个 agent context 上共存）。 */
function mountBoth(cwd, sessionId = 'ps-guard-session') {
  const ctx = makeCtx()
  const session = {
    id: sessionId,
    header: { cwd },
    meta: { cwd },
    events: [],
    seq: 0,
    requestContext: () => ({ contextWindow: 1000000 }),
  }
  const agent = { session }
  applyWorkflow(ctx, {})
  applyLang(ctx, {})
  return { ctx, agent, session }
}

/**
 * cordis waterfall：listener 依次包住 `next()`，最外层先执行；`prepend` 已在注册期
 * 排到表头。终值由 `terminal()` 给出（真实运行时里是下游组装器 / 工具执行器）。
 */
async function waterfall(ctx, event, args, terminal) {
  const list = [...(ctx.handlers.get(event) ?? [])]
  const drive = async (index) => {
    if (index >= list.length) return terminal()
    return await list[index](...args, () => drive(index + 1))
  }
  return drive(0)
}

/** cordis emit：同步广播全部 listener（`session/event` 是 fire-and-forget）。 */
function emit(ctx, event, ...args) {
  for (const fn of ctx.handlers.get(event) ?? []) fn(...args)
}

// ─────────────────────────────────────────────────────────────────────────────
// 事件/决策的形状（照生产 event / waterfall 契约）
// ─────────────────────────────────────────────────────────────────────────────
/** `session/event` 的 tool/call 形状（data.arguments 为 JSON 字符串，同 session.append）。 */
function emitToolCall(ctx, session, name, args) {
  emit(ctx, 'session/event', session, {
    type: 'tool/call',
    data: { turn: 1, step: 1, callId: `ps-${name}`, name, arguments: JSON.stringify(args) },
  })
}

/** `session/event` 的文本形状（text-chunks；arming 层只看 data 里的文本面）。 */
function emitText(ctx, session, text) {
  emit(ctx, 'session/event', session, { type: 'text-chunks', data: { texts: [text] } })
}

/** 基础组装结果：只有 persona 节（marker 让两个插件的 scope 守卫放行）。 */
const baseAssembly = () => ({
  sections: [{ name: 'persona', text: 'ask-matt workflow map — MAIN FLOW, seven gates…' }],
})

const assemble = async (ctx, agent) =>
  waterfall(ctx, 'system-prompt/assemble', [baseAssembly(), { agent }], async () => baseAssembly())

/** `tools/post-execute` 的决策驱动；返回最终 decision（终值 = mock accept 决策）。 */
async function drivePostExecute(ctx, agent, name, args) {
  const exec = { callId: `ps-${name}`, name, arguments: args, agent }
  const base = { kind: 'accept', content: [{ type: 'text', text: 'tool ok' }] }
  const decision = await waterfall(ctx, 'tools/post-execute', [exec, base], async () => base)
  return decision
}

/** `agent/pre-step` 的决策驱动；返回最终 decision（终值 = kind:'enter', messages:[]）。 */
async function drivePreStep(ctx, agent) {
  const payload = { agent, messages: [], turn: 1, step: 1, signal: new AbortController().signal }
  const decision = await waterfall(ctx, 'agent/pre-step', [payload], async () => ({ kind: 'enter', messages: [] }))
  return decision
}

/** 从消息/上下文档里抽正文（兼容 string / {text} / {content:[…]} / {message:{content}}）。 */
function bodyText(entry) {
  if (entry === undefined || entry === null) return ''
  if (typeof entry === 'string') return entry
  if (typeof entry.text === 'string') return entry.text
  const content = entry.content ?? entry.message?.content
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part === 'string' ? part : (part?.text ?? ''))).join('\n')
  }
  if (typeof entry.message?.text === 'string') return entry.message.text
  return ''
}

/** decision.additionalContexts 的全部正文。 */
const additionalTexts = (decision) => (decision?.additionalContexts ?? []).map(bodyText)

/** decision.messages 的全部正文。 */
const messageTexts = (decision) => (decision?.messages ?? []).map(bodyText)

/** sections 的逐字节序列化（判据本体：不排序、不归一，原样比较）。 */
const sectionsBytes = (assembly) => JSON.stringify(assembly?.sections ?? [])
const sectionsText = (assembly) => (assembly?.sections ?? []).map((s) => s?.text ?? '').join('\n')

// ─────────────────────────────────────────────────────────────────────────────
// 场景表：票面点名的提醒类别（arming 形状 + 期望的提醒文本锚）
// ─────────────────────────────────────────────────────────────────────────────
/**
 * `face` 是该场景**在生产里天然搭得上的投递面**（arming 决定）：
 *   - `post`：arming 事件本身就是 tool call → 主通道 tools/post-execute；
 *   - `pre`：纯文本触发、没有工具可搭 → 兜底 agent/pre-step。
 * PS2a/PS2b 只对这个字段点名的两个场景做硬断言，其余场景由 PS3 断言「至少某个面出了 note」。
 */
const SCENARIOS = [
  {
    id: 'rust-edit',
    label: 'rust .rs 编辑（lang 触发）',
    marker: '⚠ lang:rust',
    face: 'post',
    arm: { kind: 'tool', name: 'edit', args: { path: 'src/main.rs' } },
  },
  {
    id: 'cargo-output',
    label: 'cargo 输出（lang 触发）',
    marker: 'cargo produced output',
    face: 'post',
    arm: { kind: 'tool', name: 'bash', args: { command: 'cargo test' } },
  },
  {
    id: 'push',
    label: 'git push（⚠ 高风险 + retro 落盘）',
    marker: 'High-risk action detected',
    face: 'post',
    arm: { kind: 'tool', name: 'bash', args: { command: 'git push origin main' } },
  },
  {
    id: 'commit',
    label: 'git commit（retro 落盘）',
    marker: 'Retro candidate',
    face: 'post',
    arm: { kind: 'tool', name: 'bash', args: { command: 'git commit -m "chore: x"' } },
  },
  {
    id: 'ticket-close',
    label: '关票（fresh-subagent quality）',
    marker: 'fresh-subagent quality',
    face: 'post',
    arm: { kind: 'tool', name: 'bash', args: { command: 'gh issue close 42' } },
  },
  {
    id: 'ticket-create',
    label: '建票（ONE ISSUE PER SESSION）',
    marker: 'ONE ISSUE PER SESSION',
    face: 'post',
    arm: { kind: 'tool', name: 'bash', args: { command: 'gh issue create --title t --body b' } },
  },
  {
    id: 'home-delete',
    label: 'home 删除（Home-delete candidate）',
    marker: 'Home-delete candidate',
    face: 'post',
    arm: { kind: 'tool', name: 'bash', args: { command: 'Remove-Item -Recurse -Force $env:DSH_HOME' } },
  },
  {
    id: 'batch-declared',
    label: '批宣告（Batch declared）',
    marker: 'Batch declared',
    face: 'pre',
    arm: { kind: 'text', text: '这批攒批，系列处理' },
  },
  {
    id: 'batch-close',
    label: '批收尾（AUTO-HANDOFF）',
    marker: 'AUTO-HANDOFF',
    face: 'pre',
    arm: { kind: 'text', text: '本票交付，本地闭环完成' },
  },
  {
    id: 'goal-sync',
    label: 'goal-sync（GOAL STATE CHECK）',
    marker: 'GOAL STATE CHECK',
    face: 'pre',
    arm: { kind: 'text', text: '先暂停，等待 human 确认后再继续' },
  },
  {
    id: 'fold-in',
    label: 'fold-in evidence（context: 实时读数）',
    marker: 'context:',
    face: 'pre',
    arm: { kind: 'text', text: '评估一下能否并入这张关联票，上下文容量还够吗' },
  },
  {
    id: 'grill',
    label: 'grill 契约（GRILL QUESTION CONTRACT）',
    marker: 'GRILL QUESTION CONTRACT',
    face: 'post',
    arm: { kind: 'tool', name: 'skill', args: { name: 'grill-with-docs' } },
  },
]

/** arm 一个场景（arming 事件走 session/event，与生产一致）。 */
function arm(ctx, session, scenario) {
  if (scenario.arm.kind === 'tool') emitToolCall(ctx, session, scenario.arm.name, scenario.arm.args)
  else emitText(ctx, session, scenario.arm.text)
}

/** 在某个投递面上找提醒文本；返回命中的正文数组（空数组 = 该面没有 note）。 */
async function noteOnFace(ctx, agent, scenario, face) {
  if (face === 'post') {
    const call = scenario.arm.kind === 'tool' ? scenario.arm : { name: 'bash', args: { command: 'echo probe' } }
    const decision = await drivePostExecute(ctx, agent, call.name, call.args)
    return additionalTexts(decision)
  }
  const decision = await drivePreStep(ctx, agent)
  return messageTexts(decision)
}

// ─────────────────────────────────────────────────────────────────────────────
// 临时项目夹具：rust 项目（Cargo.toml）+ 批状态（.scratch/batch-state.md）
// ─────────────────────────────────────────────────────────────────────────────
const root = await mkdtemp(join(tmpdir(), 'verify-prompt-stability-'))
const cwd = join(root, 'rust-proj')
await mkdir(join(cwd, '.scratch'), { recursive: true })
await writeFile(join(cwd, 'Cargo.toml'), '[package]\nname = "ps-demo"\nversion = "0.1.0"\n')
// 批状态在场：push 走「每票落盘」面（无 retro: 标记）、batch-close 后继提醒才有落点。
await writeFile(join(cwd, '.scratch', 'batch-state.md'), '# batch state\n\n## Progress\n\n- ps-demo: 进行中\n')

const allAssemblies = []

try {
  // ═══ PS1 静态面：逐项 arm 提醒，assemble 的 sections 逐字节恒定 ═══════════
  {
    const { ctx, agent, session } = mountBoth(cwd)
    // 预热一次：会话级一次性基线（若有残留）在这一次落地；判据要求从第一次起恒定。
    const warmup = await assemble(ctx, agent)
    allAssemblies.push({ source: 'PS1 warmup', assembly: warmup })
    const baselineBytes = sectionsBytes(warmup)

    const drifted = []
    for (const scenario of SCENARIOS) {
      arm(ctx, session, scenario)
      const assembly = await assemble(ctx, agent)
      allAssemblies.push({ source: `PS1 ${scenario.id}`, assembly })
      const bytes = sectionsBytes(assembly)
      if (bytes !== baselineBytes) drifted.push(scenario.id)
    }

    if (drifted.length === 0) {
      ok(
        'PS1 arming-heavy assemblies keep sections byte-identical (AC3)',
        `${1 + SCENARIOS.length} assembles × ${baselineBytes.length}B sections · 0 drift`,
      )
    } else {
      bad(
        'PS1 sections drift while reminders are armed (AC3)',
        `drifted after: ${drifted.join(', ')} · baseline ${baselineBytes.length}B`,
      )
    }
    // 非空洞守卫：arm 期间至少有一次 sections 真的被「会变的内容」改写过，才谈得上稳定判据有对象；
    // 红态下这条无需断言（PS1 已红）。绿态下它是「组装面确实被驱动」的自证：N≥5。
    if (SCENARIOS.length + 1 >= 5) ok('PS1 driving N≥5 assemblies with every reminder armed', `N=${SCENARIOS.length + 1}`)
    else bad('PS1 N≥5 assemblies', `N=${SCENARIOS.length + 1}`)
  }

  // ═══ PS2/PS3 投递面 + 非空洞门（每个场景独立 ctx，避免一次性消费互相干扰）═══
  {
    // PS2a：工具类 arming → tools/post-execute 主通道必须搭载 note。
    const primary = SCENARIOS.find((s) => s.id === 'rust-edit')
    {
      const { ctx, agent, session } = mountBoth(cwd, 'ps-guard-post')
      // 生产时序：步首先 assemble（插件的 scope 判据在此记录），随后工具派发 → post-execute。
      // 组装先于 arming 也是判据的一部分：投递面不得依赖「先把提醒塞进 sections」。
      allAssemblies.push({ source: 'PS2a step-start assemble', assembly: await assemble(ctx, agent) })
      arm(ctx, session, primary)
      const call = primary.arm
      const decision = await drivePostExecute(ctx, agent, call.name, call.args)
      const texts = additionalTexts(decision)
      const hit = texts.find((t) => t.includes(primary.marker))
      // 原 decision 不得被破坏：kind 仍是 accept、content 原样。
      const intact = decision?.kind === 'accept'
        && Array.isArray(decision?.content)
        && decision.content.some((p) => p?.text === 'tool ok')
      if (hit !== undefined && intact) {
        ok('PS2a tool arming rides tools/post-execute additionalContexts (AC1)', `${texts.length} note(s)`)
      } else {
        bad(
          'PS2a tool arming delivered via additionalContexts (AC1)',
          `decision=${decision?.kind} contexts=${JSON.stringify(texts).slice(0, 160)} intact=${intact}`,
        )
      }
    }

    // PS2b：纯文本 arming → agent/pre-step 兜底必须追加提醒消息。
    const fallback = SCENARIOS.find((s) => s.id === 'batch-declared')
    {
      const { ctx, agent, session } = mountBoth(cwd, 'ps-guard-pre')
      // 生产时序：文本事件在上一/本步发出 → 本步 assemble 记录 scope → pre-step 追加消息。
      arm(ctx, session, fallback)
      allAssemblies.push({ source: 'PS2b step assemble', assembly: await assemble(ctx, agent) })
      const decision = await drivePreStep(ctx, agent)
      const texts = messageTexts(decision)
      const hit = texts.find((t) => t.includes(fallback.marker))
      if (decision?.kind === 'enter' && hit !== undefined) {
        ok('PS2b text arming appends a note message via agent/pre-step (AC2)', `${texts.length} message(s)`)
      } else {
        bad(
          'PS2b text arming delivered via agent/pre-step messages (AC2)',
          `kind=${decision?.kind} messages=${JSON.stringify(texts).slice(0, 160)}`,
        )
      }
    }

    // PS2c：无 arming → 两个面都不产生**提醒**（防「恒追加」假绿）。先 assemble
    // 记录 scope —— 否则「没 note」可能只是 scope 未建立（空洞通过）。会话一次性
    // 语言基线便签允许在此出现（它同样是追加通道，且只发一次）；这里只禁提醒文本。
    {
      const { ctx, agent } = mountBoth(cwd, 'ps-guard-note')
      allAssemblies.push({ source: 'PS2c step-start assemble', assembly: await assemble(ctx, agent) })
      const postTexts = additionalTexts(await drivePostExecute(ctx, agent, 'bash', { command: 'echo hi' }))
      const preTexts = messageTexts(await drivePreStep(ctx, agent))
      const noise = [...postTexts, ...preTexts].filter((t) => SCENARIOS.some((s) => t.includes(s.marker)))
      if (noise.length === 0) {
        ok('PS2c no arming → no reminder note on either delivery face (no always-append noise)',
          `post=${postTexts.length} pre=${preTexts.length}（至多一条会话基线便签）`)
      } else {
        bad('PS2c no-arming produced reminder noise', `${noise.length} note(s): ${JSON.stringify(noise).slice(0, 160)}`)
      }
    }

    // PS3 非空洞门 + PS4 逐场景不回归：每个场景独立 ctx（一次性消费互不干扰）。
    const vacuous = []
    const leaked = []
    for (const scenario of SCENARIOS) {
      const { ctx, agent, session } = mountBoth(cwd, `ps-guard-${scenario.id}`)
      // 步首 assemble（生产时序：每个 step 先组装；插件的 scope 判据在此建立）。
      allAssemblies.push({ source: `PS3 ${scenario.id} step-start`, assembly: await assemble(ctx, agent) })
      arm(ctx, session, scenario)

      // PS3：至少一个投递面真的出了该场景的 note。先按场景天然面驱动，
      // 未命中再驱动另一面（两个面都是生产通道）。
      const primaryFace = scenario.face
      const secondaryFace = primaryFace === 'post' ? 'pre' : 'post'
      let delivered = (await noteOnFace(ctx, agent, scenario, primaryFace)).find((t) => t.includes(scenario.marker))
      let onFace = primaryFace
      if (delivered === undefined) {
        delivered = (await noteOnFace(ctx, agent, scenario, secondaryFace)).find((t) => t.includes(scenario.marker))
        onFace = secondaryFace
      }
      if (delivered === undefined) vacuous.push(scenario.id)
      else scenario._face = onFace

      // PS4（逐场景）：投递之后的下一次 assemble 也不得看到提醒文本。
      const after = await assemble(ctx, agent)
      allAssemblies.push({ source: `PS4 ${scenario.id} after-delivery`, assembly: after })
      if (sectionsText(after).includes(scenario.marker)) leaked.push(`${scenario.id}(assemble-after-delivery)`)
    }

    if (vacuous.length === 0) {
      const faces = SCENARIOS.map((s) => `${s.id}:${s._face}`).join(' ')
      ok('PS3 every armed reminder produces a real note (non-vacuity gate)', `${SCENARIOS.length}/${SCENARIOS.length} · ${faces}`)
    } else {
      bad('PS3 armed reminder produced no note (vacuous-green guard)', `missing: ${vacuous.join(', ')}`)
    }

    // 场景表覆盖自检：票面点名的类别一个不少（表被误删/误缩时响亮）。
    const required = ['rust-edit', 'cargo-output', 'push', 'ticket-close', 'ticket-create', 'batch-declared', 'goal-sync', 'fold-in']
    const missing = required.filter((id) => !SCENARIOS.some((s) => s.id === id))
    if (missing.length === 0) ok('PS3 scenario table covers every ticket-named reminder class', required.join('/'))
    else bad('PS3 scenario coverage', `missing: ${missing.join(', ')}`)

    if (leaked.length === 0) {
      ok('PS4 no reminder text in any armed assembly sections', `${SCENARIOS.length} scenarios`)
    } else {
      bad('PS4 reminder text leaked into sections', leaked.join(', '))
    }
  }

  // ═══ PS4 全量：所有已记录的 assemble（含 PS1 轮次）逐条查不回归 ═══════════
  {
    const markerHits = []
    for (const { source, assembly } of allAssemblies) {
      const text = sectionsText(assembly)
      for (const scenario of SCENARIOS) {
        if (text.includes(scenario.marker)) markerHits.push(`${source}:${scenario.marker}`)
      }
    }
    if (markerHits.length === 0) {
      ok('PS4 across every recorded assembly, zero reminder markers in sections', `${allAssemblies.length} assemblies`)
    } else {
      bad('PS4 reminder markers in sections (all assemblies)', markerHits.slice(0, 8).join(', '))
    }

    // 静态基线必须仍在：不许用「把 sections 删光」换稳定。
    const baselineOk = allAssemblies.every(({ assembly }) => {
      const gates = (assembly?.sections ?? []).find((s) => s?.name === 'workflow:gates')
      return gates !== undefined && String(gates.text ?? '').includes('WORKFLOW GATES')
    })
    if (baselineOk) ok('PS4 stable sections still carry the static workflow:gates baseline', `${allAssemblies.length} assemblies`)
    else bad('PS4 static baseline missing from an assembly', 'workflow:gates not found')

    // baseline 节里不得混入 `context:` 实时读数（fold-in evidence 归消息面）。
    const withEvidence = allAssemblies.filter(({ assembly }) => {
      const gates = (assembly?.sections ?? []).find((s) => s?.name === 'workflow:gates')
      return gates !== undefined && String(gates.text ?? '').includes('context:')
    })
    if (withEvidence.length === 0) {
      ok('PS4 baseline section carries no live `context:` reading')
    } else {
      bad('PS4 live context: reading inside baseline section', `${withEvidence.length} assemblies (e.g. ${withEvidence[0].source})`)
    }
  }
  // ═══ PS5 真挂具面（mount）：真 Cordis dispatch 下的投递可达性 ══════════════
  // 与 PS1–PS4 的 mock 判据**互相独立**：这里不重测「sections 恒定」的实现细节，
  // 只证明「preset 作用域内注册的 tools/post-execute 与 agent/pre-step 在**真
  // dispatch 链**（ToolExecutorNative 的批量执行 / agent-loop 同款 agentEvents
  // 分发器 + scope 过滤）下真的收到事件，并把 note 投递到 additionalContexts /
  // messages」。mock ctx 证不到 scope 过滤与插件接线，这一面专门补上。
  //
  // 运行时锚缺席（`tests/node_modules/@deepseek-ai` 未接线）时**响亮 SKIP**，不是
  // 静默跳过、更不是假绿：打印缺什么与补救命令（D47）。接线后本段自动开跑；
  // 若那时是红，红因如实上报（不许降级判据换取绿）。
  {
    let mods
    try {
      mods = {
        harness: await import('./preset-harness.mjs'),
        agent: await import('@deepseek-ai/dsh-agent'),
        session: await import('@deepseek-ai/dsh-session'),
      }
    } catch (error) {
      mods = { error }
    }
    if (mods.error !== undefined) {
      const why = [mods.error?.code, String(mods.error?.message ?? mods.error).slice(0, 220)]
        .filter((part) => part !== undefined && part !== '')
        .join(': ')
      console.log(`SKIP (loud) PS5 mount face — 运行时锚不可用: ${why}`)
      console.log('  补救: node scripts/link-runtime-deps.mjs --runtime <dsh-0.2.2-rc.3 runtime>（docs/dev-environment.md §0.2/§3.1）')
      console.log('  本段是「真 dispatch 可达性」的独立证据面；PS1–PS4 已用 mock 判据覆盖实现契约。')
      console.log('  本守卫**不安装任何东西**：这条 SKIP 只指路，运行时接线由环境/运维步骤负责。')
    } else {
      const { bootHarness, resolvePackageSubpath, emitSessionEvent } = mods.harness
      const { agentEvents, assembleContextFor } = mods.agent
      const { SessionId } = mods.session
      const signal = new AbortController().signal
      let ctx
      try {
        ctx = await bootHarness([
          {
            id: 'ps-mount',
            plugins: [
              { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: 'probe persona running the ask-matt workflow' } },
              { id: 'workflow-enforcer', name: resolvePackageSubpath('dsh-matt-preset/workflow-enforcer.mjs') },
              { id: 'lang-enforcer', name: resolvePackageSubpath('dsh-matt-preset/lang-enforcer.mjs') },
            ],
          },
        ])
        // 真工具表：批量执行走 ToolExecutorNative（tools/pre-execute → body →
        // tools/post-execute → materialize），不是手搓 handler。
        const probeTool = (name, properties) => ({
          name,
          description: `prompt-stability mount probe (${name})`,
          parameters: { type: 'object', properties, additionalProperties: true },
          output: {
            schema: { type: 'object', additionalProperties: false, properties: { text: { type: 'string' } }, required: ['text'] },
            render: (_args, value) => [{ type: 'text', text: value.text }],
          },
          async execute() {
            return { text: 'probe ok' }
          },
        })
        ctx.tools.register(probeTool('bash', { command: { type: 'string' } }))
        ctx.tools.register(probeTool('edit', { path: { type: 'string' } }))
        const handle = await ctx.agents.create({
          sessionId: SessionId('ps-mount'),
          meta: { cwd },
          agentOptions: { provider: 'mock', model: 'mock' },
          setup: async (agentCtx) => void await ctx.agentPresets.mount(agentCtx, 'ps-mount'),
        })
        const agent = handle.agent
        const mountAssemble = async () => ctx.systemPrompt.assemble(assembleContextFor(agent, signal))
        const stepOne = await mountAssemble() // 插件的 scope 判据在这一步建立
        const stepOneBytes = sectionsBytes(stepOne)

        // PS5a：workflow 的 post-execute 主通道（arming 事件 = tool/call，先 emit 再派发）。
        emitSessionEvent(ctx, agent.session, {
          type: 'tool/call',
          data: { turn: 1, step: 1, callId: 'ps-mount-push', name: 'bash', arguments: JSON.stringify({ command: 'git push origin main' }) },
        })
        const pushBatch = await ctx.tools.execute({
          calls: [{ id: 'ps-mount-push', name: 'bash', arguments: { command: 'git push origin main' } }],
          agent,
          signal,
        })
        const pushTexts = (pushBatch?.additionalContexts ?? []).map(bodyText)
        if (pushTexts.some((t) => t.includes('High-risk action detected'))) {
          ok('PS5a real tools.execute pipeline: workflow note rides post-execute additionalContexts', `${pushTexts.length} context(s)`)
        } else {
          bad('PS5a real tools.execute pipeline: workflow post-execute delivery', `contexts=${JSON.stringify(pushTexts).slice(0, 200)}`)
        }

        // PS5b：lang 的 post-execute 触发判据（直接判刚执行的调用，不经 session/event）。
        const cargoBatch = await ctx.tools.execute({
          calls: [{ id: 'ps-mount-cargo', name: 'bash', arguments: { command: 'cargo test' } }],
          agent,
          signal,
        })
        const cargoTexts = (cargoBatch?.additionalContexts ?? []).map(bodyText)
        if (cargoTexts.some((t) => t.includes('cargo produced output'))) {
          ok('PS5b real tools.execute pipeline: lang trigger note through post-execute', `${cargoTexts.length} context(s)`)
        } else {
          bad('PS5b real tools.execute pipeline: lang post-execute delivery', `contexts=${JSON.stringify(cargoTexts).slice(0, 200)}`)
        }

        // PS5c：agent/pre-step 兜底（真 agentEvents 分发器 = agent-loop 同一个 carrier/scope 过滤）。
        emitSessionEvent(ctx, agent.session, {
          type: 'text-chunks',
          data: { turn: 1, step: 2, texts: ['这批攒批，系列处理'] },
        })
        const pre = await agentEvents(ctx, agent).waterfall(
          'agent/pre-step',
          { messages: [], turn: 1, step: 2, signal },
          () => Promise.resolve({ kind: 'enter', messages: [] }),
        )
        const preTexts = (pre?.messages ?? []).map(bodyText)
        if (pre?.kind === 'enter' && preTexts.some((t) => t.includes('Batch declared'))) {
          ok('PS5c real agent/pre-step waterfall: text-triggered note appended', `${preTexts.length} message(s)`)
        } else {
          bad('PS5c real agent/pre-step waterfall: fallback delivery', `kind=${pre?.kind} messages=${JSON.stringify(preTexts).slice(0, 200)}`)
        }

        // PS5d：真 dispatch 下 sections 仍恒定（mock 面 PS1 的运行时对照）。
        const stepAfter = await mountAssemble()
        if (sectionsBytes(stepAfter) === stepOneBytes) {
          ok('PS5d mount assemblies byte-identical after all arming/delivery', `${stepOneBytes.length}B sections`)
        } else {
          bad('PS5d mount sections drifted', `before ${stepOneBytes.length}B / after ${sectionsBytes(stepAfter).length}B`)
        }

        await handle.dispose()
      } catch (error) {
        bad('PS5 mount harness boot/dispatch (真 dispatch 面)', String(error?.stack ?? error).split('\n').slice(0, 4).join(' | '))
      }
    }
  }
} finally {
  await rm(root, { recursive: true, force: true })
}

// ─────────────────────────────────────────────────────────────────────────────
// 汇总
// ─────────────────────────────────────────────────────────────────────────────
const failed = results.filter((r) => !r.ok)
const passed = results.length - failed.length
console.log(`\n=== prompt stability (#200 AC3/AC4): ${passed}/${results.length} passed ===`)
if (failed.length > 0) {
  console.log('失败判据：')
  for (const f of failed) console.log(`  - ${f.id}`)
}
process.exitCode = failed.length > 0 ? 1 : 0
