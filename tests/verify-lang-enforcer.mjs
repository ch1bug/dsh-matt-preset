/**
 * verify-lang-enforcer — lang-enforcer 验收（V1–V10），零 LLM 成本。
 *
 * #200 起观测面从「system-prompt 的 lang:packs 节」换成**投递面**：
 *   - 主通道 `tools/post-execute`：触发提醒拼进**该次工具结果**的
 *     `additionalContexts`（arming 事件本身就是 tool call，提醒跟着结果走）；
 *   - 兜底通道 `agent/pre-step`：会话基线作为 note 消息追加进本步 messages；
 *   - **反向判据（本票根因面）**：任何一次 assemble 返回的 sections 里都不得
 *     出现 lang 文本、也不得有 lang:packs 节——条件性节每变一次就毁整段前缀缓存；
 *   - **恒定性（#200 AC3）**：同一会话多次 assemble 的 sections 逐字节相等。
 *
 * V1 基线：Cargo.toml 项目 + matt 会话 → 首次 pre-step 投递基线（session 一次）
 * V2 触发：.rs / cargo / Cargo.toml 三种调用 → post-execute 结果带对应提醒
 * V3 消费：同一触发只出现一次；sections 全程不变                     [假 ctx]
 * V4 覆盖：lang-gates.yml disable: [rust] → 基线/触发都零投递
 * V5 作用域：无 ask-matt 标记的会话 → 零投递；scope:'all' 显式豁免
 *
 * ── #57 preset 级挂载面（V6–V10）────────────────────────────────────────────
 * V1–V5 全部走 `import { apply }` + 手搓假 ctx（按 cordis waterfall 语义复刻
 * 注册顺序/嵌套），组件逻辑有覆盖但**没有 preset 级断言**（#57 票面实测）。
 * V6–V10 补上，且组件行走**真实的 package subpath 解析**（`dsh-matt-preset/
 * lang-enforcer.mjs`，经 node 对本包 package.json `exports` 的 self-reference
 * 解析——`resolvePackageSubpath`，preset-harness.mjs）：
 *   V6 (AC1+AC4)：matt preset 的挂载面（agent.cordis.yml 源 + cordis.patch.yml
 *     生成载体）写的就是 specifier；解析落在本检出文件上；locale/icon 导出子路径可解析。
 *   V7 (AC2)：非 matt preset 单行挂载（scope: 'all'）→ 真生效（基线经真
 *     agent/pre-step waterfall、触发经真 tools.execute 管线投递）。
 *   V8 (AC3)：真挂载场景双向 scope——marker 会话有基线/触发/消费、非 marker 零投递，
 *     且两向的 assemble sections 都不含 lang 文本。
 *   V9 (AC4)：组件文件 + lang-packs 全部 pack 文件 + 新依赖 lib/prompt-notes.mjs
 *     都在 payloadOf(`files`) 白名单内——lang-pack 是**独立文件族**（lang-enforcer
 *     按模块同目录 `lang-packs/` 读取，目录缺席 = 静默零注入，S1 类），缺席
 *     payload 时 V9 红（#84 类守卫）。
 *   V10 (#200 AC3)：真挂载下 arming 事件（pre-step 基线 / 真工具执行 / 旧
 *     session/event tool/call）前后逐次 assemble，sections 逐字节恒定。
 */
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { readFileSync, readdirSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { apply } from '../lang-enforcer.mjs'
import { payloadOf } from '../lib/payload.mjs'

const REPO = fileURLToPath(new URL('..', import.meta.url))

const results = []
const check = (id, ok, detail = '') => {
  results.push({ id, ok, detail })
  console.log(`${ok ? '✅' : '❌'} ${id}${detail ? ' — ' + detail : ''}`)
}

// ═══ 假 ctx：按 cordis waterfall 语义复刻（注册顺序 = 嵌套顺序）════════════════
// prepend 的 listener 在外层；每个 listener 拿到的 next() 接着跑后面的 listener，
// 全部跑完落到调用方给的内置 next。lang-enforcer 的 arming listener 正是靠这个
// 顺序排在 prompt-notes 的投递 listener **里面**（投递在 next() 之后 drain）。
function makeCtx() {
  const handlers = {}
  return {
    handlers,
    on: (ev, fn, options) => {
      const list = (handlers[ev] ??= [])
      if (options === true || options?.prepend === true) list.unshift(fn)
      else list.push(fn)
    },
    logger: () => ({ warn() {} }),
  }
}

async function waterfall(ctx, name, ...args) {
  const list = [...(ctx.handlers[name] ?? [])]
  const inner = args.pop()
  let index = 0
  const next = () => (index < list.length ? list[index++](...args, next) : inner())
  return next()
}

const noteText = (message) => (message?.content ?? []).map((part) => part?.text ?? '').join('')
const notesOf = (decision) => (decision?.additionalContexts ?? []).map(noteText).join('\n')
const messagesText = (decision) => (decision?.messages ?? []).map(noteText).join('\n')
const sectionsText = (assembled) => (assembled?.sections ?? []).map((s) => `${s?.name ?? ''}:${s?.text ?? ''}`).join('\n')
const sectionsJson = (assembled) => JSON.stringify(assembled?.sections ?? null)

/** 假 assemble：marker 探针在下游组装之后读 sections（与真 runtime 同形）。 */
const assembleWith = (ctx, agent, sections) => {
  const base = { sections }
  return waterfall(ctx, 'system-prompt/assemble', base, { agent }, async () => base)
}

/** 假 pre-step：payload 形状照 dsh-agent runtime-types（agent 由 agentEvents 融合）
 *  的消费面——prompt-notes 按 payload.agent 取会话。 */
const preStepWith = (ctx, agent, messages = []) => {
  const payload = { agent, messages, turn: 1, step: 1, signal: new AbortController().signal }
  return waterfall(ctx, 'agent/pre-step', payload, async () => ({ kind: 'enter', messages: [...messages] }))
}

/** 假 post-execute：exec 形状照 ToolExecution（agent/name/arguments）。 */
const postExecuteWith = (ctx, agent, name, args) => {
  const exec = { agent, name, arguments: args }
  return waterfall(ctx, 'tools/post-execute', exec, { isError: false }, async () => ({ kind: 'accept' }))
}

// 假会话必须带 `id`：便签队列按 session id 归并（真运行时 SessionId 恒在）。
let agentSeq = 0
const mkAgent = (cwd) => ({ session: { id: `fake-session-${++agentSeq}`, meta: { cwd } } })

const rustSurface = (dir) => ({ path: join(dir, 'src', 'main.rs') })
const mattSections = [{ name: 'persona', text: 'ask-matt workflow map — MAIN FLOW, gates…' }]
const plainSections = [{ name: 'persona', text: 'minimal agent — no marker' }]

const root = await mkdtemp(join(tmpdir(), 'lang-enforcer-verify-'))
try {
  const rustDir = join(root, 'rust-proj')
  const gatesDir = join(root, 'gated-proj')
  await mkdir(rustDir, { recursive: true })
  await mkdir(gatesDir, { recursive: true })
  await writeFile(join(rustDir, 'Cargo.toml'), '[package]\nname = "demo"\n')
  await writeFile(join(gatesDir, 'Cargo.toml'), '[package]\nname = "demo"\n')
  await writeFile(join(gatesDir, 'lang-gates.yml'), 'disable: [rust]\n')

  // V1 + V2 + V3 shared session（基线/触发都在投递面，sections 恒定是反向判据）
  {
    const ctx = makeCtx()
    apply(ctx, {})
    const agent = mkAgent(rustDir)

    const a1 = await assembleWith(ctx, agent, mattSections)
    check('V1a no lang section on assemble (lang:packs removed)',
      !sectionsText(a1).includes('lang:') && sectionsJson(a1) === JSON.stringify(mattSections),
      'sections untouched by the read-only marker probe')

    // V1b (#200 探针非空洞证明)：唯一保留的 assemble listener 是「只读 marker 探针」。
    // 下游（persona 一类）在**更内层**返回一个全新的 assembly 对象；探针必须把它
    // **原样透传**（同一对象、同一 sections）。若将来有人借这个口子再塞节/包一层，
    // 本条立刻红——这就是「sections 恒定」判据的非空洞保证。
    {
      const probeCtx = makeCtx()
      apply(probeCtx, {})
      const probeAgent = mkAgent(rustDir)
      const innerAssembly = { sections: mattSections }
      probeCtx.on('system-prompt/assemble', async () => innerAssembly) // 注册在 apply 之后 → 更内层
      const out = await waterfall(probeCtx, 'system-prompt/assemble', { sections: [] }, { agent: probeAgent }, async () => ({ sections: [] }))
      check('V1b read-only marker probe passes the downstream assembly through untouched (same object, same sections)',
        out === innerAssembly && sectionsJson(out) === JSON.stringify(mattSections),
        out === innerAssembly ? 'same object, same sections' : 'probe replaced the assembly')
    }

    const d1 = await preStepWith(ctx, agent)
    const baseline = messagesText(d1)
    check('V1 baseline: first pre-step delivers the session baseline once',
      baseline.includes('LANG rust') && baseline.includes('rust-router') && baseline.includes('[workflow-note]'),
      'baseline rides the fallback (message) channel')

    const a2 = await assembleWith(ctx, agent, mattSections)
    check('V1c baseline never lands in system-prompt sections (root-cause face)',
      !sectionsText(a2).includes('LANG rust') && sectionsJson(a2) === JSON.stringify(mattSections),
      'reverse criterion: assemble stays clean after delivery')

    const d2 = await preStepWith(ctx, agent)
    check('V1d baseline is session-once (no re-delivery)',
      !messagesText(d2).includes('LANG rust'), d2?.messages?.length === 0 ? 'no note' : messagesText(d2).slice(0, 120))

    // V2 触发三面：.rs 编辑 / cargo 输出 / Cargo.toml 变更
    const okEdit = await postExecuteWith(ctx, agent, 'str_replace_editor', rustSurface(rustDir))
    const editNote = notesOf(okEdit)
    check('V2a .rs edit → trigger note on THAT tool result (post-execute)',
      editNote.includes('⚠ lang:rust') && editNote.includes('coding-guidelines') && editNote.includes('unsafe-checker') && !editNote.includes('LANG rust'),
      editNote.split('\n')[0] ?? '(no note)')

    const cargo = await postExecuteWith(ctx, agent, 'bash', { command: 'cargo test' })
    const cargoNote = notesOf(cargo)
    check('V2b cargo output → rust-router error-table note',
      cargoNote.includes('cargo produced output') && cargoNote.includes('rust-router') && cargoNote.includes('E0xxx'),
      cargoNote.split('\n')[0] ?? '(no note)')

    const manifest = await postExecuteWith(ctx, agent, 'str_replace_editor', { path: join(rustDir, 'Cargo.toml') })
    const manifestNote = notesOf(manifest)
    check('V2c Cargo.toml change → rust-learner note',
      manifestNote.includes('manifest change') && manifestNote.includes('rust-learner'),
      manifestNote.split('\n')[0] ?? '(no note)')

    // V3 消费：同一触发不再出现；benign 调用零便签；sections 仍恒定
    const benign = await postExecuteWith(ctx, agent, 'str_replace_editor', { path: join(rustDir, 'README.md') })
    check('V3a benign call carries no note', notesOf(benign) === '', notesOf(benign).slice(0, 120) || 'no additionalContexts')

    const a3 = await assembleWith(ctx, agent, mattSections)
    check('V3b sections stay byte-identical across arming + delivery (#200 AC3)',
      sectionsJson(a3) === JSON.stringify(mattSections) && !sectionsText(a3).includes('lang:'),
      'no conditional section ever appears')
  }

  // V4 project disable
  {
    const ctx = makeCtx()
    apply(ctx, {})
    const agent = mkAgent(gatesDir)
    await assembleWith(ctx, agent, mattSections)
    const d = await preStepWith(ctx, agent)
    const t = await postExecuteWith(ctx, agent, 'str_replace_editor', rustSurface(gatesDir))
    check('V4 lang-gates disable: no baseline, no trigger note',
      messagesText(d) === '' && notesOf(t) === '',
      `pre-step=${messagesText(d).slice(0, 60) || '—'} · post-execute=${notesOf(t).slice(0, 60) || '—'}`)
  }

  // V5 scope guard + explicit scope:'all' opt-in
  {
    const ctx = makeCtx()
    apply(ctx, {})
    const agent = mkAgent(rustDir)
    await assembleWith(ctx, agent, plainSections)
    const d = await preStepWith(ctx, agent)
    const t = await postExecuteWith(ctx, agent, 'str_replace_editor', rustSurface(rustDir))
    check('V5 marker-less session: zero delivery (baseline + trigger)',
      messagesText(d) === '' && notesOf(t) === '',
      `pre-step=${messagesText(d).slice(0, 60) || '—'} · post-execute=${notesOf(t).slice(0, 60) || '—'}`)

    const ctxAll = makeCtx()
    apply(ctxAll, { scope: 'all' })
    const agentAll = mkAgent(rustDir)
    const dAll = await preStepWith(ctxAll, agentAll)
    check('V5b scope:\'all\' opts out of the marker guard',
      messagesText(dAll).includes('LANG rust'), messagesText(dAll).slice(0, 80) || '(no note)')

    // V5c (#200 探针置位条件)：markerSeen 只在 marker **命中**时置位，不是布尔常量。
    // 同一会话先用不含 ask-matt 的 assembly 驱动 → .rs 触发零投递；再把 assembly 换成
    // 带 marker 的 → 同样调用产生便签。这条封掉「scope 守卫失效」的两种静默假绿形态：
    // 永远投递（before 会有便签）与永远不投递（after 不会有便签）。
    const ctxFlip = makeCtx()
    apply(ctxFlip, {})
    const agentFlip = mkAgent(rustDir)
    await assembleWith(ctxFlip, agentFlip, plainSections)
    const before = await postExecuteWith(ctxFlip, agentFlip, 'str_replace_editor', rustSurface(rustDir))
    await assembleWith(ctxFlip, agentFlip, mattSections)
    const after = await postExecuteWith(ctxFlip, agentFlip, 'str_replace_editor', rustSurface(rustDir))
    check('V5c marker bit flips only on a marker-carrying assembly (guard is neither always-on nor always-off)',
      notesOf(before) === '' && notesOf(after).includes('⚠ lang:rust'),
      `before=${notesOf(before).slice(0, 50) || '—'} · after=${notesOf(after).split('\n')[0] || '—'}`)
  }
} finally {
  await rm(root, { recursive: true, force: true })
}

// V9 (AC4，#84 类守卫)：组件文件 + lang-packs 全部 pack 文件 + 投递面依赖都在
// payload 白名单内。lang-pack 是独立文件族：lang-enforcer 按模块同目录
// `lang-packs/` 读取，目录缺席 = 静默零注入；`lib/prompt-notes.mjs` 缺席 =
// 运行时 import 直接炸（#200 新增依赖，值得单点钉住）。
// 本段零运行时依赖（payloadOf 只读 package.json + 文件系统），放在挂具 import
// 之前——环境缺件时它照样给出读数，不让「依赖缺件」吃掉 payload 判据。
{
  let entries = []
  let payloadError = ''
  try { entries = (await payloadOf(REPO)).entries }
  catch (error) { payloadError = String(error?.message ?? error) }
  // payloadOf 对显式目录条目（`lang-packs` / `lib`）不展开——覆盖判据按前缀走
  // （与 verify-packaged-payload 的 coveredBy 同方向）。
  const covered = (file) => entries.includes(file) || entries.some((e) => file.startsWith(e + '/'))
  const packFiles = readdirSync(join(REPO, 'lang-packs'), { withFileTypes: true })
    .filter((e) => e.isFile()).map((e) => `lang-packs/${e.name}`)
  const need = ['lang-enforcer.mjs', 'lib/prompt-notes.mjs', ...packFiles]
  const missing = payloadError === '' ? need.filter((f) => !covered(f)) : need
  check('V9 component file + every lang-pack file + note-channel dep inside the payload whitelist (AC4, #84 guard)',
    payloadError === '' && missing.length === 0,
    payloadError !== '' ? `payloadOf: ${payloadError}` : `${need.length} files · missing: ${missing.join(', ') || '—'}`)
}

// ═══ #57 preset 级挂载面（V6–V10）═══════════════════════════════════════════
// 挂具运行时依赖（`tests/node_modules/@deepseek-ai`，经 scripts/link-runtime-deps.mjs
// 接线）在这里**动态 import**：缺件 / 锚版本不一致时它**响亮抛出**
// （ERR_MODULE_NOT_FOUND / 锚点核对失败），前面 fake-ctx 段的读数先落屏。
// **不加「缺依赖就跳过」分支**——那会把环境缺件变成永久假绿（D47 / S1）。
const { bootHarness, resolvePackageSubpath, emitSessionEvent } = await import('./preset-harness.mjs')
const { ToolCallId } = await import('@deepseek-ai/dsh-llm')
const { SessionId } = await import('@deepseek-ai/dsh-session')
const { renderPrompt } = await import('@deepseek-ai/dsh-system-prompt')
const { assembleContextFor, agentEvents } = await import('@deepseek-ai/dsh-agent')

// specifier 在动态 import 之后立刻解析：exports 缺键 / 文件缺席 → 本文件加载即
// ERR_PACKAGE_PATH_NOT_EXPORTED / ERR_MODULE_NOT_FOUND，响亮红于任何断言之先。
const SPECIFIER = 'dsh-matt-preset/lang-enforcer.mjs'
const SPEC_LANG = resolvePackageSubpath(SPECIFIER)

// V6 (AC1+AC4)：挂载面拼写 + 解析落点 + locale/icon 导出子路径。
{
  // 非 `#` 注释行里，两份载体都必须逐字写 specifier（agent.cordis.yml 是源，
  // cordis.patch.yml 是 `dsh plugin add` 真正挂载的生成载体）。
  const rowSpelled = (text) => text.split(/\r?\n/)
    .some((l) => l.trimStart().startsWith('name:') && l.includes(`name: ${SPECIFIER}`))
  const yml = readFileSync(join(REPO, 'agent.cordis.yml'), 'utf8')
  const patch = readFileSync(join(REPO, 'cordis.patch.yml'), 'utf8')
  // 解析落点 = 本检出的文件（防止解析顺着 node_modules 落到别的 dsh-matt-preset 副本）。
  const sameFile = realpathSync(fileURLToPath(SPEC_LANG)) === realpathSync(join(REPO, 'lang-enforcer.mjs'))
  // exports 的专用键（locale/*.json、icon）也必须可解析——plugin-meta 文件缺席或键被摘即红。
  const localeDir = join(REPO, 'plugin-meta', 'lang-enforcer', 'locale')
  const localeFiles = readdirSync(localeDir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name)
  const subpaths = ['lang-enforcer.mjs/icon', ...localeFiles.map((f) => `lang-enforcer.mjs/locale/${f}`)]
  const failedSub = []
  for (const sub of subpaths) {
    try { resolvePackageSubpath(`dsh-matt-preset/${sub}`) }
    catch (error) { failedSub.push(`${sub}: ${error?.code ?? String(error?.message ?? error)}`) }
  }
  check('V6 matt preset rows spell the specifier; resolution lands here; locale/icon exports resolve (AC1)',
    rowSpelled(yml) && rowSpelled(patch) && sameFile && failedSub.length === 0,
    `agent.cordis.yml: ${rowSpelled(yml)} | cordis.patch.yml: ${rowSpelled(patch)} | realpath: ${sameFile ? 'match' : 'MISMATCH'} | failed: ${failedSub.join(', ') || '—'}`)
}

// V7–V10：真挂载（bootHarness + agent + 真 pre-step / tools.execute 管线）。
// 三份 preset 共用同一 ctx：scope:'all'（AC2 非 matt opt-in 形）、默认 marker scope
// 带 marker（AC3 投递向）、默认 marker scope 无 marker（AC3 零投递向）。
const presetRoot = await mkdtemp(join(tmpdir(), 'lang-enforcer-preset-'))
try {
  const rustDir2 = join(presetRoot, 'rust-proj')
  await mkdir(rustDir2, { recursive: true })
  await writeFile(join(rustDir2, 'Cargo.toml'), '[package]\nname = "demo"\n')

  const ctx = await bootHarness([
    { id: 'langspec', plugins: [
      { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: 'You are a plain agent without the workflow.' } },
      { id: 'lang-enforcer', name: SPEC_LANG, config: { scope: 'all' } },
    ] },
    { id: 'langspec-marker', plugins: [
      { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: 'probe persona running the ask-matt workflow' } },
      { id: 'lang-enforcer', name: SPEC_LANG },
    ] },
    { id: 'langspec-plain', plugins: [
      { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: 'You are a plain agent without the workflow.' } },
      { id: 'lang-enforcer', name: SPEC_LANG },
    ] },
  ])

  // 判据专用探针工具（只在本测试的 harness ctx 上注册，不进任何 preset 面）：
  // tools.execute 走**真** tools 管线 → 真的 tools/post-execute waterfall。
  await ctx.plugin({
    name: 'lang-probe-tool',
    inject: ['tools'],
    apply(probeCtx) {
      probeCtx.tools.register({
        name: 'lang_probe_echo',
        description: 'Test-harness probe tool: echoes its arguments back.',
        parameters: { type: 'object', properties: { path: { type: 'string' }, command: { type: 'string' } }, additionalProperties: true },
        output: {
          schema: { type: 'object', additionalProperties: false, properties: { text: { type: 'string' } }, required: ['text'] },
          render: (_args, value) => [{ type: 'text', text: value.text }],
        },
        async execute() { return { text: 'probe ok' } },
      })
    },
  })

  const signal = new AbortController().signal
  const renderOne = async (presetId, sessionId) => {
    const handle = await ctx.agents.create({
      sessionId: SessionId(sessionId),
      meta: { cwd: rustDir2 },
      agentOptions: { provider: 'mock', model: 'mock' },
      setup: async (agentCtx) => void await ctx.agentPresets.mount(agentCtx, presetId),
    })
    const assembled = await ctx.systemPrompt.assemble(assembleContextFor(handle.agent, signal))
    const text = renderPrompt(assembled)
    return { handle, assembled, text }
  }
  /** 走真 agent/pre-step waterfall（与 agent-loop 同一 dispatch：agentEvents 融合 agent）。 */
  const realPreStep = (agent) => agentEvents(ctx, agent).waterfall(
    'agent/pre-step',
    { messages: [], turn: 1, step: 1, signal },
    () => Promise.resolve({ kind: 'enter', messages: [] }),
  )
  /** 走真 tools 管线（含 tools/post-execute waterfall）。 */
  const runProbe = async (agent, args) => {
    const batch = await ctx.tools.execute({
      calls: [{ id: ToolCallId(`lang-probe-${Math.random().toString(36).slice(2, 8)}`), name: 'lang_probe_echo', arguments: args }],
      agent,
      signal,
    })
    return batch?.results?.[0]?.result ?? batch
  }

  // V7 (AC2)：非 matt preset 经 specifier 单行挂载（scope:'all'）→ 真生效。
  {
    const { handle, assembled } = await renderOne('langspec', 'lang-spec-all')
    const pre = await realPreStep(handle.agent)
    const delivered = messagesText(pre)
    const result = await runProbe(handle.agent, rustSurface(rustDir2))
    const triggerNote = notesOf(result)
    await handle.dispose()
    check('V7 non-matt preset mounts lang-enforcer through the package specifier (scope: \'all\') and it takes effect (AC2)',
      delivered.includes('LANG rust') && delivered.includes('rust-router') &&
        !sectionsText(assembled).includes('LANG rust'),
      `pre-step: ${delivered.split('\n')[0] || '(none)'} | sections clean: ${!sectionsText(assembled).includes('LANG rust')}`)
    check('V7b .rs probe tool call on the real pipeline → note rides its tool result',
      triggerNote.includes('⚠ lang:rust') && triggerNote.includes('coding-guidelines'),
      triggerNote.split('\n')[0] || '(no additionalContexts)')
  }

  // V8 (AC3)：真挂载场景双向 scope。
  {
    const { handle, assembled } = await renderOne('langspec-marker', 'lang-spec-marker')
    const sectionsClean = !sectionsText(assembled).includes('LANG rust') && !sectionsText(assembled).includes('lang:')
    const pre = await realPreStep(handle.agent)
    const delivered = messagesText(pre)
    const secondPre = await realPreStep(handle.agent)
    const repeated = messagesText(secondPre).includes('LANG rust')
    const result = await runProbe(handle.agent, rustSurface(rustDir2))
    const triggerNote = notesOf(result)
    const benign = await runProbe(handle.agent, { path: join(rustDir2, 'README.md') })
    await handle.dispose()
    check('V8a marker session: sections carry no lang text (baseline left the prompt entirely)',
      sectionsClean, sectionsText(assembled).slice(0, 160))
    check('V8b marker session on the specifier mount → baseline delivered as a note message (AC3 injection side)',
      delivered.includes('LANG rust') && delivered.includes('rust-router'), delivered.split('\n')[0] || '(none)')
    check('V8c baseline is session-once on the real mount (no re-delivery)',
      !repeated, repeated ? 'baseline repeated' : 'clean')
    check('V8d .rs tool call → trigger note, no baseline repeat (real-mount trigger face)',
      triggerNote.includes('⚠ lang:rust') && triggerNote.includes('coding-guidelines') && !triggerNote.includes('LANG rust'),
      triggerNote.split('\n')[0] || '(no additionalContexts)')
    check('V8e trigger consumed (benign follow-up call carries no note)',
      notesOf(benign) === '', notesOf(benign).slice(0, 120) || 'no additionalContexts')
  }
  {
    const { handle, assembled } = await renderOne('langspec-plain', 'lang-spec-plain')
    const pre = await realPreStep(handle.agent)
    const result = await runProbe(handle.agent, rustSurface(rustDir2))
    await handle.dispose()
    check('V8f marker-less session on the specifier mount → zero delivery (AC3 zero side)',
      messagesText(pre) === '' && notesOf(result) === '' &&
        !sectionsText(assembled).includes('LANG rust') && !sectionsText(assembled).includes('lang:'),
      `pre-step=${messagesText(pre).slice(0, 60) || '—'} · post-execute=${notesOf(result).slice(0, 60) || '—'}`)
  }

  // V10 (#200 AC3)：真挂载下 arming / 投递 / 旧事件面都不改 sections。
  {
    const { handle } = await renderOne('langspec-marker', 'lang-spec-stable')
    const snapshots = []
    const snap = async () => {
      const assembled = await ctx.systemPrompt.assemble(assembleContextFor(handle.agent, signal))
      snapshots.push(sectionsJson(assembled))
      return assembled
    }
    const s0 = await snap() // 基线尚未 armed
    await realPreStep(handle.agent) // 基线入队并投递
    const s1 = await snap()
    await runProbe(handle.agent, rustSurface(rustDir2)) // 触发投递
    const s2 = await snap()
    // 旧通道（session/event tool/call）已不参与任何注入——喂它也必须是恒等的。
    await emitSessionEvent(ctx, handle.agent.session, {
      type: 'tool/call',
      data: { turn: 1, step: 1, name: 'str_replace_editor', arguments: JSON.stringify(rustSurface(rustDir2)) },
    })
    const s3 = await snap()
    await handle.dispose()
    const distinct = new Set(snapshots)
    check('V10 sections byte-identical across baseline/trigger/legacy-event assembles (#200 AC3)',
      distinct.size === 1 && !sectionsText(s0).includes('lang:'),
      `distinct=${distinct.size} · sessions=${snapshots.length}`)
    void s1; void s2; void s3
  }
} finally {
  await rm(presetRoot, { recursive: true, force: true })
}

const failed = results.filter(r => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exitCode = failed.length > 0 ? 1 : 0
