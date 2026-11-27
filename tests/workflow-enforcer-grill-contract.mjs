// Wiring test for the grill-question-contract reminder in workflow-enforcer.mjs.
//
// #200: the reminder CHANNEL is the message surface now, NOT the system prompt.
// This file simulates the Cordis seam surface the plugin actually uses:
//   - `session/event` arming,
//   - `system-prompt/assemble` — the ONE static `workflow:gates` baseline,
//   - the `agent/pre-step` / `tools/post-execute` waterfalls that the shared
//     delivery module (lib/prompt-notes.mjs) registers.
// The waterfall runner below reproduces cordis' ordering (listeners
// outermost-first, each receiving `next`; the innermost `next` is the base
// decision), so the delivery-outermost / producer-inner ordering the plugin
// relies on is exercised for real. Reminder assertions therefore read the
// DELIVERED NOTE; the prompt must carry the baseline and nothing else.
import { apply } from '../workflow-enforcer.mjs'

const failures = []
const check = (label, cond) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) failures.push(label) }

function makeCtx() {
  const handlers = {}
  return {
    handlers,
    on(type, fn, options) {
      const list = (handlers[type] ??= [])
      if (options?.prepend === true) list.unshift(fn)
      else list.push(fn)
    },
    get() { return undefined },
    tools: { register() {} },
    logger() { return { warn() {} } },
  }
}

/** Fire every listener of an `emit`-mode event (session/event is emit). */
const fire = (ctx, type, ...args) => {
  for (const fn of ctx.handlers[type] ?? []) fn(...args)
}

/** Reduced cordis waterfall: outermost-first, `next` continues the chain. */
const waterfall = async (ctx, type, args, base) => {
  const chain = [...(ctx.handlers[type] ?? [])]
  const step = (i) => async () => {
    if (i >= chain.length) return base()
    return chain[i](...args, step(i + 1))
  }
  return step(0)()
}

const noteText = (messages) => (messages ?? [])
  .map(m => (m.content ?? []).map(part => part?.text ?? '').join(''))
  .join('\n')

/** Deliver at the fallback seam; returns the note text the step would enter with. */
const deliverPreStep = async (ctx, agent, turn = 1) => noteText((await waterfall(
  ctx,
  'agent/pre-step',
  [{ agent, messages: [], turn, step: 1 }],
  async () => ({ kind: 'enter', messages: [] }),
))?.messages)

/** Deliver at the primary seam (a tool result); returns its additionalContexts text. */
const deliverPostExecute = async (ctx, agent) => noteText((await waterfall(
  ctx,
  'tools/post-execute',
  [{ name: 'probe', arguments: {}, agent }, { content: [] }],
  async () => ({ kind: 'accept', content: [] }),
))?.additionalContexts)

function makeAgent(id = 'grill-agent') {
  const session = { id, header: { cwd: undefined } }
  return { id, session }
}
const ASK_MATT_PERSONA = { sections: [{ name: 'persona', text: 'ask-matt workflow map …' }] }
const PLAIN_PERSONA = { sections: [{ name: 'paper', text: 'minimal persona' }] }

/** Run the assemble hook; returns the assembled sections (baseline included). */
const runAssemble = async (ctx, agent, nextAssembly = ASK_MATT_PERSONA) => {
  let out
  await ctx.handlers['system-prompt/assemble'][0]({ sections: [] }, { agent }, async () => nextAssembly)
    .then(r => { out = r })
  return out?.sections ?? []
}
const gatesText = (sections) => sections.find(s => s.name === 'workflow:gates')?.text ?? ''

// 1. skill call arms grill mode → the contract is DELIVERED as a note (never
//    merged into the prompt), while the static baseline still rides the prompt.
{
  const ctx = makeCtx(); apply(ctx, {})
  const agent = makeAgent()
  fire(ctx, 'session/event', agent.session, { type: 'tool/call', data: { name: 'skill', arguments: '{"name":"grill-with-docs"}' } })
  const prompt = gatesText(await runAssemble(ctx, agent))
  const note = await deliverPreStep(ctx, agent)
  check('skill(grill-with-docs) arms the grill contract', note.includes('GRILL QUESTION CONTRACT'))
  check('baseline still present in the prompt', prompt.includes('WORKFLOW GATES'))
  check('the contract is NOT in the system prompt (#200 AC1)', !prompt.includes('GRILL QUESTION CONTRACT'))
  check('status-line anchor present', note.includes('现问'))
  check('answer-format anchor present', note.includes('可答：A / 按推荐 / 例外说明'))
  check('time-estimate anchor present', note.includes('≈10 秒'))
  // #202: once per TURN (a 75-step single turn used to carry the same ~200-token
  // contract on every step); a new turn re-delivers it.
  check('once per turn: second delivery in the same turn carries no contract',
    !(await deliverPreStep(ctx, agent, 1)).includes('GRILL QUESTION CONTRACT'))
  check('new turn re-delivers the contract',
    (await deliverPreStep(ctx, agent, 2)).includes('GRILL QUESTION CONTRACT'))
  // no tool-armed reminder exists here → the primary channel stays silent
  check('no stray note on a tool result', (await deliverPostExecute(ctx, agent)) === '')
}
// 1b. #202 escape hatch: `grillContractEveryStep: true` restores per-step delivery.
{
  const ctx = makeCtx(); apply(ctx, { grillContractEveryStep: true })
  const agent = makeAgent()
  fire(ctx, 'session/event', agent.session, { type: 'tool/call', data: { name: 'skill', arguments: '{"name":"grill-with-docs"}' } })
  await runAssemble(ctx, agent)
  check('everyStep: true → first same-turn delivery carries the contract',
    (await deliverPreStep(ctx, agent, 1)).includes('GRILL QUESTION CONTRACT'))
  check('everyStep: true → second same-turn delivery ALSO carries it',
    (await deliverPreStep(ctx, agent, 1)).includes('GRILL QUESTION CONTRACT'))
}
// 2. handoff prompt prefix arms grill mode (user/message)
{
  const ctx = makeCtx(); apply(ctx, {})
  const agent = makeAgent()
  await runAssemble(ctx, agent) // the persona is visible before the first step
  fire(ctx, 'session/event', agent.session, { type: 'user/message', data: { message: { content: [{ type: 'text', text: '/triage\n# Handoff — 清扫会话' }] } } })
  check('user/message /triage arms the contract', (await deliverPreStep(ctx, agent)).includes('GRILL QUESTION CONTRACT'))
}
// 3. inbox/spliced handoff arms grill mode
{
  const ctx = makeCtx(); apply(ctx, {})
  const agent = makeAgent()
  await runAssemble(ctx, agent)
  fire(ctx, 'session/event', agent.session, { type: 'agent/inbox/spliced', data: { inserted: [{ role: 'user', content: [{ type: 'text', text: '/grill-with-docs\n# Handoff — 待拍板访谈' }] }] } })
  check('inbox/spliced /grill-with-docs arms the contract', (await deliverPreStep(ctx, agent)).includes('GRILL QUESTION CONTRACT'))
}
// 4. negatives: unrelated skill call, no arming, grillContract:false, and a
//    non-ask-matt session (scope guard) — none of them DELIVERS the contract and
//    none of them leaks it into the prompt.
{
  const ctx = makeCtx(); apply(ctx, {})
  const agent = makeAgent()
  fire(ctx, 'session/event', agent.session, { type: 'tool/call', data: { name: 'skill', arguments: '{"name":"tdd"}' } })
  const prompt = gatesText(await runAssemble(ctx, agent))
  const note = await deliverPreStep(ctx, agent)
  check('unrelated skill call does NOT arm', !note.includes('GRILL QUESTION CONTRACT') && prompt.includes('WORKFLOW GATES'))
}
{
  const ctx = makeCtx(); apply(ctx, {})
  const agent = makeAgent()
  const prompt = gatesText(await runAssemble(ctx, agent))
  const note = await deliverPreStep(ctx, agent)
  check('no arming → baseline only, no note', prompt.includes('WORKFLOW GATES') && !prompt.includes('GRILL QUESTION CONTRACT') && note === '')
}
{
  const ctx = makeCtx(); apply(ctx, { grillContract: false })
  const agent = makeAgent()
  fire(ctx, 'session/event', agent.session, { type: 'tool/call', data: { name: 'skill', arguments: '{"name":"grilling"}' } })
  const prompt = gatesText(await runAssemble(ctx, agent))
  const note = await deliverPreStep(ctx, agent)
  check('grillContract:false disables the reminder', prompt.includes('WORKFLOW GATES') && !note.includes('GRILL QUESTION CONTRACT'))
}
{
  const ctx = makeCtx(); apply(ctx, {})
  const agent = makeAgent('plain-agent')
  fire(ctx, 'session/event', agent.session, { type: 'tool/call', data: { name: 'skill', arguments: '{"name":"grilling"}' } })
  const sections = await runAssemble(ctx, agent, PLAIN_PERSONA)
  const note = await deliverPreStep(ctx, agent)
  check('scope guard: non-ask-matt session gets nothing', !sections.some(s => s.name === 'workflow:gates') && note === '')
}

console.log(failures.length === 0 ? '\nALL PASS' : `\n${failures.length} FAILURES`)
process.exit(failures.length === 0 ? 0 : 1)
