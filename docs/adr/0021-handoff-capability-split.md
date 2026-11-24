# 0021 — handoff 能力迁出本仓：能力归能力仓，策略留本仓

Status: accepted（2026-11-24 grill 拍板；**第一跳（消费方侧）已落地** = 过渡 vendored 分发
（`file:` tarball）+ 薄壳 + 项目级模板覆盖 + 安装器 vendored 依赖；第二跳（tool 行迁出）待做）
Grill 记录：工作区 `.scratch/handoff-grill.md`（gitignored，未进仓）

## Context

- 本仓 handoff 现状分三层，全部在这里：**判据** = `workflow-enforcer.mjs` 的
  `batchCloseCheck`（只提醒）；**内容** = `handoff-tool.mjs` 硬编码常量（交接边界 /
  环境快照 / 产物清单 / 票面回读），拼装缝 = 导出的 `assembleHandoffDocument`，
  守卫 `tests/verify-handoff-tool.mjs`；**执行/接力** = 起会话 + 侧边栏 + 首 turn，
  无人值守唤醒 = `lib/autonomy-orchestration.mjs`。
- 用户要求（2026-11-24，两轮澄清后的最终口径）：**只把 handoff 本身做成能力**，
  独立建仓维护；**怎么用跟着项目走**（触发时机 / 状态源 / 模板 / 必需节 = 消费方）。
- 缓存纪律（#200 实测）：模板与策略只在生成 handoff 时读，**不得进系统提示词**；
  提醒只走消息面追加。
- 先例与风险：项目级配置跟仓走已有 `workflow-gates.yml` / `lang-gates.yml`；
  外部包不可获取的历史事故（#146，消费者装完即崩）；跨仓 tracker 路由挂在项目层，
  本检出没有项目层目录，需在具备项目层的环境补登记。

## Decision

1. **新仓 = handoff 能力本身**（仓 `ch1bug/dsh-handoff`，包 `@ch1bug/dsh-handoff`）：
   核心库（深模块、纯函数、无 IO，接「事实 + 模板文本」→ 交接文档）+ 薄 tool 适配器
   （`path` / `text` 二选一，读文件与缺件/坏件**响亮失败**）+ 执行面（fresh / fork、
   侧边栏挂载、首 turn）。**不认识**任何具体工作流。
2. **本仓 = 第一个消费者**：`package.json` 精确锁版本依赖能力包，preset 行以
   package specifier 挂载 tool 行。
3. **策略留本仓**：批次判据（何时交接、后继票）、正文 AUTO-HANDOFF 规则、状态源形状、
   模板与必需节，全部不动、不上迁。
4. **迁移两跳**：第一跳只搬库（本仓 tool 退化为薄壳）；第二跳搬 tool 行、本仓删壳。
5. **守卫随迁**：组装语义判据迁新仓；本仓只留消费方契约判据（模板入参、失败面、
   tool 行挂载、未装/版本不符的响亮失败）。
6. **缓存纪律**：模板只在生成时读；任何提醒走消息面（#200）。

## Consequences

- 能力仓必须自备：运行时锚纪律（从本仓既有做法派生，不另造比较器）、守卫套件、
  发布流程（prepublish 校验）、与 DSH 运行时的 peer/版本矩阵。
- 本仓变薄，但 handoff 行为依赖新包可用性 → 精确锁版本 + 发布校验 + 未装/版本不符时
  **响亮失败**（S3：降级必显式声明）。**过渡分发（2026-11-24 human 拍板：先不发 npm）**：
  能力包以 `vendor/` 下的 tarball + `file:` 依赖随本仓分发（`files` 白名单含 `vendor`），
  tarball 的 sha256 与文件名版本由守卫钉住（防静默换包）；能力仓发布 npm 后把依赖切回
  精确版本、删除 `vendor/`。
- 跨仓 tracker 需项目层路由登记（本检出缺席，属环境侧动作）。
- 迁移中间态存在「壳 + 库」双版本面，第二跳的触发条件须写死（新仓守卫绿 + 本仓
  `--all` 绿 + 一次真实交接跑通），否则会永久停在中间态。
- 安装器把该依赖随 payload **vendored**（`bin/` 的 `RUNTIME_DEPS`，与 `yaml` 同路，版本记入
  `manifest.json`），否则安装副本里插件 `never started`；消费方契约由 `tests/` 下的用例钉住
  （`tests/verify-handoff-capability-adoption.mjs`：默认模板行为 / 项目模板覆盖 / 坏模板响亮 /
  版本守卫 / 精确锁）；全量入口在 `scripts/`。

## Alternatives rejected

- **本仓再挂一个插件文件**：不是独立仓，用户明确否决。
- **能力仓内置判据 / 状态源**：策略归项目（grill 中该口径被用户澄清推翻）。
- **一次全搬**：新仓发布出问题会让本仓 auto-handoff 立即不可用；选两跳。
- **提前把状态源做成可配**：当前只有一个真实状态源，属提前开缝。

## Open items（实现期在票面拍板）

- tool 名是否保留 `handoff_tool`；
- 能力仓锚点纪律的来源（复用 vs 另立）；
- 跨仓 tracker 路由登记的落点；
- 第二跳的时间窗与中间态收敛判据。
