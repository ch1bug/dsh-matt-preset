/**
 * verify-production.mjs — production-grade V-1/2/3 for dsh-workflow-enforcer,
 * runnable without a GUI session.
 *
 * Uses the REAL texts the production sessions will see:
 *   - the matt persona block, extracted from ~/.dsh/.agent-presets/matt/
 *     agent.cordis.yml (this is what makes the ask-matt marker match),
 *   - the REAL minimal persona from the shipped minimal preset (this is what
 *     scope must NOT touch),
 *   - the REAL bundle file (workflow-enforcer.mjs) this repo ships.
 *
 * V1: real matt persona + enforcer → WORKFLOW GATES baseline injected.
 * V2: real matt persona + a git push tool/call → one-shot ⚠ delivered on the
 *     TOOL-RESULT channel (`tools/post-execute` additionalContexts; #200 moved
 *     reminders out of the system prompt) and NOT present in the prompt.
 * V3: real minimal persona + enforcer → NO reminder (scope).
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import { SessionId } from '@deepseek-ai/dsh-session'
import { renderPrompt } from '@deepseek-ai/dsh-system-prompt'
import { assembleContextFor } from '@deepseek-ai/dsh-agent'
import { AgentPreset, RUNTIME, bootHarness, smokePlugins, emitSessionEvent } from './preset-harness.mjs'

import { personaPrefix } from '../lib/cordis-prefix.mjs'
const MATT_COMPOSITION = process.env.MATT_COMPOSITION ?? fileURLToPath(new URL('../agent.cordis.yml', import.meta.url))
const results = []
const ok = (name, detail = '') => results.push('  ✓ ' + name + (detail ? ' — ' + detail : ''))
const bad = (name, detail = '') => results.push('  ✗ ' + name + (detail ? ' — ' + detail : ''))

/** 路径读取包壳；文本解析只由共享入口负责。 */
async function readPersonaPrefix(path) {
  return personaPrefix(await readFile(path, 'utf8'))
}

const MATT_PERSONA = await readPersonaPrefix(MATT_COMPOSITION)

// The shipped minimal preset's persona: a `@deepseek-ai/dsh-persona` row
// inside the runtime's presets/minimal.patch.yml overlay.
const findPersona = (node) => {
  if (Array.isArray(node)) {
    for (const item of node) { const hit = findPersona(item); if (hit !== undefined) return hit }
    return undefined
  }
  if (node === null || typeof node !== 'object') return undefined
  if (node.id === 'persona' && typeof node.config?.prefix === 'string') return node.config.prefix
  for (const value of Object.values(node)) {
    const hit = findPersona(value)
    if (hit !== undefined) return hit
  }
  return undefined
}
const minimalPatch = parse(await readFile(join(RUNTIME, 'dsh-web-app', 'presets', 'minimal.patch.yml'), 'utf8'))
const MINIMAL_PERSONA = findPersona(minimalPatch)

if (!MATT_PERSONA.includes('ask-matt')) bad('precondition: real matt persona carries the ask-matt marker')
else ok('precondition: real matt persona carries the ask-matt marker', `(${MATT_PERSONA.length} chars)`)

const ctx = await bootHarness()

const smoke = async (id, persona) => {
  await ctx.plugin(AgentPreset, { id, plugins: smokePlugins(persona) })
  const handle = await ctx.agents.create({
    sessionId: SessionId('prod-' + id),
    meta: { cwd: '/tmp/dsh-prod-cwd' },
    agentOptions: { provider: 'mock', model: 'mock' },
    setup: async (agentCtx) => void await ctx.agentPresets.mount(agentCtx, id),
  })
  return handle
}
const signal = new AbortController().signal
const render = async (agent) => {
  const assembly = await ctx.systemPrompt.assemble(assembleContextFor(agent, signal))
  return renderPrompt(assembly)
}
// #200: the reminder channel. Event-driven reminders are NOTES now — the
// delivery seam is `tools/post-execute` (primary) / `agent/pre-step`
// (fallback), and the system prompt carries only the static baseline. Drive
// the real cordis waterfall so listener ordering matches production.
const deliverNotes = async (agent) => {
  const decision = await ctx.waterfall(
    'tools/post-execute',
    { name: 'note-probe', arguments: {}, agent },
    { content: [] },
    async () => ({ kind: 'accept', content: [] }),
  )
  return (decision?.additionalContexts ?? [])
    .map(m => (m.content ?? []).map(part => part?.text ?? '').join(''))
    .join('\n\n')
}

// V1: real matt persona → baseline injected.
const matt = await smoke('mattsmoke', MATT_PERSONA)
const mattAgent = matt.agent
const v1 = await render(mattAgent)
if (v1.includes('WORKFLOW GATES')) ok('V1. real matt persona → WORKFLOW GATES baseline injected')
else bad('V1. baseline with real persona', v1.slice(0, 300))

// V2: real matt persona + git push call → one-shot ⚠ on the tool-result
// channel (and NOT a prompt mutation — #200 AC1/AC2).
await emitSessionEvent(ctx, mattAgent.session, {
  type: 'tool/call',
  data: { turn: 1, step: 1, name: 'bash', arguments: JSON.stringify({ command: 'git push --dry-run origin main' }) },
})
const v2prompt = await render(mattAgent)
const v2 = await deliverNotes(mattAgent)
if (v2.includes('High-risk action detected') && v2.includes('git push --dry-run')) {
  ok('V2. real persona + git push call → one-shot ⚠ on the tool-result channel')
} else {
  bad('V2. high-risk note with real persona', v2.slice(0, 400))
}
if (!v2prompt.includes('High-risk action detected'))
  ok('V2a. the ⚠ reminder is NOT written into the system prompt (#200)')
else bad('V2a. the reminder still rewrote the system prompt', v2prompt.slice(0, 300))
const v2b = await deliverNotes(mattAgent)
if (!v2b.includes('High-risk action detected')) ok('V2b. ⚠ note consumed after delivery (no repeat)')
else bad('V2b. consumed once', v2b.slice(0, 200))
await matt.dispose()

// V3: real minimal persona → scope excludes it.
const mini = await smoke('minismoke', MINIMAL_PERSONA)
const miniAgent = mini.agent
const v3 = await render(miniAgent)
if (!v3.includes('WORKFLOW GATES')) ok('V3. real minimal persona → no reminder (scope)')
else bad('V3. scope with minimal persona', v3.slice(0, 300))
await mini.dispose()

console.log('\n=== WORKFLOW-ENFORCER PRODUCTION-GRADE VERIFY ===')
console.log(results.join('\n'))
process.exit(results.some(r => r.startsWith('  ✗')) ? 1 : 0)
