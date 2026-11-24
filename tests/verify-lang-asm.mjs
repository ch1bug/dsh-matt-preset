/**
 * verify-lang-asm — 真实 matt persona + lang 投递面的组装验证。
 *
 * #23 适配：0.2.0-rc.2 挂载面（dsh-agent-preset(-registry) 声明式 preset +
 * registry mount）。旧版直接 ctx.plugin(SystemPrompt, { persona }) 并裸发
 * session/event，在 rc.2 下 persona 键（`text:`→`prefix:`）、事件驱动
 * （eager projection 需 seq）双重过时，persona 段恒为空、套件空转退出 0。
 *
 * #200 适配：lang-enforcer 的提醒**不再进系统提示词**（条件性节每变一次就
 * 毁整段前缀缓存）。观测面换成投递面：
 *   - `agent/pre-step`（真 waterfall，agentEvents 与生产 dispatch 同形）→ 基线
 *     作为 note 消息出现、且只出现一次；
 *   - `tools/post-execute`（真 tools.execute 管线）→ .rs 调用后该次工具结果的
 *     `additionalContexts` 带触发提醒，benign 调用不带；
 *   - 反向判据：多次 assemble 的 sections **逐字节同**且不含任何 lang 文本。
 *
 * 现挂载真实 dsh-matt-preset（同 verify-lang-count 的成熟挂载式），断言：
 *   - 真实 persona 段非空（>100 字符）、携带 ask-matt 标记；
 *   - WORKFLOW GATES 静态基线轮1注入恰 1 次（#200 迁移后：**基线**仍走 sections、
 *     动态提醒走消息面——基线是常驻内容，不随会话变化，不构成缓存破坏面）；
 *   - lang 基线 / 触发 / 消费全部经投递面，sections 恒定。
 */
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { renderPrompt } from '@deepseek-ai/dsh-system-prompt'
import { assembleContextFor, agentEvents } from '@deepseek-ai/dsh-agent'
import { bootHarness, ensurePresetMountable, parsePlugins, resolveLocalNames, disableRows } from './preset-harness.mjs'

const PRESET_DIR = fileURLToPath(new URL('..', import.meta.url))

const root = await mkdtemp(join(tmpdir(), 'lang-asm-'))
let tmpSettled = false

/**
 * #77 AC② 的进程级兜底：收尾块挂在**线性流末端**，未捕获 throw 会绕过它 ——
 * 那种情况下进程非 0 退出却**不打 `tmp kept`**，正是 AC② 明文要禁的静默留场。
 * 正常收尾跑过（`tmpSettled`）或正常退出（code 0）时本钩子什么都不做。
 */
process.on('exit', (code) => {
  if (!tmpSettled && code !== 0) console.log(`tmp kept: ${root}`)
})
const rustDir = join(root, 'rust-proj')
await mkdir(rustDir, { recursive: true })
await writeFile(join(rustDir, 'Cargo.toml'), '[package]\nname = "demo"\n')

// 同 verify-lang-count：harness 缺 host 服务的行 disable（不携带提示词段，
// registry 拒绝带不可用行的 preset）。
// #200：真 `agent/pre-step` waterfall 还会跑到 **其它行** 的 pre-step 监听器。
// `agent-instructions` / `skill-filesystem` / `tool-skill` / `planning` 这四行在
// harness 里靠 inert 服务 stub 挂载，运行期读快照（如 snapshot.skills）会抛
// TypeError（与本票无关的环境限制，生产栈里这些服务是真的）。asm 的判据面是
// persona + 静态基线 + **lang 投递面**，与这四行无关，故一并 disable——与既有
// HARNESS_DISABLED 同一理由，不是放宽 lang 判据。
const HARNESS_DISABLED = [
  'delegation', 'compaction', 'tool-pwsh', 'tool-fs', 'str-replace-editor', 'tool-jobs',
  'agent-instructions', 'skill-filesystem', 'tool-skill', 'planning',
]
const mattPlugins = disableRows(resolveLocalNames(parsePlugins(
  await readFile(join(PRESET_DIR, 'agent.cordis.yml'), 'utf8'),
  pathToFileURL(PRESET_DIR).href + '/',
), PRESET_DIR), HARNESS_DISABLED)
const ctx = await bootHarness([{ id: 'dsh-matt-preset', plugins: mattPlugins }])
await ensurePresetMountable(ctx, 'dsh-matt-preset')

// 判据专用探针工具：只在本测试的 harness ctx 上注册（不进任何 preset 面），
// 让 `tools.execute` 走**真** tools 管线（含 tools/post-execute waterfall）。
// 本 preset 的工具行在 harness 里都 disable 了，没有别的可用工具。
await ctx.plugin({
  name: 'lang-asm-probe-tool',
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
const count = (text, needle) => text.split(needle).length - 1
const sectionsText = (assembled) => (assembled?.sections ?? []).map((s) => `${s?.name ?? ''}:${s?.text ?? ''}`).join('\n')
const sectionsJson = (assembled) => JSON.stringify(assembled?.sections ?? null)
const noteText = (message) => (message?.content ?? []).map((part) => part?.text ?? '').join('')
const messagesText = (decision) => (decision?.messages ?? []).map(noteText).join('\n')
const notesOf = (result) => (result?.additionalContexts ?? []).map(noteText).join('\n')

const handle = await ctx.agents.create({
  sessionId: SessionId('lang-asm'),
  meta: { cwd: rustDir },
  agentOptions: { provider: 'mock', model: 'mock' },
  setup: async (agentCtx) => void await ctx.agentPresets.mount(agentCtx, 'dsh-matt-preset'),
})
const agent = handle.agent
const assemble = () => ctx.systemPrompt.assemble(assembleContextFor(agent, signal))
const render = async () => renderPrompt(await assemble())
const realPreStep = () => agentEvents(ctx, agent).waterfall(
  'agent/pre-step',
  { messages: [], turn: 1, step: 1, signal },
  () => Promise.resolve({ kind: 'enter', messages: [] }),
)
const runProbe = async (args) => {
  const batch = await ctx.tools.execute({
    calls: [{ id: ToolCallId(`lang-asm-${Math.random().toString(36).slice(2, 8)}`), name: 'lang_probe_echo', arguments: args }],
    agent,
    signal,
  })
  return batch?.results?.[0]?.result ?? batch
}

const failures = []
const check = (name, cond, detail = '') => {
  console.log(`  ${cond ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!cond) failures.push(name)
}

const a0 = await assemble()
const r1 = renderPrompt(a0)
check('真实 persona 组装非空（>100 字符）', r1.length > 100, `len=${r1.length}`)
check('persona 携带 ask-matt 标记', r1.includes('ask-matt'))
check('GATES 轮1注入恰 1 次', count(r1, 'WORKFLOW GATES') === 1, `GATES=${count(r1, 'WORKFLOW GATES')}`)
check('lang 基线不在 sections 里（#200 根因面）', count(r1, 'LANG rust') === 0 && count(r1, 'lang:packs') === 0,
  `LANGBASE=${count(r1, 'LANG rust')}`)

// 基线：首次 pre-step 投递一次（note 消息），sections 不变
const pre1 = await realPreStep()
const delivered1 = messagesText(pre1)
check('LANG rust 基线经 pre-step 投递（session 级一次）',
  count(delivered1, 'LANG rust') === 1 && delivered1.includes('rust-router'), `LANGBASE=${count(delivered1, 'LANG rust')}`)
const a1 = await assemble()
check('基线投递后 sections 逐字节不变',
  sectionsJson(a1) === sectionsJson(a0) && count(sectionsText(a1), 'LANG rust') === 0)

const pre2 = await realPreStep()
check('基线不重复投递（第二次 pre-step 无基线）',
  count(messagesText(pre2), 'LANG rust') === 0, `LANGBASE=${count(messagesText(pre2), 'LANG rust')}`)

// 触发：真 tools.execute（.rs 调用）→ 该次工具结果带 ⚠ 提醒；benign 不带
const marked = await runProbe({ path: join(rustDir, 'src', 'main.rs') })
const triggerNote = notesOf(marked)
check('⚠ lang:rust 触发经 post-execute 投递（.rs 调用后）',
  count(triggerNote, '⚠ lang:rust') === 1 && triggerNote.includes('coding-guidelines'), `LANGTRIGGER=${count(triggerNote, '⚠ lang:rust')}`)
check('触发投递不带基线（session 级一次）', count(triggerNote, 'LANG rust') === 0, `LANGBASE=${count(triggerNote, 'LANG rust')}`)

const benign = await runProbe({ path: join(rustDir, 'README.md') })
check('触发消费：benign 调用零便签（consume-once）', notesOf(benign) === '', notesOf(benign).slice(0, 80) || 'no additionalContexts')

const a2 = await assemble()
check('触发/消费后 sections 仍逐字节不变（#200 AC3）',
  sectionsJson(a2) === sectionsJson(a0) && count(sectionsText(a2), 'lang:') === 0,
  `distinct=${new Set([sectionsJson(a0), sectionsJson(a1), sectionsJson(a2)]).size}`)

await handle.dispose()
console.log(`\n=== LANG-ASM VERIFY ${failures.length === 0 ? 'PASS' : 'FAIL'} ===`)
// #77 临时根收尾：失败保留现场并响亮打印绝对路径（与上面的 FAIL 判定同源），
// 成功则清除；dispose 已先行，这里只处理磁盘。`tmpSettled` 让上面的进程级兜底不重复打印。
tmpSettled = true
if (failures.length > 0) console.log(`tmp kept: ${root}`)
else await rm(root, { recursive: true, force: true })
process.exit(failures.length === 0 ? 0 : 1)
