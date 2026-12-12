/**
 * verify-handoff-tool.mjs —— handoff-tool **首个守卫**（#168：模板防呆合取形态的模板面）。
 *
 * 被测面 = `handoff-tool.mjs` 导出的 `assembleHandoffDocument`（#168 起从 executeHandoff
 * 提出的可导入拼装面；#172 item1 的 tracker 回读将落在同一函数上）。执行面（真挂具、真
 * 子会话）由 `tests/verify.mjs` Track A 覆盖；本文件管模板面：
 *
 *   T0  插件面（name / inject 契约形状）
 *   T1  无产物声明 → 产出**无产物清单节**（整节缺席，不是占位行）
 *   T2  快照节含**探针实值**（与守卫用 `gitIn` 独立读出的分支/HEAD 对照；干净树 = clean；
 *       旧模板的空值标签行零在场）
 *   T3  有产物声明 → 清单行 sha256 与守卫**独立现算**一致（重复声明幂等、相对路径按 cwd 解析）
 *   T4  占位行字面（`替换本行` / `sha256:0000` / 64 零哈希 / 「无产物 → 删除本节」指令注释）
 *       在**所有**产出物零在场
 *   T5  探针失败（非仓目录）→ 「探针失败：<原因>」响亮标记，**零空壳值行**
 *   T5b 产物声明非法（空白路径 / 缺文件 / 非数组）→ 响亮拒绝，不生成核不过的清单
 *   T6  status 短读数随树态变化（干净 → untracked×1）
 *   T7  凭据 / skill 门经新拼装面照常响亮（拒绝发生在写盘/建子会话之前）
 *   T8  定向 invocation 钉首行 + 交接边界段照常携带
 *   T9  #172 票面回读（注入 reader，不打真网）：票号凭据 → 节内 = reader 实值 +
 *       「以本节为准」规约 + 「生成后漂移」标记；T9b 失败面响亮零空壳、不造转抄实值行；
 *       T9c 批次凭据 / 候选 → 整节缺席且 reader 零调用
 *   T9d #172 复审①：gh 回读器 env 过滤（GIT_* 与 GH_REPO 剥离、认证面/PATH 保留）+
 *       源码消费锚；真 execFile 的 env 子进程传递显式声明不在断言面
 *   T10 #144 AC① 已关告警：回读 state=CLOSED → ticketClosed 信号 + Number 字段 +
 *       文本行钉票面措辞（「已关闭」「重复 handoff 可能重做已完成的工作」），文档照常产出（不阻断）
 *   T11 #144 未关票不告警：state=OPEN（含小写归一读数）→ 零信号零字段零文本行
 *   T12 #144 AC② 二次告警独立：open+已交过 → 仅 duplicateTicket；closed+已交过 →
 *       两独立信号并存（closed 不吞 duplicate）；未交过 → 不误报
 *   T13 #144 AC③ 未核不阻断 + 票号提取优先级：reader 失败 → ticketCheckUnverified
 *       （带票号与原因，字段+文本行「未核…不阻断」）；批次凭据/候选 → unverified（提取不到）
 *       且 reader 零调用；凭据行优先于节内引用；批次凭据退而在定向节扫 #<n>
 *   T14 #144 AC⑤ sidebarAttached：attachToWorkspace 五分支（no-workspace / attach-error
 *       ×2 / 成功 / 机会性 skip ×2）+ sidebarFields 映射（true 也机械可断言）
 *   T15 #144 执行面接线源码锚（handedOff 探针 / 信号收集 / 记忆 add / 字段文本映射 /
 *       sidebar 消费）；⚠ declare：真执行面（真挂具、记忆跨调用、Track A）不在本守卫
 *       断言面——接线由锚 + T10–T14 真函数注入面组合钉住，显式声明
 *   T16 #1743 ① 正文手写工具自产节（4 正典标题 + 4 裸基名 + H3 + 正典前缀后缀变体 +
 *       定向节内）→ 响亮拒绝点名标题/修法；反向：围栏（含 4 反引号嵌套）、缩进码块、
 *       行内代码里的引用示例与作者自有近似标题（`## 环境快照核对结果`）不误伤
 *   T17 #1743 ② R1 票号解析：显式 `本票：#<n>` 标记压过陈旧凭据行；**批次凭据 = 无单票
 *       对象**（即使定向节只有唯一 `#<n>` 引用或带标记也不猜，回读节缺席 + 未核）；
 *       行锚凭据行不误抓前缀文字（「上票凭据：#1728」不是凭据行）；多引用不猜；
 *       代码区（围栏 4 反引号/缩进/行内）里的票号与标记不进判据
 *   T18 #1743 ③ 产物清单 sha256 跨代现算：生成 → 改文件 → 再生成，两代哈希不同且各自 =
 *       独立现算（#168 已修，本 arm 防回归）
 *   T19 #1743 ④ 交接边界含布景断言读数纪律（断言 → 现查命令 + 读数；无读数标「未核」）
 *       且工具产出携带该行（#1721 写数纪律成文）
 *
 * git 隔离：夹具仓走 `tests/isolated-git.mjs` 挂具（`fixtureEnv` + `gitIn`，`git -C` 定位、
 * env 剥 `GIT_*`）—— 与被测探针（`git -C` + 剥 `GIT_*`）同一套定位语义，夹具读数与探针
 * 读数因此可比。探针失败分支用**真非仓目录**实测，不注入假探针。#172 的 tracker 回读器
 * 反之**一律注入**（T8/T9 族）：守卫不打真网，缺省 gh 实现的两态语义由 tests/verify.mjs
 * Track A 在真挂具上断言（成功实值 / 失败原因都响亮）。
 *
 * 扰动真红（非空洞记录，字节级还原后零残留）：`.scratch/verify168/perturbation.md`、
 * `.scratch/verify172/perturbation.md`（#172）。
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

import { assembleHandoffDocument, attachToWorkspace, CREDENTIAL_FORMATS, HANDOFF_BOUNDARY, inject, name, readerEnv, sidebarFields, ticketGuardFields, ticketGuardTextLines } from '../handoff-tool.mjs'
import { fixtureEnv, gitIn } from './isolated-git.mjs'

const results = []
const ok = (label, detail = '') => results.push('  ✓ ' + label + (detail ? ' — ' + detail : ''))
const bad = (label, detail = '') => results.push('  ✗ ' + label + (detail ? ' — ' + detail : ''))

/** 取 `## <title>` 节的正文（到下一个 `\n## ` 或文末）。 */
const sectionOf = (text, title) => {
  const start = text.indexOf('## ' + title)
  if (start < 0) return ''
  const next = text.indexOf('\n## ', start)
  return text.slice(start, next < 0 ? text.length : next)
}
/** 快照节里的空壳值行：带 `: ` 标签但值为空（#168 明令禁止的旧壳形状）。 */
const emptyShells = (snapshot) => snapshot.split('\n').filter((l) => /^- [^:]+:\s*$/.test(l))
/** 旧模板的四个永远填不进去的空值标签（#168 拆除，禁止回植）。 */
const OLD_SHELL_LABELS = ['- 关键文件状态: ', '- 环境结论（', '- 已确认决策: ', '- 下一步（']
/** 旧模板的占位行字面（#168 绝迹清单）。 */
const PLACEHOLDER_LITERALS = ['替换本行', 'sha256:0000', '无产物 → 删除本节']
const sha256Of = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const tmpRoot = mkdtempSync(join(tmpdir(), 'verify-handoff-tool-'))
try {
  // ── 夹具仓（挂具隔离）：fixture-main 分支 + 一个干净提交 ─────────────────────────
  const repoDir = join(tmpRoot, 'repo')
  const bareDir = join(tmpRoot, 'not-a-repo')
  mkdirSync(repoDir)
  mkdirSync(bareDir)
  const env = fixtureEnv()
  const G = gitIn(repoDir, env)
  const die = (what, r) => {
    bad('夹具自检（不可继续）', `${what}: exit=${r.status} ${String(r.stdout || r.stderr || '').slice(0, 200)}`)
    console.log('\n=== HANDOFF-TOOL VERIFY ===')
    console.log(results.join('\n'))
    process.exit(1)
  }
  die.unless = (cond, what, r) => { if (!cond) die(what, r) }
  let r = G('init', '-q', '-b', 'fixture-main')
  die.unless(r.status === 0, 'git init', r)
  r = G('config', 'user.email', 'fixture@example.invalid')
  die.unless(r.status === 0, 'git config email', r)
  r = G('config', 'user.name', 'fixture')
  die.unless(r.status === 0, 'git config name', r)
  writeFileSync(join(repoDir, 'README.md'), '# fixture repo for the handoff-tool guard\n')
  r = G('add', '-A')
  die.unless(r.status === 0, 'git add', r)
  r = G('commit', '-qm', 'fixture seed')
  die.unless(r.status === 0, 'git commit', r)
  // 独立读数（不走被测探针）：守卫自己的对照基准
  const branch = G('rev-parse', '--abbrev-ref', 'HEAD').stdout.trim()
  const head = G('rev-parse', '--short', 'HEAD').stdout.trim()
  die.unless(branch === 'fixture-main' && head.length >= 7, '夹具读数', r)

  const BODY = '候选交接验证正文：只写本会话现场事实。\n\n## 未验面\n\n- 守卫断言面已跑；GUI 侧子会话渲染未验（本守卫不建子会话）。'
  const docs = [] // T4 的占位行扫描面：所有产出物都进这里

  // ── T0 插件面 ─────────────────────────────────────────────────────────────────
  if (name === 'handoff-tool' && JSON.stringify(inject) === JSON.stringify(['tools', 'agents', 'agentPresets'])) {
    ok(`T0. 插件面（name=${name}；inject=${inject.join('/')}）`)
  } else {
    bad('T0. 插件面', `name=${JSON.stringify(name)} inject=${JSON.stringify(inject)}`)
  }

  // ── T1 + T2：无产物候选交接（干净树）──────────────────────────────────────────
  const doc1 = await assembleHandoffDocument(BODY, { cwd: repoDir })
  docs.push(doc1)
  if (!doc1.includes('产物清单') && !/sha256:[0-9a-f]/.test(doc1)) {
    ok('T1. 无产物声明 → 产出无产物清单节（整节缺席，无任何 sha256 行）')
  } else {
    bad('T1. 无产物声明 → 无产物清单节', '产出物含 产物清单/sha256 —— 占位行形态回潮')
  }
  {
    const snapshot = sectionOf(doc1, '环境快照（起手式验证）')
    const shells = emptyShells(snapshot)
    const oldLabels = OLD_SHELL_LABELS.filter((l) => snapshot.includes(l))
    const boundaryThere = doc1.includes('## 交接边界（首轮必读）') && doc1.includes('不是本会话的任务指令')
    if (snapshot === '') {
      bad('T2. 快照节含探针实值', '产出物无「## 环境快照」节')
    } else if (snapshot.includes(`- 分支/HEAD: ${branch} @ ${head}`) && snapshot.includes('- 工作树: clean')
      && !snapshot.includes('探针失败') && shells.length === 0 && oldLabels.length === 0 && boundaryThere) {
      ok('T2. 快照节含探针实值（对照 gitIn 独立读数）+ 干净树 clean + 旧空值标签零在场 + 边界段在场',
        `- 分支/HEAD: ${branch} @ ${head}`)
    } else {
      bad('T2. 快照节含探针实值', JSON.stringify({ snapshot, shells, oldLabels, boundaryThere, expect: `${branch} @ ${head}` }))
    }
  }

  // ── T6：树态变脏 → status 短读数跟随 ─────────────────────────────────────────
  writeFileSync(join(repoDir, 'notes-draft.txt'), 'untracked draft\n')
  const doc6 = await assembleHandoffDocument(BODY, { cwd: repoDir })
  docs.push(doc6)
  {
    const worktreeLine = sectionOf(doc6, '环境快照（起手式验证）').split('\n').find((l) => l.startsWith('- 工作树: ')) ?? ''
    if (worktreeLine.includes('untracked×1') && worktreeLine.includes('1 行变更')) {
      ok('T6. status 短读数随树态变化（clean → untracked×1）', worktreeLine.slice(0, 90))
    } else {
      bad('T6. status 短读数随树态变化', worktreeLine)
    }
  }

  // ── T3：有产物 → 清单行哈希 = 守卫独立现算 ───────────────────────────────────
  mkdirSync(join(repoDir, 'utils'), { recursive: true })
  mkdirSync(join(repoDir, 'evidence'), { recursive: true })
  writeFileSync(join(repoDir, 'utils', 'slug.js'), 'export const slugify = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")\n')
  writeFileSync(join(repoDir, 'evidence', 'green.txt'), 'verify-all quick set exit 0\n')
  const expectSha = {
    'utils/slug.js': sha256Of(join(repoDir, 'utils', 'slug.js')),
    'evidence/green.txt': sha256Of(join(repoDir, 'evidence', 'green.txt')),
  }
  // 同一文件以相对形态 + 绝对形态 + 重复共声明 4 次：归一化后必须幂等成 2 行（#168 复审 F3）
  const doc3 = await assembleHandoffDocument(BODY, {
    cwd: repoDir,
    artifacts: ['utils/slug.js', 'evidence/green.txt', 'utils/slug.js', join(repoDir, 'utils', 'slug.js')],
  })
  docs.push(doc3)
  {
    const manifest = sectionOf(doc3, '产物清单（子会话逐条机械校验）')
    const lines = [...manifest.matchAll(/^- `([^`]+)` sha256:([0-9a-f]{64})$/gm)].map((m) => [m[1], m[2]])
    const dupGone = manifest.split('\n').filter((l) => l.startsWith('- `') && l.includes('utils/slug.js')).length === 1
    const allMatch = lines.length === 2 && lines.every(([p, h]) => expectSha[p] === h)
    if (manifest === '') {
      bad('T3. 有产物 → 清单行 sha256 现算实值', '声明了两个产物，产出物仍无产物清单节')
    } else if (allMatch && dupGone) {
      ok('T3. 有产物 → 清单行 sha256 与独立现算一致（相对/绝对声明归一幂等成 2 行，行路径为相对形态）',
        lines.map(([p, h]) => `${p}=${h.slice(0, 12)}…`).join(' '))
    } else {
      bad('T3. 有产物 → 清单行 sha256 现算实值', JSON.stringify({ lines, expectSha, dupGone }))
    }
  }

  // ── T4：占位行字面在所有产出物零在场 ─────────────────────────────────────────
  {
    const offenders = []
    for (const [i, doc] of docs.entries()) {
      for (const lit of PLACEHOLDER_LITERALS) {
        if (doc.includes(lit)) offenders.push(`doc#${i}: ${lit}`)
      }
      if (/sha256:0{64}/.test(doc)) offenders.push(`doc#${i}: sha256:0{64}`)
    }
    if (offenders.length === 0 && docs.length >= 3) {
      ok(`T4. 占位行字面零在场（${docs.length} 份产出物 × ${PLACEHOLDER_LITERALS.length} 字面 + 64 零哈希）`)
    } else {
      bad('T4. 占位行字面零在场', offenders.length > 0 ? offenders.join(' ｜ ') : `产出物只有 ${docs.length} 份（扫描面不足，不报假绿）`)
    }
  }

  // ── T5：探针失败 → 响亮标记 + 零空壳（真非仓目录）────────────────────────────
  {
    const doc5 = await assembleHandoffDocument(BODY, { cwd: bareDir })
    docs.push(doc5)
    const snapshot = sectionOf(doc5, '环境快照（起手式验证）')
    const branchLine = snapshot.split('\n').find((l) => l.startsWith('- 分支/HEAD: ')) ?? ''
    const worktreeLine = snapshot.split('\n').find((l) => l.startsWith('- 工作树: ')) ?? ''
    const bothLoud = branchLine.includes('探针失败：') && worktreeLine.includes('探针失败：')
      && branchLine.slice('- 分支/HEAD: 探针失败：'.length).trim().length > 0
      && worktreeLine.slice('- 工作树: 探针失败：'.length).trim().length > 0
    const reallyBare = !existsSync(join(bareDir, '.git'))
    if (bothLoud && emptyShells(snapshot).length === 0 && reallyBare) {
      ok('T5. 探针失败（非仓目录）→ 两个值都是「探针失败：<非空原因>」，零空壳值行',
        branchLine.slice(0, 80))
    } else {
      bad('T5. 探针失败 → 响亮标记', JSON.stringify({ branchLine, worktreeLine, reallyBare }))
    }
  }

  // ── T5b：产物声明非法 → 响亮拒绝 ─────────────────────────────────────────────
  {
    const rejects = []
    const expectReject = async (label, artifacts, needle) => {
      try {
        await assembleHandoffDocument(BODY, { cwd: repoDir, artifacts })
        rejects.push(`${label}: 未拒绝`)
      } catch (error) {
        if (!String(error?.message ?? error).includes(needle)) {
          rejects.push(`${label}: 报错不含「${needle}」—— ${String(error?.message ?? error).slice(0, 120)}`)
        }
      }
    }
    await expectReject('路径含空白', ['has space.txt'], '空白/反引号/星号')
    await expectReject('路径含反引号', ['a`b.txt'], '空白/反引号/星号')
    await expectReject('缺文件', ['missing-file.bin'], '现算哈希失败')
    await expectReject('非数组', 'utils/slug.js', 'path 字符串数组')
    await expectReject('空串项', [''], '非空 path 字符串')
    // 基准目录之外（#168 复审 F3）：绝对路径无法归一化 → 响亮拒绝——verifyManifest 按
    // join(rootDir, rel) 解析，绝对路径 rel 会假失真，不进清单。
    writeFileSync(join(bareDir, 'outside-artifact.txt'), 'outside the fixture repo cwd\n')
    await expectReject('基准目录外绝对路径', [join(bareDir, 'outside-artifact.txt')], '归一化')
    // 显式空数组 = 无产物：整节缺席（与 T1 同形）
    const docEmpty = await assembleHandoffDocument(BODY, { cwd: repoDir, artifacts: [] })
    docs.push(docEmpty)
    if (rejects.length === 0 && !docEmpty.includes('产物清单')) {
      ok('T5b. 产物声明非法逐条响亮拒绝（空白/反引号/缺文件/非数组/空串/基准目录外）+ 空数组 = 整节缺席')
    } else {
      bad('T5b. 产物声明非法 → 响亮拒绝', rejects.join(' ｜ ') + (docEmpty.includes('产物清单') ? ' ｜ 空数组仍生成清单节' : ''))
    }
  }

  // ── T7：凭据 / skill 门经新拼装面照常响亮 ────────────────────────────────────
  {
    const rejects = []
    try {
      await assembleHandoffDocument('正文\n\n## 本会话任务（human 已定向）\n\n- verify-ticket（无凭据行）', { skill: 'implement' })
      rejects.push('定向缺凭据: 未拒绝')
    } catch (error) {
      if (!String(error?.message ?? error).includes('凭据')) rejects.push('定向缺凭据: 报错不含「凭据」')
    }
    try {
      await assembleHandoffDocument('候选正文（无定向节）', { skill: 'implement' })
      rejects.push('候选带 skill: 未拒绝')
    } catch (error) {
      if (!String(error?.message ?? error).includes('skill')) rejects.push('候选带 skill: 报错不含「skill」')
    }
    if (rejects.length === 0) {
      ok('T7. 凭据 / skill 门照常响亮（凭据字面 = CREDENTIAL_FORMATS 单点）',
        `${CREDENTIAL_FORMATS.batch} / ${CREDENTIAL_FORMATS.ticket}`)
    } else {
      bad('T7. 凭据 / skill 门', rejects.join(' ｜ '))
    }
  }

  // ── T8：定向 invocation 钉首行 + 定向节透传（注入 reader：守卫不打真网）───────
  {
    const doc8 = await assembleHandoffDocument(
      '定向验证正文。\n\n## 本会话任务（human 已定向）\n\n- verify-ticket\n- 凭据：#168（已落票，票 open）',
      { skill: 'implement', cwd: repoDir, trackerReader: async () => ({ ok: false, reason: 'T8 注入 reader：不回读' }) },
    )
    docs.push(doc8)
    const passThrough = doc8.includes('## 本会话任务（human 已定向）') && doc8.includes('凭据：#168')
    const pinned = doc8.startsWith('/implement\n\n# Handoff')
    if (passThrough && pinned) {
      ok('T8. 定向 invocation 钉首行（/implement → # Handoff）+ 定向节与凭据行透传')
    } else {
      bad('T8. 定向 invocation / 定向节透传', JSON.stringify({ pinned, passThrough, head: doc8.slice(0, 60) }))
    }
  }

  // ── T9：#172 票面回读（注入 reader，不打真网）────────────────────────────────
  // T9  成功面：票号凭据 → 节内值行 = reader 实值（转抄值被规约行裁定：以本节为准）+
  //          「生成后漂移」标记在场；tool 不改正文（转抄行透传，判定交给节）。
  // T9b 失败面：「回读失败：<非空原因>」响亮标记 + 实读规约，零空壳、不造转抄实值行。
  // T9c 无对象面：批次凭据 / 候选交接 → 整节缺席，且 reader **零调用**（reader 被调即炸）。
  {
    const reads = []
    const fakeReader = async (ticket, cwd) => {
      reads.push({ ticket, cwd })
      return {
        ok: true,
        fields: {
          number: ticket,
          title: '回读实值标题（tracker 单源）',
          state: 'OPEN',
          labels: 'enhancement, ready-for-agent',
          url: 'https://tracker.invalid/issues/' + ticket,
        },
      }
    }
    const doc9 = await assembleHandoffDocument(
      '定向验证正文（#172 回读）。\n\n## 本会话任务（human 已定向）\n\n- verify-ticket\n'
      + '- 转抄标签：P0, ready-for-human（与 tracker 相反的转抄——扰动面）\n- 凭据：#171（已落票，票 open）',
      { skill: 'implement', cwd: repoDir, trackerReader: fakeReader },
    )
    docs.push(doc9)
    {
      const section = sectionOf(doc9, '票面回读（tracker 实读，#172）')
      const afterDirected = doc9.indexOf('## 票面回读') > doc9.indexOf('## 本会话任务（human 已定向）')
      const beforeSnapshot = doc9.indexOf('## 票面回读') < doc9.indexOf('## 环境快照')
      const valuesFromReader = section.includes('- 标题: 回读实值标题（tracker 单源）')
        && section.includes('- 状态: OPEN')
        && section.includes('- 标签: enhancement, ready-for-agent')
        && section.includes('- URL: https://tracker.invalid/issues/171')
      const transcriptionRuled = !section.includes('P0, ready-for-human') && doc9.includes('转抄标签：P0, ready-for-human')
        && section.includes('以本节为准')
      const driftMarked = section.includes('生成后漂移') && section.includes('以实读')
      const readerCalled = reads.length === 1 && reads[0].ticket === '171' && reads[0].cwd === repoDir
      if (section !== '' && afterDirected && beforeSnapshot && valuesFromReader && transcriptionRuled
        && driftMarked && readerCalled && emptyShells(section).length === 0) {
        ok('T9. 票号凭据 → 票面回读节 = reader 实值（转抄值被「以本节为准」裁定，正文透传）+ 生成后漂移标记 + 节序在定向节后快照前',
          `ticket=#${reads[0].ticket}`)
      } else {
        bad('T9. 票面回读成功面', JSON.stringify({ section: section.slice(0, 240), afterDirected, beforeSnapshot, valuesFromReader, transcriptionRuled, driftMarked, readerCalled }))
      }
    }
    const doc9b = await assembleHandoffDocument(
      '定向验证正文（回读失败面）。\n\n## 本会话任务（human 已定向）\n\n- verify-ticket\n- 凭据：#42（已落票，票 open）',
      { skill: 'implement', cwd: repoDir, trackerReader: async () => ({ ok: false, reason: '（注入）tracker 不可达' }) },
    )
    docs.push(doc9b)
    {
      const section = sectionOf(doc9b, '票面回读（tracker 实读，#172）')
      const loud = section.includes('- 回读失败：（注入）tracker 不可达')
        && section.includes('实读') && section.includes('不做机械背书')
      // 失败面不造实值：转抄值不冒充回读值（不静默降级）
      const noFakeValues = !section.includes('- 标题: ') && !section.includes('- 标签: ')
      if (section !== '' && loud && noFakeValues && emptyShells(section).length === 0) {
        ok('T9b. 回读失败 → 「回读失败：<非空原因>」响亮标记 + 实读规约，零空壳、不造转抄实值行')
      } else {
        bad('T9b. 票面回读失败面', JSON.stringify({ section: section.slice(0, 240), loud, noFakeValues }))
      }
    }
    {
      let calls = 0
      const explodingReader = async () => { calls += 1; throw new Error('无票号凭据不得触发回读') }
      const batchDoc = await assembleHandoffDocument(
        `定向验证正文（批次凭据）。\n\n## 本会话任务（human 已定向）\n\n- verify-ticket\n- ${CREDENTIAL_FORMATS.batch}（.scratch/batch-state.md 在案）`,
        { skill: 'implement', cwd: repoDir, trackerReader: explodingReader },
      )
      docs.push(batchDoc)
      const candidateDoc = await assembleHandoffDocument(BODY, { cwd: repoDir, trackerReader: explodingReader })
      docs.push(candidateDoc)
      // #1743 ② 证据面：批次凭据 + 正文**其它位置**（定向节之外）的 #<n> → 不造回读节、
      // reader 零调用（#144 把扫描面收进定向节后此路径已修；本 arm 防回归）。
      const bodyRefDoc = await assembleHandoffDocument(
        `定向验证正文（批次凭据，正文别处引用 #999）。\n\n## 本会话任务（human 已定向）\n\n- verify-ticket\n- ${CREDENTIAL_FORMATS.batch}（.scratch/batch-state.md 在案）\n\n## 现场事实\n\n- 复用 #999 的机器（正文引用，不是本票）`,
        { skill: 'implement', cwd: repoDir, trackerReader: explodingReader },
      )
      docs.push(bodyRefDoc)
      if (!batchDoc.includes('票面回读') && !candidateDoc.includes('票面回读') && !bodyRefDoc.includes('票面回读') && calls === 0) {
        ok('T9c. 批次凭据 / 候选交接 / 批次+正文别处引用 → 回读节整节缺席且 reader 零调用（无 tracker 对象不造该节）')
      } else {
        bad('T9c. 无票号凭据面', JSON.stringify({ batch: batchDoc.includes('票面回读'), candidate: candidateDoc.includes('票面回读'), bodyRef: bodyRefDoc.includes('票面回读'), calls }))
      }
    }
    // T9d（#172 复审①）：gh 回读器的 env 过滤面——GIT_*（GIT_DIR/GIT_WORK_TREE 会劫持 gh
    // 内部 git remote 解析）与 GH_REPO（静默覆盖 gh 仓库定位 → 读到别的 tracker 的同号票
    // 还顶着机械背书）必须被剥；认证面 GH_TOKEN/GH_HOST 与 PATH 必须保留。
    // 断言两级：① readerEnv 函数本身（真函数真行为）；② 源码消费锚 `env: readerEnv(process.env)`
    // 在 ghTicketReader 的 execFile options 里（同 O7b 钉 HANDOFF_BOUNDARY 消费的手法）。
    // ⚠ declare：真 execFile 把过滤后 env 传给子进程这一层不在守卫断言面（守卫注入 reader
    // 不走真 execFile）——靠源码锚 + 函数级断言组合钉住，不是「已完整验证子进程 env」。
    {
      const filtered = readerEnv({ GIT_DIR: 'x', GIT_WORK_TREE: 'y', GIT_INDEX_FILE: 'z', GH_REPO: 'o/r', GH_TOKEN: 't', GH_HOST: 'h', PATH: 'p', HOME: 'hd' })
      const stripped = !('GIT_DIR' in filtered) && !('GIT_WORK_TREE' in filtered) && !('GIT_INDEX_FILE' in filtered) && !('GH_REPO' in filtered)
      const kept = filtered.GH_TOKEN === 't' && filtered.GH_HOST === 'h' && filtered.PATH === 'p' && filtered.HOME === 'hd'
      const consumed = readFileSync(join(REPO, 'handoff-tool.mjs'), 'utf8').includes('{ timeout: GH_TICKET_TIMEOUT_MS, windowsHide: true, cwd, env: readerEnv(process.env) }')
      if (stripped && kept && consumed) {
        ok('T9d. gh 回读器 env 过滤（#110 同族，复审①）：GIT_*/GH_REPO 剥离、GH_TOKEN/GH_HOST/PATH 保留 + 源码消费锚在场')
      } else {
        bad('T9d. gh 回读器 env 过滤', JSON.stringify({ stripped, kept, consumed }))
      }
    }
  }

  // ── T10–T13：#144 调用前防呆（注入 reader / handedOff 记忆探针，不打真网）─────────
  // 判定落点 = 拼装面 buildTicketSection（与 #172 回读共用一次读取）；信号经
  // ticketGuardSignals 收集器带出，ticketGuardFields/ticketGuardTextLines 是同一映射的
  // 消费面（executeHandoff 用它组装返回值）——守卫直接断言「信号 → 字段/文本」端到端。
  {
    const openRead = (n) => async () => ({ ok: true, fields: { number: n, title: `在办票 ${n}（fixture）`, state: 'OPEN', labels: 'enhancement', url: `https://tracker.invalid/issues/${n}` } })
    const closedRead = (n) => async () => ({ ok: true, fields: { number: n, title: `已关票 ${n}（fixture）`, state: 'CLOSED', labels: 'enhancement', url: `https://tracker.invalid/issues/${n}` } })
    const directedBody = (n) => `定向验证正文（#144）。\n\n## 本会话任务（human 已定向）\n\n- verify-ticket\n- 凭据：#${n}（已落票）`

    // T10（AC①）：已关票 → ticketClosed 信号 + Number 字段 + 文本行钉票面措辞；文档照常
    // 产出（不阻断——告警不是拦截）且回读节状态行 = tracker 实值 CLOSED。
    {
      const signals10 = []
      const doc10 = await assembleHandoffDocument(directedBody(140), { skill: 'implement', cwd: repoDir, trackerReader: closedRead(140), ticketGuardSignals: signals10 })
      docs.push(doc10)
      const fields = ticketGuardFields(signals10)
      const lines = ticketGuardTextLines(signals10)
      const closed = signals10.find((s) => s?.kind === 'ticketClosed')
      const stateLine = sectionOf(doc10, '票面回读（tracker 实读，#172）').split('\n').find((l) => l.startsWith('- 状态: ')) ?? ''
      const pass = closed?.ticket === '140'
        && fields.ticketClosed === 140 && !('duplicateTicket' in fields) && !('ticketCheckUnverified' in fields)
        && lines.length === 1 && lines[0].includes('已关闭') && lines[0].includes('重复 handoff 可能重做已完成的工作')
        && stateLine === '- 状态: CLOSED' && doc10.includes('## 交接边界（首轮必读）')
      if (pass) {
        ok('T10. 已关票 → ticketClosed 字段（结构化，AC①）+ 文本行钉「已关闭…重复 handoff 可能重做已完成的工作」+ 文档照常产出（不阻断）', fields.ticketClosed === 140 ? 'ticketClosed=140' : JSON.stringify(fields))
      } else {
        bad('T10. 已关票告警', JSON.stringify({ signals: signals10, fields, lines, stateLine }))
      }
    }

    // T11：未关票**不**告警——open（含小写归一读数）零信号零字段零文本行（扰动断言之一）。
    {
      const signals11 = []
      const doc11 = await assembleHandoffDocument(directedBody(141), { skill: 'implement', cwd: repoDir, trackerReader: openRead(141), ticketGuardSignals: signals11 })
      docs.push(doc11)
      const signals11b = []
      const doc11b = await assembleHandoffDocument(directedBody(141), { skill: 'implement', cwd: repoDir, trackerReader: async () => ({ ok: true, fields: { number: '141', title: 't', state: 'open', labels: 'l', url: 'u' } }), ticketGuardSignals: signals11b })
      docs.push(doc11b)
      const pass = signals11.length === 0 && signals11b.length === 0
        && Object.keys(ticketGuardFields(signals11)).length === 0 && ticketGuardTextLines(signals11).length === 0
        && sectionOf(doc11, '票面回读（tracker 实读，#172）').includes('- 状态: OPEN')
      if (pass) {
        ok('T11. 未关票不告警（OPEN/小写 open 零信号、零字段、零文本行——正常态零噪音）')
      } else {
        bad('T11. 未关票不告警', JSON.stringify({ open: signals11, lowerOpen: signals11b }))
      }
    }

    // T12（AC②）：二次告警与已关是**两个独立信号**——open+已交过 → 仅 duplicateTicket；
    // closed+已交过 → 两信号并存（closed 不吞 duplicate，反之亦然）。
    {
      const signals12a = []
      const doc12a = await assembleHandoffDocument(directedBody(142), { skill: 'implement', cwd: repoDir, trackerReader: openRead(142), handedOff: () => true, ticketGuardSignals: signals12a })
      docs.push(doc12a)
      const fields12a = ticketGuardFields(signals12a)
      const signals12b = []
      const doc12b = await assembleHandoffDocument(directedBody(142), { skill: 'implement', cwd: repoDir, trackerReader: closedRead(142), handedOff: () => true, ticketGuardSignals: signals12b })
      docs.push(doc12b)
      const fields12b = ticketGuardFields(signals12b)
      const pass = signals12a.length === 1 && signals12a[0]?.kind === 'duplicateTicket' && signals12a[0]?.ticket === '142'
        && fields12a.duplicateTicket === 142 && !('ticketClosed' in fields12a) && !('ticketCheckUnverified' in fields12a)
        && signals12b.length === 2 && fields12b.ticketClosed === 142 && fields12b.duplicateTicket === 142
        && ticketGuardTextLines(signals12b).some((l) => l.includes('同票重复调用'))
      if (pass) {
        ok('T12. 二次告警独立（AC②）：open+已交过仅 duplicateTicket；closed+已交过两独立信号并存（Number 字段各自可断言）')
      } else {
        bad('T12. 二次告警独立', JSON.stringify({ openPlusSeen: { signals: signals12a, fields: fields12a }, closedPlusSeen: { signals: signals12b, fields: fields12b } }))
      }
    }

    // T13（AC③ + brief 提取优先级）：未核不阻断——reader 失败 → ticketCheckUnverified
    // （带票号与原因）；批次凭据 / 候选 → unverified 且 reader 零调用；
    // 提取优先级 = 行锚凭据行 > 定向节内引用（R1：批次凭据无单票对象，不按引用猜）。
    {
      const signals13a = []
      const doc13a = await assembleHandoffDocument(directedBody(143), { skill: 'implement', cwd: repoDir, trackerReader: async () => ({ ok: false, reason: '（T13）gh 不可达' }), ticketGuardSignals: signals13a })
      docs.push(doc13a)
      const fields13a = ticketGuardFields(signals13a)
      const lines13a = ticketGuardTextLines(signals13a)
      const unv = signals13a.find((s) => s?.kind === 'ticketCheckUnverified')

      const signals13b = []
      let calls13b = 0
      const doc13b = await assembleHandoffDocument(
        `定向验证正文（批次凭据）。\n\n## 本会话任务（human 已定向）\n\n- verify-ticket\n- ${CREDENTIAL_FORMATS.batch}（.scratch/batch-state.md 在案）`,
        { skill: 'implement', cwd: repoDir, trackerReader: async () => { calls13b += 1; return { ok: true, fields: { number: '0', title: 't', state: 'OPEN', labels: 'l', url: 'u' } } }, ticketGuardSignals: signals13b },
      )
      docs.push(doc13b)
      const unv13b = signals13b.find((s) => s?.kind === 'ticketCheckUnverified')

      const signals13c = []
      let calls13c = 0
      const doc13c = await assembleHandoffDocument(BODY, { cwd: repoDir, trackerReader: async () => { calls13c += 1; return { ok: true, fields: { number: '0', title: 't', state: 'OPEN', labels: 'l', url: 'u' } } }, ticketGuardSignals: signals13c })
      docs.push(doc13c)
      const unv13c = signals13c.find((s) => s?.kind === 'ticketCheckUnverified')

      // 13d 凭据行优先：凭据 #145 在场时，节内另一引用 #999 不得盖过它
      const seen13d = []
      const doc13d = await assembleHandoffDocument(
        '定向验证正文。\n\n## 本会话任务（human 已定向）\n\n- 上下文引用：#999\n- 凭据：#145（已落票）',
        { skill: 'implement', cwd: repoDir, trackerReader: async (t) => { seen13d.push(t); return { ok: true, fields: { number: t, title: 't', state: 'OPEN', labels: 'l', url: 'u' } } }, ticketGuardSignals: [] },
      )
      docs.push(doc13d)
      // 13e 批次凭据 + 定向节内唯一引用 #146 → **无单票对象**：不按引用猜票（R1 spec B），
      //     reader 零调用、回读节缺席、未核原因点名批次定向。
      const seen13e = []
      const signals13e = []
      const doc13e = await assembleHandoffDocument(
        `定向验证正文。\n\n## 本会话任务（human 已定向）\n\n- ${CREDENTIAL_FORMATS.batch}（.scratch/batch-state.md 在案）\n- 延续 #146 的收尾`,
        { skill: 'implement', cwd: repoDir, trackerReader: async (t) => { seen13e.push(t); return { ok: true, fields: { number: t, title: 't', state: 'OPEN', labels: 'l', url: 'u' } } }, ticketGuardSignals: signals13e },
      )
      docs.push(doc13e)
      const unv13e = signals13e.find((s) => s?.kind === 'ticketCheckUnverified')

      const pass = unv?.ticket === '143' && String(unv?.reason).includes('（T13）gh 不可达')
        && fields13a.ticketCheckUnverified === String(unv?.reason) && !('ticketClosed' in fields13a)
        && lines13a.length === 1 && lines13a[0].includes('未核') && lines13a[0].includes('不阻断')
        && calls13b === 0 && signals13b.length === 1 && unv13b?.ticket === undefined && String(unv13b?.reason).includes('无单票对象')
        && calls13c === 0 && signals13c.length === 1 && String(unv13c?.reason).includes('无定向节')
        && seen13d.length === 1 && seen13d[0] === '145'
        && seen13e.length === 0 && !doc13e.includes('票面回读') && String(unv13e?.reason ?? '').includes('批次定向无单票对象')
      if (pass) {
        ok('T13. 未核不阻断（AC③）：reader 失败 → unverified 带票号原因（字段+「未核…不阻断」文本行）；批次（含唯一引用）/候选 → unverified 且 reader 零调用；提取 = 行锚凭据行优先于节内引用')
      } else {
        bad('T13. 未核与提取优先级', JSON.stringify({ unv, fields13a, lines13a, calls13b, unv13b, calls13c, unv13c, seen13d, seen13e, unv13e }))
      }
    }
  }

  // ── T14：#144 AC⑤ attachToWorkspace 失败提升为模型可见（fake ctx，无真挂具）────────
  {
    const warns = []
    const fakeCtx = (registry) => ({
      get: (n) => (n === 'workspaceRegistry' ? registry : undefined),
      logger: { warn: (m) => warns.push(String(m)) },
    })
    const okRegistry = { resolveByPath: async () => ({ attachSession: async () => {} }) }
    const attachThrows = { resolveByPath: async () => ({ attachSession: async () => { throw new Error('（T14）attach 炸') } }) }
    const resolveThrows = { resolveByPath: async () => { throw new Error('（T14）resolve 炸') } }
    const noWsRegistry = { resolveByPath: async () => undefined }
    const rOk = await attachToWorkspace(fakeCtx(okRegistry), 'sid', repoDir)
    const warnsBeforeNoWs = warns.length
    const rNoWs = await attachToWorkspace(fakeCtx(noWsRegistry), 'sid', repoDir)
    const rErr1 = await attachToWorkspace(fakeCtx(attachThrows), 'sid', repoDir)
    const rErr2 = await attachToWorkspace(fakeCtx(resolveThrows), 'sid', repoDir)
    const rNoReg = await attachToWorkspace(fakeCtx(undefined), 'sid', repoDir)
    const rNoCwd = await attachToWorkspace(fakeCtx(okRegistry), 'sid', undefined)
    const fOk = sidebarFields(rOk)
    const fNoWs = sidebarFields(rNoWs)
    const fErr = sidebarFields(rErr1)
    const fSkip = sidebarFields(rNoReg)
    const pass = rOk?.attached === true
      && rNoWs?.attached === false && rNoWs?.reason === 'no-workspace'
      && rErr1?.attached === false && rErr1?.reason === 'attach-error'
      && rErr2?.attached === false && rErr2?.reason === 'attach-error'
      && rNoReg === undefined && rNoCwd === undefined
      && warns.length > warnsBeforeNoWs // 失败面日志照旧（返回值是新增模型可见面，不替代日志）
      && fOk.sidebarAttached === true && !('sidebarAttachReason' in fOk)
      && fNoWs.sidebarAttached === false && fNoWs.sidebarAttachReason === 'no-workspace'
      && fErr.sidebarAttached === false && fErr.sidebarAttachReason === 'attach-error'
      && Object.keys(fSkip).length === 0
    if (pass) {
      ok('T14. attachToWorkspace 五分支 + sidebarFields 映射（AC⑤）：no-workspace / attach-error（两 throw 面）/ 成功 / 机会性 skip×2（无 registry、无 cwd → 零字段）；成功也机械可断言（sidebarAttached: true）')
    } else {
      bad('T14. sidebarAttached', JSON.stringify({ rOk, rNoWs, rErr1, rErr2, rNoReg, rNoCwd, fOk, fNoWs, fErr, fSkip, warns: warns.length }))
    }
  }

  // ── T15：#144 执行面接线源码锚（executeHandoff 需真挂具，接线用锚钉住）─────────────
  // ⚠ declare：真执行面（真挂具上的记忆跨调用行为、返回字段实际出现）不在本守卫断言面
  // （Track A 未扩）——接线靠本锚 + T10–T14 的真函数注入面组合钉住，显式声明。
  {
    const src = readFileSync(join(REPO, 'handoff-tool.mjs'), 'utf8')
    const anchors = {
      memoryDeclared: src.includes('const HANDOFF_TICKET_MEMORY = new WeakMap()'),
      probeInjected: src.includes('handedOff: (ticket) => handedOffTickets.has(ticket)'),
      // signalsCollected 用含逗号的 shorthand 实传字面（#144 复审④：裸词会被注释残留命中，
      // 10 处→弱锚；`ticketGuardSignals,` 在源码恰 1 处 = executeHandoff 实传给 assemble 的行）
      signalsCollected: src.includes('ticketGuardSignals,'),
      memoryRecorded: src.includes("if (typeof event?.ticket === 'string') handedOffTickets.add(event.ticket)"),
      fieldsMapped: src.includes('...ticketGuardFields(ticketGuardSignals)'),
      textMapped: src.includes('...ticketGuardTextLines(ticketGuardSignals)'),
      sidebarConsumed: src.includes('const sidebar = await attachToWorkspace(ctx, handle.agent.session.id, header?.cwd)')
        && src.includes('...sidebarFields(sidebar)')
        && src.includes('sidebar?.attached === false'),
      schemaFields: src.includes('ticketClosed: { type: \'number\' }') && src.includes('duplicateTicket: { type: \'number\' }')
        && src.includes('ticketCheckUnverified: { type: \'string\' }') && src.includes('sidebarAttached: { type: \'boolean\' }'),
    }
    const missing = Object.entries(anchors).filter(([, v]) => !v).map(([k]) => k)
    if (missing.length === 0) {
      ok('T15. 执行面接线源码锚（记忆声明/探针注入/信号收集/拼装后记忆 add/字段文本映射/sidebar 消费/schema 字段）')
    } else {
      bad('T15. 执行面接线源码锚', `missing: ${missing.join(', ')}`)
    }
  }
  // ── T16（#1743 ①）：正文手写工具自产节 → 响亮拒绝（双节并存的根因面）────────────
  // 判据：正典标题 / 裸基名 / H3 变体 / 正典前缀后缀变体 / 裸基名+非字母数字后缀 逐条被拒，
  // 错误信息点名标题与修法；定向节内同样拒绝（拒绝发生在凭据门之前/同层，不建子会话）。
  // 反向（R1 复审 P5–P8）：围栏（含 4 反引号嵌套）、缩进码块、行内代码里的标题引用，以及
  // 作者自有近似标题（`## 环境快照核对结果`）不得误伤。
  {
    const rejectTitles = [
      '环境快照（起手式验证）',
      '产物清单（子会话逐条机械校验）',
      '票面回读（tracker 实读，#172）',
      '交接边界（首轮必读）',
      '环境快照',
      '产物清单',
      '票面回读',
      '交接边界',
      '环境快照（起手式验证）旧版', // 正典前缀 + 后缀变体（R1 P5–P8）
      '交接边界（首轮必读）补注',
      '环境快照（作者手填）', // 裸基名 + 非字母数字后缀
    ]
    const failures = []
    for (const title of rejectTitles) {
      try {
        await assembleHandoffDocument(`候选交接验证正文。\n\n## ${title}\n\n- 作者手写（应被拒绝）\n`, { cwd: repoDir })
        failures.push(`${title}: NOT-REJECTED`)
      } catch (error) {
        const msg = String(error?.message ?? error)
        if (!msg.includes(`「## ${title}」`) || !msg.includes('修法') || !msg.includes('#1743')) {
          failures.push(`${title}: message lacks name/fix (#1743): ${msg.slice(0, 100)}`)
        }
      }
    }
    // H3 变体（工具节写作 ###）同样拒绝（R1 P5–P8 可判定形态）
    try {
      await assembleHandoffDocument('候选交接验证正文。\n\n### 环境快照（起手式验证）\n\n- 手写\n', { cwd: repoDir })
      failures.push('H3-canonical: NOT-REJECTED')
    } catch (error) {
      if (!String(error?.message ?? error).includes('「## 环境快照（起手式验证）」')) failures.push(`H3-canonical: wrong error ${String(error?.message ?? error).slice(0, 100)}`)
    }
    // 定向节内手写节：也拒绝（凭据/定向门同层之前）
    try {
      await assembleHandoffDocument(
        '定向验证正文。\n\n## 本会话任务（human 已定向）\n\n- verify-ticket\n- 凭据：#170（已落票）\n\n## 环境快照（起手式验证）\n\n- 手写\n',
        { skill: 'implement', cwd: repoDir, trackerReader: async () => ({ ok: false, reason: '（T16）不应回读' }) },
      )
      failures.push('directed-section: NOT-REJECTED')
    } catch (error) {
      if (!String(error?.message ?? error).includes('环境快照（起手式验证）')) failures.push(`directed-section: wrong error ${String(error?.message ?? error).slice(0, 100)}`)
    }
    // 反向：代码区里的标题引用 + 作者自有近似标题不误伤（R1 P5–P8）
    const controls = [
      '候选交接验证正文。\n\n## 现场事实（本会话产生）\n\n- 沿用上份交接；下例只在围栏里引用标题。\n\n```\n## 环境快照（起手式验证）\n- 引用示例（围栏内）\n```\n',
      '候选交接验证正文。\n\n## 现场事实（本会话产生）\n\n````\n```\n## 环境快照（起手式验证）\n```\n````\n',
      '候选交接验证正文。\n\n## 现场事实（本会话产生）\n\n     ## 环境快照（起手式验证）\n',
      '候选交接验证正文。\n\n## 现场事实（本会话产生）\n\n- 上一节曾叫 `## 环境快照（起手式验证）`（行内代码示例）\n',
      '候选交接验证正文。\n\n## 环境快照核对结果\n\n- 作者自有小节（裸基名 + 汉字继续 → 不误判）\n',
    ]
    for (const bodyText of controls) {
      try {
        await assembleHandoffDocument(bodyText, { cwd: repoDir })
      } catch (error) {
        failures.push(`false-positive: ${bodyText.slice(-70).replace(/\n/g, '⏎')} rejected (${String(error?.message ?? error).slice(0, 120)})`)
      }
    }
    const pass = failures.length === 0
    if (pass) {
      ok('T16. #1743 ① 手写工具自产节（4 正典 + 4 裸基名 + H3 + 后缀变体 + 定向节内）→ 响亮拒绝点名标题/修法；围栏（含 4 反引号）/缩进码块/行内代码/自有近似标题不误伤（反向）')
    } else {
      bad('T16. #1743 ① 手写工具节拒绝', JSON.stringify({ failures }))
    }
  }

  // ── T17（#1743 ② R1）：票号解析——本票标记 > 行锚凭据 > 唯一引用；批次凭据无单票对象 ──
  // 批AF #1560 形态：陈旧凭据行（「上票凭据：#1728」）+ 本票标记（「本票：#1560」）→ 回读
  // #1560（标记优先，R1 Q1）；**批次凭据 = 批任务宣告，无单票对象** → 即使定向节只有唯一
  // `#<n>` 引用也**不得**猜票（spec B，票面缺陷 ② 原始形态）；代码块/缩进码块/行内代码里的
  // 票号与「本票」标记不进判据（R1 Q3）。
  {
    const readTickets = []
    const reader = async (t) => {
      readTickets.push(t)
      return { ok: true, fields: { number: t, title: `在办票 ${t}（fixture）`, state: 'OPEN', labels: 'l', url: `https://tracker.invalid/${t}` } }
    }
    const directed = (lines) => `定向验证正文（票号解析）。\n\n## 本会话任务（human 已定向）\n\n${lines}`
    const batchLines = `- ${CREDENTIAL_FORMATS.batch}（.scratch/batch-state.md 在案）`

    // 17a 陈旧票号凭据行（#1728 = 上票结束点）+ 本票标记 → 标记胜（旧行为会回读 #1728）
    readTickets.length = 0
    const doc17a = await assembleHandoffDocument(
      directed('- 凭据：#1728（上票结束点，陈旧，仅作上下文）\n- 本票：#1560 实施 v2 缺陷族'),
      { skill: 'implement', cwd: repoDir, trackerReader: reader },
    )
    docs.push(doc17a)
    const sec17a = sectionOf(doc17a, '票面回读（tracker 实读，#172）')
    const a = readTickets.length === 1 && readTickets[0] === '1560'
      && sec17a.includes('- 票号: #1560') && !sec17a.includes('1728')

    // 17b 批次凭据 + 非行锚「上票凭据：#1728」+ 唯一引用 #1560 → 仍无单票对象、reader 零调用
    readTickets.length = 0
    const signals17b = []
    const doc17b = await assembleHandoffDocument(
      directed(`${batchLines}\n- 上票凭据：#1728（陈旧）\n- 延续 #1560 的收尾`),
      { skill: 'implement', cwd: repoDir, trackerReader: reader, ticketGuardSignals: signals17b },
    )
    docs.push(doc17b)
    const unv17b = signals17b.find((s) => s?.kind === 'ticketCheckUnverified')
    const b = readTickets.length === 0 && !doc17b.includes('票面回读')
      && String(unv17b?.reason ?? '').includes('批次定向无单票对象')

    // 17c 非行锚凭据不当凭据行（「上票凭据：#1728」不是本票凭据）+ 不认识的凭据格式 →
    //     回退引用扫描命中两个票号 → 不猜（不静默选第一个）
    readTickets.length = 0
    const signals17c = []
    const doc17c = await assembleHandoffDocument(
      directed('凭据：见批台账\n- 上票凭据：#1728（陈旧）\n- 延续 #1560 的收尾'),
      { skill: 'implement', cwd: repoDir, trackerReader: reader, ticketGuardSignals: signals17c },
    )
    docs.push(doc17c)
    const unv17c = signals17c.find((s) => s?.kind === 'ticketCheckUnverified')
    const c = readTickets.length === 0 && !doc17c.includes('票面回读')
      && String(unv17c?.reason ?? '').includes('#1728') && String(unv17c?.reason ?? '').includes('#1560')

    // 17d 不认识的凭据格式 + 唯一引用 #146（标题行不参与）→ 兜底解析 146
    readTickets.length = 0
    const doc17d = await assembleHandoffDocument(
      directed('凭据：见批台账\n### 144 相关链接（标题行，不是本票）\n- 延续 #146 的收尾'),
      { skill: 'implement', cwd: repoDir, trackerReader: reader },
    )
    docs.push(doc17d)
    const d = readTickets.length === 1 && readTickets[0] === '146'

    // 17e 代码区里的票号/标记不进判据：围栏（含 4 反引号）、缩进码块、行内代码
    readTickets.length = 0
    const signals17e = []
    const doc17e = await assembleHandoffDocument(
      directed('凭据：见批台账\n- 围栏示例：\n\n````\n```\n#1728\n```\n````\n\n     #1959\n- 行内示例：`#999` 与 `本票：#888`'),
      { skill: 'implement', cwd: repoDir, trackerReader: reader, ticketGuardSignals: signals17e },
    )
    docs.push(doc17e)
    const unv17e = signals17e.find((s) => s?.kind === 'ticketCheckUnverified')
    const e = readTickets.length === 0 && !doc17e.includes('票面回读')
      && String(unv17e?.reason ?? '').includes('无单票对象')

    // 17f 批次凭据 + 本票标记 → 批次仍 = 无单票对象（R1 拍板：批次不按标记回读）
    readTickets.length = 0
    const signals17f = []
    const doc17f = await assembleHandoffDocument(
      directed(`${batchLines}\n- 本票：#1560`),
      { skill: 'implement', cwd: repoDir, trackerReader: reader, ticketGuardSignals: signals17f },
    )
    docs.push(doc17f)
    const unv17f = signals17f.find((s) => s?.kind === 'ticketCheckUnverified')
    const f = readTickets.length === 0 && !doc17f.includes('票面回读')
      && String(unv17f?.reason ?? '').includes('批次定向无单票对象')

    const pass = a && b && c && d && e && f
    if (pass) {
      ok('T17. #1743 ② R1 票号解析：陈旧凭据行 + 本票标记 → 回读 #1560；批次凭据（含唯一引用/标记）→ 无单票对象、reader 零调用；非行锚凭据不误判、多引用不猜、代码区示例不进判据', '17a=#1560 17b/f=批次 17c=不猜 17d=#146 17e=代码区')
    } else {
      bad('T17. #1743 ② R1 票号解析', JSON.stringify({ a, b, c, d, e, f, readTickets: readTickets.slice(), reasons: [unv17b, unv17c, unv17e, unv17f].map((s) => s?.reason) }))
    }
  }

  // ── T18（#1743 ③）：产物清单 sha256 = 生成时刻现算（跨代 arm）────────────────────
  // #168 已把哈希改成生成时对声明 path 现算；本 arm 用**跨代**读数防回归：生成 → 改文件 →
  // 再生成，两次哈希必须不同且第二次 = 独立现算的**当前**值（旧值缓存/快照时点值的形态）。
  {
    const freshFile = join(repoDir, 'fresh-artifact.txt')
    writeFileSync(freshFile, 'generation-1\n')
    const doc18a = await assembleHandoffDocument('候选交接验证正文。\n\n## 未验面\n\n- 无', { cwd: repoDir, artifacts: ['fresh-artifact.txt'] })
    const shaA = (sectionOf(doc18a, '产物清单（子会话逐条机械校验）').match(/sha256:([0-9a-f]{64})/) ?? [])[1]
    const indepA = sha256Of(freshFile)
    writeFileSync(freshFile, 'generation-2-different-content\n')
    const doc18b = await assembleHandoffDocument('候选交接验证正文。\n\n## 未验面\n\n- 无', { cwd: repoDir, artifacts: ['fresh-artifact.txt'] })
    const shaB = (sectionOf(doc18b, '产物清单（子会话逐条机械校验）').match(/sha256:([0-9a-f]{64})/) ?? [])[1]
    const indepB = sha256Of(freshFile)
    docs.push(doc18a, doc18b)
    const pass = shaA !== undefined && shaB !== undefined && shaA === indepA && shaB === indepB && shaA !== shaB
    if (pass) {
      ok('T18. #1743 ③ 产物清单 sha256 跨代现算：gen1=旧值 / 改文件后 gen2=现值（两代不同 + 各自 = 独立现算）', `${shaA.slice(0, 12)}… → ${shaB.slice(0, 12)}…`)
    } else {
      bad('T18. #1743 ③ 产物清单哈希取旧值', JSON.stringify({ shaA, indepA, shaB, indepB }))
    }
  }

  // ── T19（#1743 ④）：交接边界承载「断言 → 现查命令 + 读数」写数纪律（布景断言面）───
  {
    const ruleLine = HANDOFF_BOUNDARY.find((l) => l.includes('「断言 → 现查命令 + 读数」'))
    const assembled = await assembleHandoffDocument('候选交接验证正文。\n\n## 未验面\n\n- 无', { cwd: repoDir })
    docs.push(assembled)
    const pass = ruleLine !== undefined && ruleLine.includes('未核') && ruleLine.includes('裸断言')
      && assembled.includes(ruleLine)
    if (pass) {
      ok('T19. #1743 ④ 交接边界含布景断言读数纪律（断言 → 现查命令 + 读数；无读数标「未核」）+ 工具产出携带该行')
    } else {
      bad('T19. #1743 ④ 交接边界断言读数纪律', JSON.stringify({ ruleLine: ruleLine?.slice(0, 120), carried: ruleLine !== undefined && assembled.includes(ruleLine) }))
    }
  }
} finally {
  // 只删本守卫自建的 mkdtemp 路径（home 安全判据：删除目标 = 本条命令自己建出来的路径）
  rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 3 })
}

console.log('\n=== HANDOFF-TOOL VERIFY (T0–T19) ===')
console.log(results.join('\n'))
process.exit(results.some((r) => r.startsWith('  ✗')) ? 1 : 0)
