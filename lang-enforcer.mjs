/**
 * lang-enforcer — language knowledge packs for the matt preset.
 *
 * Sibling to workflow-enforcer with a STRICTLY SEPARATE mandate: the
 * workflow persona (seven gates, phase flow) is untouched — this plugin only
 * injects KNOWLEDGE POINTERS ("which skill to consult") when the project
 * speaks a language that has a pack. It never emits process instructions;
 * process belongs to the seven gates, knowledge belongs to the pack.
 *
 * Packs are declarative YAML in `lang-packs/*.yml` (adding a language = adding
 * a file, zero code):
 *
 *   language: rust
 *   detect:            # any of these project files marks the language
 *     - Cargo.toml
 *   baseline: |        # injected once per session (config.baselineMode)
 *     LANG rust — …knowledge pointers…
 *   triggers:          # regex over the serialized tool call; note fires once
 *     - surface: '\\.rs\\b'
 *       note: |
 *         ⚠ lang:rust — …
 *
 * Delivery (#200 — reminders NEVER enter the system prompt):
 *   - Session baseline: queued once on first detection, delivered as a note
 *     message at the next `agent/pre-step` (fallback channel).
 *   - Trigger notes (`\\.rs` edit / cargo output / Cargo.toml change): judged on
 *     the call that JUST ran inside `tools/post-execute`, so the note rides
 *     that very tool result (main channel).
 *   Both channels are implemented ONCE in `lib/prompt-notes.mjs`
 *   (`createNoteQueue` / `installNoteDelivery`); this plugin only decides WHY
 *   and WHEN a note is queued. Consume-once semantics are the queue's: drain
 *   takes the note and clears it, exactly like the old one-shot section.
 *
 *   The only `system-prompt/assemble` listener left is a READ-ONLY scope probe
 *   (see `inScope`): it records whether the assembled prompt carries the matt
 *   marker and returns the assembly untouched. Nothing conditional may ever be
 *   added to a section again — a section that appears/disappears mid-session
 *   restarts prefix-cache prefill for the whole conversation (#200 evidence:
 *   cacheReadTokens collapsing to the system-prompt size on every change).
 *
 * Scope: by default only where the ask-matt persona is present (same marker
 * guard as workflow-enforcer). Project override: `lang-gates.yml` in the repo
 * root — `disable: [rust]` mutes a pack for that project.
 */
import { access, readFile, readdir } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { createNoteQueue, installNoteDelivery } from './lib/prompt-notes.mjs'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'lang-enforcer'

/** Declared so the plugin only activates in a prompt-assembly stack (the
 *  assemble listener below is a read-only probe — it contributes no section). */
export const inject = ['systemPrompt']

/** The agent's working directory (0.2.0-rc runtimes put cwd on the session
 * header at creation; meta.cwd is the pre-rc field — same fallback chain as
 * workflow-enforcer.mjs). */
const sessionCwd = (agent) => agent?.session?.header?.cwd ?? agent?.session?.meta?.cwd

/** Whether this session's assembled prompt carried the matt marker (read-only
 *  probe below; the ONLY thing the assemble listener records). */
const markerSeen = new WeakMap()

/** Positive language detection is cached per session (re-checked while null). */
const detected = new WeakMap()

/** Languages whose baseline was already queued (session-once by default). */
const baselined = new WeakMap()

/** Load one pack file; returns null (with a logged warning) on bad shape. */
async function loadPack(file, logger) {
  try {
    const doc = parseYaml(await readFile(file, 'utf8'))
    if (!doc || typeof doc !== 'object') return null
    const language = String(doc.language ?? '').trim()
    const detect = (Array.isArray(doc.detect) ? doc.detect : []).map(String)
    if (!language || detect.length === 0) {
      logger.warn(`pack ${file}: missing language or detect — skipped`)
      return null
    }
    const triggers = (Array.isArray(doc.triggers) ? doc.triggers : [])
      .map(t => ({ surface: String(t?.surface ?? ''), note: String(t?.note ?? '') }))
      .filter(t => t.surface && t.note)
      .map(t => ({ ...t, re: new RegExp(t.surface) }))
    return { language, detect, baseline: String(doc.baseline ?? ''), triggers }
  } catch (error) {
    logger.warn(`pack ${file}: ${String(error?.stack ?? error)}`)
    return null
  }
}

/** Load all packs once per standing mount (packs are plugin-owned data). */
async function loadPacks(dir, logger) {
  try {
    const files = (await readdir(dir)).filter(f => /\.ya?ml$/i.test(f))
    const packs = []
    for (const f of files) packs.push(await loadPack(join(dir, f), logger))
    return packs.filter(Boolean)
  } catch (error) {
    logger.warn(`packs dir ${dir}: ${String(error?.stack ?? error)}`)
    return []
  }
}

/** Project-level override (lang-gates.yml): { disable: [rust], baseline: "off" }. */
export async function projectGates(cwd, fileName = 'lang-gates.yml') {
  if (!cwd) return null
  const path = isAbsolute(fileName) ? fileName : join(cwd, fileName)
  try {
    const doc = parseYaml(await readFile(path, 'utf8')) ?? {}
    return {
      disable: (Array.isArray(doc.disable) ? doc.disable : []).map(String),
      baselineOff: doc.baseline === 'off',
    }
  } catch {
    return null
  }
}

/** Packs whose detect files exist in the project (positive result cached). */
async function resolvePacks(agent, packs, logger) {
  const cached = detected.get(agent.session)
  if (cached !== undefined) return cached
  const cwd = sessionCwd(agent)
  if (!cwd || packs.length === 0) return []
  const hits = []
  for (const pack of packs) {
    for (const file of pack.detect) {
      try {
        await access(isAbsolute(file) ? file : join(cwd, file))
        hits.push(pack)
        break
      } catch { /* detect file absent — keep scanning */ }
    }
  }
  if (hits.length > 0) detected.set(agent.session, hits)
  return hits
}

/** Model-facing text is shown verbatim; neutralize `{{…}}` anyway so a pack
 *  note can never be mistaken for a prompt-variable reference (same convention
 *  as workflow-enforcer). */
function sanitizeNote(text) {
  return String(text).replace(/\{\{/g, '[[').replace(/\}\}/g, ']]')
}

/** Scope guard: `scope: 'all'` opts out; otherwise the assembled prompt must
 *  carry the matt marker (defensive — the bundle may be mounted more widely).
 *  `markerSeen` is written ONLY by the read-only assemble probe in `apply`. */
function inScope(agent, config) {
  if (config.scope === 'all') return true
  return agent?.session !== undefined && markerSeen.get(agent.session) === true
}

/** Packs active for this agent: scope + project gates + detect files resolved. */
async function activePacks(agent, config, packs, logger) {
  if (!inScope(agent, config)) return { hits: [], gates: null }
  const cwd = sessionCwd(agent)
  if (!cwd || packs.length === 0) return { hits: [], gates: null }
  const hits = await resolvePacks(agent, packs, logger)
  if (hits.length === 0) return { hits: [], gates: null }
  const gates = await projectGates(cwd, config.gatesFile)
  const disabled = gates?.disable ?? []
  return { gates, hits: hits.filter(pack => !disabled.includes(pack.language)) }
}

/** Queue the session baseline once (per session by default; every-turn mode
 *  re-arms on every step as before). Delivery is the fallback channel. */
async function armBaseline(agent, config, packs, logger, queue) {
  if (agent?.session === undefined) return
  const { hits, gates } = await activePacks(agent, config, packs, logger)
  if (hits.length === 0) return
  if (config.baseline === false || gates?.baselineOff) return
  const candidates = hits.filter(pack => pack.baseline.trim() !== '')
  if (candidates.length === 0) return
  const seen = baselined.get(agent.session) ?? new Set()
  const fresh = config.baselineMode === 'every-turn'
    ? candidates
    : candidates.filter(pack => !seen.has(pack.language))
  if (fresh.length === 0) return
  for (const pack of fresh) seen.add(pack.language)
  baselined.set(agent.session, seen)
  queue.push(agent, sanitizeNote(
    `[lang:${fresh.map(p => p.language).join('+')}]\n\n${fresh.map(p => p.baseline.trim()).join('\n\n')}`,
  ))
}

/** Judge the call that JUST ran; the queued note rides this same tool result.
 *  Matching stays result-agnostic (the old session/event face never looked at
 *  the result either): a `.rs` edit that failed still points at the skills. */
async function armTriggers(exec, config, packs, logger, queue) {
  const agent = exec?.agent
  if (agent?.session === undefined) return
  const { hits } = await activePacks(agent, config, packs, logger)
  if (hits.length === 0) return
  let args = exec.arguments
  if (typeof args === 'string') {
    try { args = JSON.parse(args) } catch { args = {} }
  }
  const surface = JSON.stringify({ name: exec.name, arguments: args ?? {} })
  const parts = []
  const languages = new Set()
  for (const pack of hits) {
    for (const trigger of pack.triggers) {
      if (!trigger.re.test(surface)) continue
      parts.push(trigger.note.trim())
      languages.add(pack.language)
    }
  }
  if (parts.length === 0) return
  queue.push(agent, sanitizeNote(
    `[lang:${[...languages].join('+')}]\n\n${parts.join('\n\n')}`,
  ))
}

/** Register the hooks once per standing mount. */
export function apply(ctx, config = {}) {
  const cfg = { ...config }
  const packsDir = isAbsolute(cfg.packsDir ?? '')
    ? cfg.packsDir
    : join(new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), cfg.packsDir ?? 'lang-packs')
  const logger = ctx.logger(name)
  const packsReady = loadPacks(packsDir, logger)

  // Shared note channel (#200): the delivery seams live ONLY in
  // lib/prompt-notes.mjs. Registered FIRST so its post-execute / pre-step
  // handlers are the OUTERMOST wrappers — our arm handlers below run inside
  // their `next()`, i.e. the note is queued BEFORE the delivery handler drains.
  // That ordering is what makes a trigger note ride the very tool result whose
  // call armed it (and lets the baseline leave in the same pre-step).
  const queue = createNoteQueue()
  installNoteDelivery(ctx, queue, { logger })

  // Read-only scope probe: record the marker, return the assembly UNTOUCHED.
  // This is the plugin's only system-prompt listener; it never adds a section
  // — sections must stay byte-identical for the whole session (#200 AC1/AC3).
  ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
    const assembled = await next() // downstream errors propagate untouched
    try {
      const agent = context?.agent
      if (agent?.session === undefined) return assembled
      if (markerSeen.get(agent.session) === true) return assembled
      const marker = cfg.marker ?? 'ask-matt'
      const texts = (assembled?.sections ?? []).map(section => section?.text ?? '').join('\n')
      if (texts.includes(marker)) markerSeen.set(agent.session, true)
    } catch (error) {
      logger.warn(String(error?.stack ?? error))
    }
    return assembled
  }, { prepend: true })

  // Fallback channel: the baseline leaves as a note message before this step.
  ctx.on('agent/pre-step', async (payload, next) => {
    try {
      const packs = await packsReady
      if (packs.length > 0) await armBaseline(payload?.agent, cfg, packs, logger, queue)
    } catch (error) {
      // An arming bug must never block or break the step.
      logger.warn(String(error?.stack ?? error))
    }
    return next()
  })

  // Main channel: judge the call that just executed, attach the note to its
  // result via the shared delivery handler.
  ctx.on('tools/post-execute', async (exec, _result, next) => {
    try {
      const packs = await packsReady
      if (packs.length > 0) await armTriggers(exec, cfg, packs, logger, queue)
    } catch (error) {
      logger.warn(String(error?.stack ?? error))
    }
    return next()
  })
}
