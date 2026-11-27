// #202 — fold-in 上下文证据的**阈值**守卫。
//
// 判据（行为，不看实现）：
//   N1 默认阈值（0.7）：窗口只用 5% 时 fold-in 不产生 `context:` 便签（旧行为是每步刷屏）；
//   N2 窗口用到 80% 时产生该便签（证据本来就该在紧张时出现）；
//   N3 `contextEvidenceThreshold` 可配：设 0.01 时 5% 也会产生；
//   N4 `contextEvidence: false` 整项关闭；
//   N5 不可测量（无 tokenMeter）时不产生 —— 证据是"实测值"，没测量就没有值。
//
// 与 #200 的关系：通道仍是消息面便签（不进系统提示词）；本票只治**频率**。
import { apply } from '../workflow-enforcer.mjs'

const failures = []
const check = (label, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${!cond && detail ? ` — ${detail}` : ''}`)
  if (!cond) failures.push(label)
}

const ASK_MATT_PERSONA = { sections: [{ name: 'persona', text: 'ask-matt workflow map …' }] }

/** 一个只够本用例用的 cordis 面：handlers + tokenMeter + logger。 */
function makeCtx(ratio, config = {}) {
  const handlers = {}
  const ctx = {
    handlers,
    on(type, fn, options) {
      const list = (handlers[type] ??= [])
      if (options?.prepend === true) list.unshift(fn)
      else list.push(fn)
    },
    get(name) {
      if (name !== 'tokenMeter' || ratio === undefined) return undefined
      return { measure: () => ({ totalTokens: Math.round(1000 * ratio) }) }
    },
    tools: { register() {} },
    logger() { return { warn() {} } },
  }
  apply(ctx, config)
  return ctx
}

function makeAgent(id = 'noise-agent') {
  const session = {
    id,
    header: { cwd: undefined },
    requestContext: () => ({ contextWindow: 1000 }),
  }
  return { id, session }
}

const fire = (ctx, type, ...args) => {
  for (const fn of ctx.handlers[type] ?? []) fn(...args)
}

const waterfall = async (ctx, type, args, base) => {
  const chain = [...(ctx.handlers[type] ?? [])]
  const step = (i) => async () => (i >= chain.length ? base() : chain[i](...args, step(i + 1)))
  return step(0)()
}

const runAssemble = async (ctx, agent) => {
  let out
  await ctx.handlers['system-prompt/assemble'][0]({ sections: [] }, { agent }, async () => ASK_MATT_PERSONA)
    .then((r) => { out = r })
  return out?.sections ?? []
}

const noteText = (messages) => (messages ?? [])
  .map((m) => (m.content ?? []).map((part) => part?.text ?? '').join(''))
  .join('\n')

/** 先让 scope 守卫看到 ask-matt persona，再用一句含 fold 关键词的用户话 arm，然后投递一步。 */
async function foldDelivery(ratio, config) {
  const ctx = makeCtx(ratio, config)
  const agent = makeAgent()
  await runAssemble(ctx, agent)
  fire(ctx, 'session/event', agent.session, {
    type: 'user/message',
    data: { message: { content: [{ type: 'text', text: '这块要不要一并并入？看看上下文还够不够' }] } },
  })
  const decision = await waterfall(
    ctx,
    'agent/pre-step',
    [{ agent, messages: [], turn: 1, step: 1 }],
    async () => ({ kind: 'enter', messages: [] }),
  )
  return noteText(decision?.messages)
}

// N1 — 默认阈值：5% 不产生
{
  const note = await foldDelivery(0.05, {})
  check('N1 默认阈值下 5% 窗口不产生 context 便签', !note.includes('context:'), note.slice(0, 120))
}
// N2 — 80% 产生
{
  const note = await foldDelivery(0.8, {})
  check('N2 80% 窗口产生 context 便签', note.includes('context:') && note.includes('(80%)'), note.slice(0, 160))
}
// N3 — 阈值可配：0.01 时 5% 也产生
{
  const note = await foldDelivery(0.05, { contextEvidenceThreshold: 0.01 })
  check('N3 threshold=0.01 → 5% 也会产生', note.includes('context:'), note.slice(0, 160))
}
// N4 — 整项关闭
{
  const note = await foldDelivery(0.8, { contextEvidence: false })
  check('N4 contextEvidence:false → 永不产生', !note.includes('context:'), note.slice(0, 120))
}
// N5 — 不可测量 → 不产生
{
  const note = await foldDelivery(undefined, {})
  check('N5 无 tokenMeter（不可测量）→ 不产生', !note.includes('context:'), note.slice(0, 120))
}

console.log(failures.length === 0 ? '\nALL PASS' : `\n${failures.length} FAILURES`)
process.exit(failures.length === 0 ? 0 : 1)
