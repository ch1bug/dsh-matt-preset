# lang-enforcer — 语言知识包层

工作流（persona 七门 / workflow-enforcer）的**语言补充层**：项目说什么语言，
就把该语言的"知识指针"（该查哪个 skill）在正确的时机投递到模型上下文。
只发知识指针，**永不发流程指令**——流程归七门，知识归语言包，职责物理隔离（D31）。

## 结构

```
lang-enforcer.mjs      # 通用引擎：检测 → 便签投递（投递面与 workflow-enforcer 共用 lib/prompt-notes.mjs）
lang-packs/*.yml       # 声明式语言包：加语言 = 加文件，引擎零改动
```

## 语言包格式

```yaml
language: rust
detect:                # 任一文件存在 → 项目说这门语言
  - Cargo.toml
baseline: |            # 会话级基线（每会话投递一次；config.baselineMode: every-turn 可改）
  LANG rust — …知识指向（rust-router / coding-guidelines / unsafe-checker / rust-learner）…
triggers:              # 正则匹配刚执行的 tool/call；每次命中只投递一次（消费型）
  - surface: '\.rs\b'
    note: |
      ⚠ lang:rust — …
```

## 注入语义

- **挂点（投递面，#200）**：本插件**不再**往 `system-prompt/assemble` 的 sections
  里加任何节（`lang:packs` 已移除）；知识指针改走**消息面追加**：
  - **主通道 `tools/post-execute`**：触发判据读的是**刚执行的那次调用**，提醒拼进
    该次工具结果的 `additionalContexts`（与 workflow-enforcer 同一投递面，
    语义只在 `lib/prompt-notes.mjs` 写一份，不写第二份实现）；
  - **兜底通道 `agent/pre-step`**：会话基线作为一条便签消息追加进本步 messages。
- **只留只读探针**：唯一的 `system-prompt/assemble` listener 是**只读 marker 探针**
  ——记录本次组装是否带 `ask-matt` 标记后原样返回 assembly，不贡献任何 section。
  系统提示词必须整会话逐字节稳定：尾部一变，其后整段会话历史的前缀缓存失效
  （#200 证据节；决策口径见 CONTEXT D59）。
- **作用域**：与 workflow-enforcer 相同的 marker 守卫（默认 `ask-matt`），
  minimal/code 会话不受影响。
- **检测**：`detect` 文件在 agent 工作目录（0.1.7-rc+ 运行时为
  `session.header.cwd`，旧运行时 `session.meta.cwd`，插件两者兼容）下命中即缓存
  （正结果缓存，
  负结果每轮重查——项目中途新增 Cargo.toml 也能被捕获）。
- **基线**：命中语言包后一次性入队（默认每会话一次；`config.baselineMode:
  every-turn` 可改），在下一次 `agent/pre-step` 作为便签消息投递——**不再常驻
  sections**；投递即清空（`drain` 取出即清），与 enforcer 的一次性提醒语义一致。
- **触发**：`tools/post-execute` 判定刚执行过的调用（regex 匹配序列化
  `{name, arguments}`；命中与否都消费这次调用），提醒随该次工具结果投递——绝不
  为同一次调用重复投递，也绝不回落系统提示词。
- **净化**：投递文本经 `{{…}}` 中和处理（防 prompt 渲染炸裂）。

## 项目级覆盖

仓库根放 `lang-gates.yml`：

```yaml
disable: [rust]     # 本项目关闭 rust 包
baseline: "off"     # 只关基线，保留触发提醒
```

## 设计依据

- **D31**：skills 装好后"可发现 ≠ 会使用"；在 .rs 编辑 / cargo 运行 / 依赖变更
  这三个最需要 rust-skills 的瞬间精准提醒。
- **D27 + D59**：persona / 系统提示词零改动、会话内逐字节稳定——按事件变化的
  提醒只走追加通道，系统提示词尾部每变一次，其后整段会话历史的前缀缓存失效
  （成本机制与实测见 #200 证据节）。
- **D29**：不做量化传感器，只做提醒投递；机制权重最小（数据驱动的包，不加代码分支）。

## 未来语言

加 `lang-packs/go.yml`（detect: go.mod）、`lang-packs/python.yml`
（detect: pyproject.toml / requirements.txt）即可，引擎按 detect 文件自动路由。
