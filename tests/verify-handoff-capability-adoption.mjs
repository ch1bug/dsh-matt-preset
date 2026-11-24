/**
 * #201 第一跳守卫：handoff 组装语义走能力仓（`@ch1bug/dsh-handoff`），策略（模板）跟项目走。
 *
 * 判据（行为，不看实现）：
 *   A1 默认模板与迁移前等价：无 handoff-template.md 时仍是「正文 + 环境快照 + 交接边界」，
 *      顺序不变（快照在边界之前）；
 *   A2 项目级模板覆盖：`<cwd>/handoff-template.md` 在场时文档形状由它决定（不再含快照节）；
 *   A3 模板坏（未知节）→ 响亮失败，消息带能力仓错误码与模板来源；
 *   A4 模板在场但不是普通文件 → 响亮失败（不静默降级为默认模板）；
 *   A5 能力包版本守卫：版本不符响亮失败；`package.json` 用 `file:` 指向**vendored tarball**
 *      （npm 发布暂缓的过渡分发形态），且 tarball 的 sha256 / 文件名版本受钉（A6 防静默换包）。
 */
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  assembleHandoffDocument,
  assertCapabilityVersion,
  REQUIRED_CAPABILITY_VERSION,
  PROJECT_TEMPLATE_FILE,
  HANDOFF_BOUNDARY,
} from '../handoff-tool.mjs'

const REPO = fileURLToPath(new URL('..', import.meta.url))

/** 分发形态（npm 发布暂缓）：能力包以 vendored tarball + `file:` 依赖随本仓分发。 */
const VENDORED_TARBALL = 'vendor/ch1bug-dsh-handoff-0.0.1.tgz'
const VENDORED_TARBALL_SHA256 = '6e165c2dd4b405776f28c777c659f87923cebf3e0eb2e04b0dd323332f5fdf26'
let pass = 0
let fail = 0
const check = (n, c, d = '') => {
  if (c) pass += 1
  else fail += 1
  console.log(`  ${c ? '✓' : '✗'} ${n}${!c && d ? ` — ${d}` : ''}`)
}
const throwsAsync = async (name, fn, needle) => {
  try {
    await fn()
    check(name, false, 'no throw')
  } catch (error) {
    check(name, String(error?.message ?? error).includes(needle), String(error?.message ?? error).slice(0, 200))
  }
}

const root = await mkdtemp(join(tmpdir(), 'handoff-capability-'))
const defaultCwd = join(root, 'default')
const customCwd = join(root, 'custom')
const badCwd = join(root, 'bad')
const dirCwd = join(root, 'as-dir')
for (const dir of [defaultCwd, customCwd, badCwd, dirCwd]) await mkdir(dir, { recursive: true })

// A1 — 默认模板：无项目模板时行为不变（快照在边界之前）
const a1 = await assembleHandoffDocument('# Handoff\n\n正文摘要', { cwd: defaultCwd })
check('A1 默认标题在场', a1.startsWith('# Handoff'), a1.slice(0, 60))
check('A1 默认含环境快照节', a1.includes('## 环境快照'), a1.slice(0, 160))
check('A1 默认含交接边界节', a1.includes('## 交接边界（首轮必读）'))
check('A1 默认顺序：快照在边界之前', a1.indexOf('## 环境快照') < a1.indexOf('## 交接边界'), 'order')

// A2 — 项目级模板覆盖（策略跟项目走）
await writeFile(join(customCwd, PROJECT_TEMPLATE_FILE), '# 自定义交接\n\n{{body}}\n\n{{boundary}}\n', 'utf8')
const a2 = await assembleHandoffDocument('# Handoff\n\n正文摘要', { cwd: customCwd })
const expectedA2 = `# 自定义交接\n\n正文摘要\n\n${HANDOFF_BOUNDARY.join('\n')}\n`
check('A2 项目模板决定文档形状（逐字节）', a2 === expectedA2, JSON.stringify(a2.slice(0, 120)))
check('A2 项目模板下不再出现环境快照节', !a2.includes('## 环境快照'))

// A3 — 模板引用未知节 → 响亮失败（能力仓错误码 + 来源）
await writeFile(join(badCwd, PROJECT_TEMPLATE_FILE), '{{nope}}\n', 'utf8')
await throwsAsync('A3 未知节 → 响亮失败（section-missing + 来源）', () => assembleHandoffDocument('# Handoff\n\nx', { cwd: badCwd }), 'section-missing')
await throwsAsync('A3b 失败消息点名模板来源', () => assembleHandoffDocument('# Handoff\n\nx', { cwd: badCwd }), PROJECT_TEMPLATE_FILE)

// A4 — 模板路径是目录 → 响亮失败，不静默降级
await mkdir(join(dirCwd, PROJECT_TEMPLATE_FILE))
await throwsAsync('A4 模板不是普通文件 → 响亮失败', () => assembleHandoffDocument('# Handoff\n\nx', { cwd: dirCwd }), '不是普通文件')

// A5 — 版本守卫与精确锁
check('A5 版本守卫放行锁定版本', (() => { try { assertCapabilityVersion(REQUIRED_CAPABILITY_VERSION); return true } catch { return false } })())
check('A5b 版本不符响亮失败', (() => { try { assertCapabilityVersion('9.9.9'); return false } catch (error) { return String(error.message).includes('9.9.9') } })())
const manifest = JSON.parse(await readFile(join(REPO, 'package.json'), 'utf8'))
check(
  'A5c package.json 指向 vendored tarball（不依赖 npm registry）',
  manifest.dependencies?.['@ch1bug/dsh-handoff'] === `file:${VENDORED_TARBALL}`,
  JSON.stringify(manifest.dependencies),
)
const installed = JSON.parse(await readFile(join(REPO, 'node_modules', '@ch1bug', 'dsh-handoff', 'package.json'), 'utf8'))
check('A5d 已装版本 == 锁定版本', installed.version === REQUIRED_CAPABILITY_VERSION, installed.version)

// A6 — vendored tarball 本身受钉：在场、文件名带锁定版本、sha256 与常量逐字节一致（防静默换包）
const tarballBytes = await readFile(join(REPO, VENDORED_TARBALL))
const tarballSha = createHash('sha256').update(tarballBytes).digest('hex')
check('A6 vendored tarball 文件名带锁定版本', VENDORED_TARBALL.includes(REQUIRED_CAPABILITY_VERSION), VENDORED_TARBALL)
check('A6b vendored tarball sha256 与钉住值一致', tarballSha === VENDORED_TARBALL_SHA256, tarballSha)
check('A6c files 白名单含 vendor（tarball 随 npm pack 分发）', (manifest.files ?? []).includes('vendor'), JSON.stringify(manifest.files))

await rm(root, { recursive: true, force: true })
console.log(`\n=== HANDOFF-CAPABILITY-ADOPTION ${fail === 0 ? 'PASS' : 'FAIL'} === ${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)
