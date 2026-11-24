/**
 * prompt-notes —— 会话级「提醒便签」的唯一投递面（#200）。
 *
 * 为什么需要这一层
 * ----------------
 * 前缀缓存按**请求前缀**（system + tools + messages）命中。系统提示词里任何按事件
 * 变化的内容（提醒出现/消失、实时用量读数、会话 id、时间戳）都会让其后的整段会话
 * 历史重新 prefill —— 实测：系统提示词尾部变一行，`cacheReadTokens` 从 ~300k 塌到
 * ~19k（只剩系统提示词本身），单次请求多付约 97k uncached token（#200 证据节）。
 *
 * 因此按事件触发的提醒**不进** `system-prompt/assemble`，改为「追加」形态投递：
 * 追加永远发生在请求尾部，已发前缀不受影响。
 *
 * 两个投递面
 * ----------
 * 1. `tools/post-execute`（主通道）：把便签并进**该次工具结果**的
 *    `additionalContexts`。arming 事件（rust 编辑 / push / 关票 / commit）本身就是
 *    tool call，所以提醒赶在模型看到该结果的那一步出现 —— 时机和「即时注入」等价。
 * 2. `agent/pre-step`（兜底）：纯文本触发的提醒（批宣告 / goal-sync / grill /
 *    fold-in evidence）没有工具可搭，就在下一步进入前追加一条消息。
 *
 * 用法
 * ----
 *   const queue = createNoteQueue()
 *   installNoteDelivery(ctx, queue)        // 注册两个投递面（每插件一次）
 *   queue.push(sessionOrAgent, text)       // 任何时机入队；下一次可投递点消费
 *
 * 便签是「一次性」的：`drain` 取出即清空，与 enforcer 既有的一次性提醒语义一致。
 */

/** 便签消息的前缀标记：让模型知道这是插件提醒，不是人类发言。 */
export const NOTE_PREFIX = '[workflow-note]'

const sessionIdOf = (subject) => {
  if (subject === undefined || subject === null) return undefined
  if (typeof subject === 'string') return subject
  if (typeof subject.id === 'string') return subject.id
  const id = subject.session?.id
  return typeof id === 'string' ? id : undefined
}

/**
 * 会话级便签队列。按 session id 归并，drain 取出即清空。
 */
export function createNoteQueue() {
  /** @type {Map<string, string[]>} */
  const pending = new Map()
  return {
    push(subject, text) {
      const id = sessionIdOf(subject)
      if (id === undefined || typeof text !== 'string' || text.length === 0) return false
      const list = pending.get(id)
      if (list === undefined) pending.set(id, [text])
      else if (!list.includes(text)) list.push(text)
      else return false
      return true
    },
    has(subject) {
      const id = sessionIdOf(subject)
      return id !== undefined && (pending.get(id)?.length ?? 0) > 0
    },
    /** 取出并清空；无便签时返回 null（调用方据此保持原 decision 不变）。 */
    drain(subject) {
      const id = sessionIdOf(subject)
      if (id === undefined) return null
      const list = pending.get(id)
      if (list === undefined || list.length === 0) return null
      pending.delete(id)
      return list.join('\n\n')
    },
    clear(subject) {
      const id = sessionIdOf(subject)
      if (id !== undefined) pending.delete(id)
    },
    /** 观测面：测试用，不参与投递判定。 */
    size(subject) {
      const id = sessionIdOf(subject)
      return id === undefined ? 0 : (pending.get(id)?.length ?? 0)
    },
  }
}

/** 便签 → 一条 user 消息（形状同 handoff-tool 的 followup 消息面）。 */
export function noteMessage(text, id) {
  return {
    id: id ?? `workflow-note-${Math.random().toString(36).slice(2, 10)}`,
    role: 'user',
    content: [{ type: 'text', text: `${NOTE_PREFIX} ${text}` }],
    source: { kind: 'user' },
  }
}

const withAdditional = (decision, text) => ({
  ...decision,
  additionalContexts: [...(decision?.additionalContexts ?? []), noteMessage(text)],
})

/**
 * 注册两个投递面。两个插件各注册一次（各自持有自己的队列），投递语义只在这里写一份。
 *
 * 失败面：投递永不抛出 —— 一个便签 bug 不得让工具结果或整步失败（与既有
 * `system-prompt/assemble` 的 try/catch 同纪律）。`next()` 自己的异常照常向上传播。
 */
export function installNoteDelivery(ctx, queue, options = {}) {
  const logger = options.logger
  const warn = (error) => {
    try {
      logger?.warn?.(String(error?.stack ?? error))
    } catch {
      /* logging must never break delivery */
    }
  }

  // 主通道：工具结果附加提醒（arming 事件本身就是 tool call）。
  ctx.on('tools/post-execute', async (exec, _result, next) => {
    const decision = await next()
    try {
      if (decision === undefined || decision === null) return decision
      const text = queue.drain(exec?.agent)
      if (text === null) return decision
      return withAdditional(decision, text)
    } catch (error) {
      warn(error)
      return decision
    }
  })

  // 兜底：该步进入前追加一条消息（文本触发、无工具可搭的提醒）。
  // prepend: true —— 排在其它 pre-step 过滤器之前取 next()，保证拿到最终消息面再追加。
  ctx.on(
    'agent/pre-step',
    async (payload, next) => {
      const decision = await next()
      try {
        if (decision?.kind !== 'enter' || !Array.isArray(decision.messages)) return decision
        const text = queue.drain(payload?.agent)
        if (text === null) return decision
        return { ...decision, messages: [...decision.messages, noteMessage(text)] }
      } catch (error) {
        warn(error)
        return decision
      }
    },
    { prepend: true },
  )
}
