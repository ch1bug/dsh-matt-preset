/**
 * verify-lang-count — 真机复现「系统提示词注入次数过多」（2026-09-02）。
 *
 * #200 口径更新：lang 提醒**不再进系统提示词**，所以「某一节在提示词里出现
 * N 次」不再是判据——判据变成**两侧分别计数**：
 *   - `sections`（系统提示词）：lang 相关文本必须**全程 0 次**（根因面；它仍是
 *     WORKFLOW GATES 的宿主——workflow-enforcer 的迁移不在本票写域）；
 *   - 投递面（notes）：`agent/pre-step` 的 messages + `tools.post-execute` 的
 *     additionalContexts——基线全程恰 1 次（session 一次）、⚠ 触发只在 .rs 调用
 *     那一次的结果上 1 次、benign 调用 0 次。
 *
 * 本用例无失败判据（只统计输出，历史上就是"读数用例"）；缺依赖/锚不符时
 * 挂具 import 响亮红——**不许**把环境缺件读成「计数为 0 的绿」。失败/抛错路径
 * 由收尾上方的进程级兜底打 `tmp kept: <path>`。
 */
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { renderPrompt } from '@deepseek-ai/dsh-system-prompt'
import { assembleContextFor, agentEvents } from '@deepseek-ai/dsh-agent'
import SessionProjectionCache from '@deepseek-ai/dsh-session-projection-cache'
import { bootHarness, ensurePresetMountable, parsePlugins, resolveLocalNames, disableRows } from './preset-harness.mjs'

const PRESET_DIR = fileURLToPath(new URL('..', import.meta.url))

const root = await mkdtemp(join(tmpdir(), 'lang-count-'))
let tmpSettled = false

/**
 * #77 AC② 的进程级兜底：本用例无失败判据、收尾只做成功清理，所以**抛错路径**
 * 此前既不清也不报 —— 目录静默留下（栈只说明"哪里炸了"，不说明"现场留在哪"）。
 * 正常收尾跑过（`tmpSettled`）或正常退出（code 0）时本钩子什么都不做。
 */
process.on('exit', (code) => {
  if (!tmpSettled && code !== 0) console.log(`tmp kept: ${root}`)
})
const rustDir = join(root, 'rust-proj')
await mkdir(rustDir, { recursive: true })
await writeFile(join(rustDir, 'Cargo.toml'), '[package]\nname = "demo"\n')

// Mount the REAL dsh-matt-preset: the repo's agent.cordis.yml body parsed in
// the entry-list dialect and registered as a preset declaration (#9: the
// registry no longer scans directory roots). Rows needing the real Host
// stack (delegation/compaction isolated groups; sandboxPolicy-confined
// fs/shell tools; jobs) cannot activate in this harness and carry no prompt
// sections — disable them for this prompt-count test (the new registry
// refuses presets with unusable rows).
// #200：真 `agent/pre-step` waterfall 会跑到其它行的 pre-step 监听器；
// `agent-instructions` / `skill-filesystem` / `tool-skill` / `planning` 在 harness
// 里靠 inert stub 挂载、运行期读快照会抛 TypeError（与判据无关的环境限制）。
// 本用例只看 lang 投递面与 sections 计数，故一并 disable（同既有理由，不放宽判据）。
const HARNESS_DISABLED = [
  'delegation', 'compaction', 'tool-pwsh', 'tool-fs', 'str-replace-editor', 'tool-jobs',
  'agent-instructions', 'skill-filesystem', 'tool-skill', 'planning',
]
const mattPlugins = disableRows(resolveLocalNames(parsePlugins(
  await readFile(join(PRESET_DIR, 'agent.cordis.yml'), 'utf8'),
  pathToFileURL(PRESET_DIR).href + '/',
), PRESET_DIR), HARNESS_DISABLED)
const ctx = await bootHarness([{ id: 'dsh-matt-preset', plugins: mattPlugins }])
await ctx.plugin(SessionProjectionCache)
await ensurePresetMountable(ctx, 'dsh-matt-preset')

// 判据专用探针工具（只在本测试的 harness ctx 上注册）：让 .rs 调用走真
// tools.execute 管线，从而真的经过 tools/post-execute 投递面。
await ctx.plugin({
  name: 'lang-count-probe-tool',
  inject: ['tools'],
  apply(probeCtx) {
    probeCtx.tools.register({
      name: 'lang_probe_echo',
      description: 'Test-harness probe tool: echoes its arguments back.',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, additionalProperties: true },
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
const noteText = (message) => (message?.content ?? []).map((part) => part?.text ?? '').join('')
const messagesText = (decision) => (decision?.messages ?? []).map(noteText).join('\n')
const notesOf = (result) => (result?.additionalContexts ?? []).map(noteText).join('\n')

// 两侧分列：sections 是系统提示词（lang 必须恒 0），notes 是 #200 的新投递面。
const stat = (label, sections, notes) => console.log(
  `${label}: sections{GATES=${count(sections, 'WORKFLOW GATES')} LANGBASE=${count(sections, 'LANG rust')} ` +
  `LANGTRIGGER=${count(sections, '⚠ lang:rust')}} notes{LANGBASE=${count(notes, 'LANG rust')} ` +
  `LANGTRIGGER=${count(notes, '⚠ lang:rust')}}`,
)

const handle = await ctx.agents.create({
  sessionId: SessionId('lang-count'),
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
    calls: [{ id: ToolCallId(`lang-count-${Math.random().toString(36).slice(2, 8)}`), name: 'lang_probe_echo', arguments: args }],
    agent,
    signal,
  })
  return batch?.results?.[0]?.result ?? batch
}

const r1 = await render()
stat('轮1(初始)      ', r1, '')

// 基线：首次 pre-step 投递一次（session 级）——第二次 pre-step 不再出现。
const pre1 = await realPreStep()
stat('轮2(pre-step)  ', r1, messagesText(pre1))
const pre2 = await realPreStep()
stat('轮3(pre-step②) ', r1, messagesText(pre2))

// .rs 调用 → 该次工具结果带 ⚠；benign 调用不带。
const marked = await runProbe({ path: join(rustDir, 'src', 'main.rs') })
stat('轮4(.rs调用后) ', await render(), notesOf(marked))
const benign = await runProbe({ path: join(rustDir, 'README.md') })
stat('轮5(benign)    ', await render(), notesOf(benign))
stat('轮6(无新调用)  ', await render(), '')

await handle.dispose()
// #77：本用例无失败判据（只统计输出），故只做成功清理；失败/抛错路径由收尾上方的
// 进程级兜底响亮报出 `tmp kept: <path>`（不再静默留场）。
// #197：挂具 boot 栈补挂了 timer 服务（session-archive 行的 ctx.interval 依赖其 mixin
// accessor）——timer 的 interval 是常驻 fiber effect，`handle.dispose()` 只拆 agent
// 不拆 preset 行 fiber，事件循环不再自然清空，进程会挂起不退出。故末尾显式
// process.exit(0)（verify-lang-asm 的 process.exit 先例同款；失败路径不走到这里）。
tmpSettled = true
await rm(root, { recursive: true, force: true })
process.exit(0)
