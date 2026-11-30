# 默认配置确认清单与权威边界（9.0.0 原生 JSON 单链 / API v5）

> - **唯一默认配置数据源**：[`openchamber/native-config/defaults/oh-my-opencode-slim.json`](../openchamber/native-config/defaults/oh-my-opencode-slim.json)（整合全部 10 个普通角色模型/等级/技能/MCP、2 个便携 ACP 代理、`disabled_agents: []`、`council.presets.default` 双席位映射及角色描述/路由字段）。
> - **独立冻结资产与外部守卫**：7 份活动提示词文件由 [`openchamber/native-config/manifest.json`](../openchamber/native-config/manifest.json)（`version = "7.0.0"`，仅包含 `format`、`version`、`compatibility` 与 `prompts`）管理；`claudeGuardEnabled` 与固定 `writerTransformEnabled: false` 独立写入 `.omo-coworkers/behavior.json`。
> - **当前状态与未验证声明**：`9.0.0` 版本基线（API v5）；代码与安全/恢复边界已获独立 Oracle 审查 **PASS**，仓库全套离线单测 **115/116 通过、0 失败、1 项跳过**（显式选用已安装 `3.0.8` / `2.8.1` 检查夹具；唯一跳过为需自备 `WORKBENCH_PLAYWRIGHT` 的可选真实浏览器 CSS 颜色/对比度检查，未自动安装浏览器）。安装后行为、真实宿主、`opencode` CLI、远端模型可达性、`claude-agent-acp`/`agy` `PATH` 可用性、`observer` 视觉输入及运行态重载等真实运行态均尚待核验。`manifest.json` 资产兼容声明：`omo@3.0.8`、`opencode@2.4.2`、`openchamber@2.8.0`（`package.json` 引擎要求 `openchamber >= 2.8.0`、`node >= 20`）。

---

## 1. 角色模型、思考等级与启停默认

现行唯一默认文件 [`openchamber/native-config/defaults/oh-my-opencode-slim.json`](../openchamber/native-config/defaults/oh-my-opencode-slim.json) 定义以下 10 个普通角色（`agents.*`）与 2 个 ACP 包装层角色（`acpAgents.*`），并显式设置 **`disabled_agents: []`**：

| 编号 | 角色 ID | 类别与保护边界 | 默认 `model` / `wrapperModel` | 默认 `variant` | 确认说明与例外 |
|---|---|---|---|---|---|
| `M01` | `orchestrator` | 普通角色（受保护核心） | `magpie/auto/gpt-6.1-sol` | `medium` | 对齐 `magpie` 路由；受保护不可停用 |
| `M02` | `explorer` | 普通角色 | `magpie/auto/gpt-6.1-sol` | `low` | 按默认配置确认 |
| `M03` | `oracle` | 普通角色 | `magpie/auto/gemini-4-neon` | `high` | **用户显式覆写**（不与旧全局 `gpt-6-astra`/`xhigh` 对齐） |
| `M04` | `designer` | 普通角色 | `magpie/auto/gpt-6-astra` | `medium` | 对齐 `magpie/auto/gpt-6-astra` |
| `M05` | `fixer` | 普通角色 | `magpie/auto/gpt-6.1-sol` | `low` | 按默认配置确认 |
| `M06` | `observer` | 普通角色 | `magpie/auto/gpt-6.1-terra` | `medium` | `disabled_agents: []` 下新草稿默认启用；未实测该模型视觉输入 |
| `M07` | `council` | 普通角色 | `magpie/auto/gpt-6.1-sol` | `xhigh` | 与 `council.presets.default` 席位映射独立 |
| `M08` | `councillor` | 普通角色（受保护核心） | `openai/gpt-6-astra` | `xhigh` | **已确认例外**：不从 `council` 席位反推，保留 `openai/gpt-6-astra`；受保护不可停用 |
| `M09` | `document-writer` | 普通角色 | `magpie/auto/gemini-4-hydrogen` | `high` | 对应单一源提示词 `document-writer.md` |
| `M10` | `lark-operator` | 普通角色 | `magpie/auto/glm-5.3-flash` | `max` | 承担独立飞书平台操作 |
| `M11` | `claude` | ACP 代理（包装层） | `wrapperModel`: `magpie/auto/gpt-6.1-terra` | **原生不支持** | 见第 2 节原生隔离说明 |
| `M12` | `antigravity` | ACP 代理（包装层） | `wrapperModel`: `magpie/auto/gpt-6.1-terra` | **原生不支持** | 见第 2 节原生隔离说明 |

---

## 2. ACP 代理默认与原生 schema 隔离边界

1. **`wrapperModel` ≠ 外部代理内部模型**：`wrapperModel` 仅决定 OpenCode 调用外部 ACP 代理时包装层的 LLM。`claude` 的内部模型由本机外部环境/运行时决定；`antigravity` 的内部模型仅在任务显式指定时经 `acp_run.model` 传入（支持 `gemini-4-hydrogen`、`gemini-4-neon`、`gemini-4-argon`），未指定时由 `agy` 使用其自身默认。
2. **原生 `acpAgents` 不支持 `variant` / `requestedVariant`**：OMO `3.0.8` 原生 `acpAgents.<id>` schema（[`openchamber/native-config/schema/omo-3.0.8.json`](../openchamber/native-config/schema/omo-3.0.8.json) 第 1616–1686 行）不存在 `variant` 或 `requestedVariant` 字段；现行默认 JSON 与工作台发布链均不包含该字段（界面亦提示不支持该字段）。
3. **本机绝对路径与凭据不入库**：`claude-agent-acp` 与 `agy` 在仓库默认中保留便携命令名；本机绝对可执行路径、`ANTHROPIC_MODEL`、`CLAUDE_CODE_EFFORT_LEVEL` 与任何凭据保留在外部本机环境，不读取、不纳入默认、也不主动删除外部独立变量（注意：由于发布为**整份文件覆盖**，若用户希望保留外部字段，须先在草稿文本中保留）。

### 2.1 `acpAgents.claude` 与 `acpAgents.antigravity` 默认字段

| 代理 | 字段路径 | 默认值 | 边界与说明 |
|---|---|---|---|
| `claude` | `command` / `args` / `cwd` | `"claude-agent-acp"` / `[]` / 省略 | 便携命令名依赖本机 `PATH`；省略 `cwd` 时由外部运行使用会话目录 |
| `claude` | `wrapperModel` | `"magpie/auto/gpt-6.1-terra"` | 仅包装层模型 |
| `claude` | `permissionMode` / `timeoutMs` | `"ask"` / `3600000` | 外部权限询问确认；60 分钟超时 |
| `claude` | `env.CLAUDE_CODE_DISABLE_CLAUDE_MDS` | `"1"` | 禁用 `CLAUDE.md` 记忆加载 |
| `claude` | `env.CLAUDE_CODE_DISABLE_BUNDLED_SKILLS` | `"1"` | 禁用内置 Skills 与工作流 |
| `claude` | `env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS` | `"0"` | 保持启用后台任务能力 |
| `antigravity` | `command` / `args` / `cwd` | `"agy"` / `["acp"]` / 省略 | 便携命令与子命令参数；依赖本机 `PATH` |
| `antigravity` | `wrapperModel` | `"magpie/auto/gpt-6.1-terra"` | 仅包装层模型 |
| `antigravity` | `permissionMode` / `timeoutMs` | `"ask"` / `3600000` | 外部权限询问确认；60 分钟超时 |

---

## 3. 7 份冻结外部提示词资产（`manifest.json`）

以下 7 份提示词文件由 [`openchamber/native-config/manifest.json`](../openchamber/native-config/manifest.json) 索引，在 `NativeWorkbench` 构造时经 [`openchamber/native-config/prompt-resources.mjs`](../openchamber/native-config/prompt-resources.mjs) 读取源文件并校验 SHA-256；后续预览与发布复核已加载正文、目标资产快照及预览一致性。**其中 `document-writer.md` 以 [`openchamber/plugin/roles/document-writer.md`](../openchamber/plugin/roles/document-writer.md) 为单一源，其余 6 份位于 `openchamber/native-config/prompts/`**；写盘仅补齐缺失文件且**拒绝自动更新或覆盖任何内容不同的既有 Markdown 文件**（冲突报 `409 PERSONAL_CONTENT_BLOCKED`）：

| 编号 | 目标安装路径 | 仓库源文件 | SHA-256 | 关键约束摘要 |
|---|---|---|---|---|
| `P01` | `oh-my-opencode-slim/orchestrator_append.md` | [`openchamber/native-config/prompts/orchestrator_append.md`](../openchamber/native-config/prompts/orchestrator_append.md) | `6e597a5ff764bce909772a82ad3f4588a4e228613e6ee18e10d18002653edd08` | 规范任务交接、证据/版本传递、`bcp_save` 边界、1 初审 + 最多 2 复审、高风险独立 Oracle 门控及 `rg`/`-uu`/`\|\| true` |
| `P02` | `oh-my-opencode-slim/oracle_append.md` | [`openchamber/native-config/prompts/oracle_append.md`](../openchamber/native-config/prompts/oracle_append.md) | `3e8387bf74dcbdefbb259e573f611b7876ee18cc4be2932263cc97427801df27` | 规定独立评审 `PASS`/`REJECT`/`BLOCKED`（裁决不等于执行或发布授权）；纯表达交 `document-writer`，保留语义/风险判断 |
| `P03` | `oh-my-opencode-slim/explorer_append.md` | [`openchamber/native-config/prompts/explorer_append.md`](../openchamber/native-config/prompts/explorer_append.md) | `c6d4e92a0552809f7dc6721b0a119765a55d1d9b6070c5cafa4d84093567d173` | 有界调查、区分观察与推断、披露搜索边界与精确位置 |
| `P04` | `oh-my-opencode-slim/designer_append.md` | [`openchamber/native-config/prompts/designer_append.md`](../openchamber/native-config/prompts/designer_append.md) | `fb9ec7703bcfb6edf01a906bae40b8d33c0e2b521fe74dfca54846c738b5dc9c` | 遵循既有设计约束、目标受众界面文案、未检视图像不声明视觉结果 |
| `P05` | `oh-my-opencode-slim/fixer_append.md` | [`openchamber/native-config/prompts/fixer_append.md`](../openchamber/native-config/prompts/fixer_append.md) | `7a0e0126b772351048d6f587cc43a88ffe65ceec85d15a255a51c0c18d30a477` | 优先专用 Grep/Glob；shell 中使用 `rg`/`-uu`/`\|\| true` |
| `P06` | `oh-my-opencode-slim/document-writer.md` | [`openchamber/plugin/roles/document-writer.md`](../openchamber/plugin/roles/document-writer.md) | `36ef44de293053e5fbeb743851d63ba5c9965a85c78147e2b40dacc50f71fd9d` | **单一源**：规定 `MODE: WRITE/REVIEW`、`PROFILE: COMMUNICATION/FORMAL`、受众简报、只读/非作者复审与 Oracle/发布门控 |
| `P07` | `oh-my-opencode-slim/lark-operator.md` | [`openchamber/native-config/prompts/lark-operator.md`](../openchamber/native-config/prompts/lark-operator.md) | `b6e2bee850cf8ff2a5d9ab6ebea03f6c1695aae34eda6beea6aac11f88b31abb` | 独立飞书读取与平台操作（排除正式文档写作与本地代码/配置修改）、授权/有界监听与状态先查询原则 |

---

## 4. 角色描述与包装路由默认（直接内联于默认 JSON）

以下 10 项静态路由与提示词字段直接内联于 [`openchamber/native-config/defaults/oh-my-opencode-slim.json`](../openchamber/native-config/defaults/oh-my-opencode-slim.json) 的 `agents.*` 与 `acpAgents.*` 中（由预览与整份覆盖统一管理）：

| 编号 | 原生 JSON 路径 | 约束与行为概要 |
|---|---|---|
| `R01` | `agents.document-writer.description` | 面向指定读者起草、适配与审校说明、摘要、消息、指南与正式文档；排除内部代理状态、技术决策与独立平台操作 |
| `R02` | `agents.document-writer.orchestratorPrompt` | 规定派发时机（简单问答直答，实质读者合成/正式文档再派发）、必传 `MODE`/`PROFILE`/受众/目的/来源/边界及非作者独立评审分工 |
| `R03` | `agents.lark-operator.description` | 处理独立飞书读取与平台操作，排除正式文档写作与本地文件维护 |
| `R04` | `agents.lark-operator.orchestratorPrompt` | 独立飞书操作交 `lark-operator`，本地 Skill 文件（含 `lark-skill-maker`）工作交 `fixer` |
| `R05` | `acpAgents.antigravity.description` | 支持按次选择 Hydrogen、Neon 或 Argon 模型的外部 Antigravity CLI 代理 |
| `R06` | `acpAgents.antigravity.prompt` | 包装层提示词：精确调用一次 `acp_run`（`agent="antigravity"`，`prompt` 原文透传），仅显式要求时传入 `model`，不从 `wrapperModel` 推断 |
| `R07` | `acpAgents.antigravity.orchestratorPrompt` | 仅在请求 Antigravity CLI 或独立 Gemini 视角时使用 `@antigravity`；说明 `acp_run.model` 与 `wrapperModel` 边界 |
| `R08` | `acpAgents.claude.description` | 软件架构、问题重构（reframing）与关键设计评审首席顾问 |
| `R09` | `acpAgents.claude.prompt` | 包装层提示词：精确调用一次 `acp_run`（`agent="claude"`，`prompt` 原文透传），严格两参数、ASCII 英文出站并忠实返回答案与失败 |
| `R10` | `acpAgents.claude.orchestratorPrompt` | 仅用于架构升级、独立设计二审或关键权衡；规定 ASCII 英文派发（`<= 524288` 字节、`"Task: <short title>"`）、800 词四段英文输出与 ASCII 项目相对路径 |

---

## 5. 逐角色 `skills` / `mcps` 与 `council.presets.default` 映射

以下 `skills` / `mcps` 与 `council` 映射均已直接写入默认原生 JSON，并随整份文件覆盖发布（发布草稿中若删去这些键，全局文件对应键将被同步删除）：

| 编号 | 配置路径 | 确认默认值 |
|---|---|---|
| `S01` | `agents.orchestrator` | `skills`: `["*", "!lark-*", "!designing-work-loops", "!managing-lark-project-folder", "!yogo-products"]` · `mcps`: `["gh_grep"]` |
| `S02` | `agents.oracle` | `skills`: `["find-code-simplifications"]` · `mcps`: `[]` |
| `S03` | `agents.explorer` | `skills`: `[]` · `mcps`: `[]` |
| `S04` | `agents.designer` | `skills`: `[]` · `mcps`: `[]` |
| `S05` | `agents.fixer` | `skills`: `["use-modern-go"]` · `mcps`: `[]` |
| `S06` | `agents.observer` | `skills`: `[]` · `mcps`: `[]` |
| `S07` | `agents.council` | `skills`: `[]` · `mcps`: `[]` |
| `S08` | `agents.councillor` | 省略 `skills` / `mcps`（不显式配置） |
| `S09` | `agents.document-writer` | `skills`: `["maintaining-product-engineering-docs", "domain-modeling", "lark-doc", "lark-markdown", "lark-sheets", "lark-base", "lark-slides", "lark-drive", "lark-wiki", "lark-whiteboard", "lark-shared", "yogo-products"]` · `mcps`: `[]` |
| `S10` | `agents.lark-operator` | `skills`: 24 项 `lark-*` + `designing-work-loops` + `managing-lark-project-folder` + `yogo-products`（共 27 项） · `mcps`: `[]` |
| `K01` | `council.default_preset` | `"default"` |
| `K02` | `council.presets.default["gpt-6-astra"]` | `model`: `"magpie/auto/gpt-6-astra"`, `variant`: `"xhigh"` |
| `K03` | `council.presets.default["gpt-6.1-sol"]` | `model`: `"magpie/auto/gpt-6.1-sol"`, `variant`: `"xhigh"` |

---

## 6. 工作台开关、随包 Skills 与生效边界

1. **安全开关默认**：`metadata.settings.allowGlobalWrites` 默认 **`false`**（仅开启并勾选 6 项发布确认后写入全局）；`metadata.settings.claudeGuardEnabled` 默认 **`false`**（安装后实际状态在核实前视为 `unknown`，从关切开须勾选 `guardChange` 与 `guardEnable`）；独立 `.omo-coworkers/behavior.json` 固定写入 **`writerTransformEnabled: false`**（旧版 `writer` 运行时转换及 `OMO_COWORKERS_ENABLE_WRITER_ROLE` 已移除且不再执行）。
2. **不设定未显式配置的运行态开关**：默认 JSON 不设置 `liveConfigRefresh`、`presetRouting`、`sidebar` 等运行态刷新/消费开关，工作台 `hotApply` 恒为 `false`，写盘后须手动重载 OpenCode。
3. **随包 Skills（`package.json` `"skills": "skills"`）**：包内随附 [`maintaining-product-engineering-docs`](../skills/maintaining-product-engineering-docs/SKILL.md)、[`domain-modeling`](../skills/domain-modeling/SKILL.md) 与 [`humanizer`](../skills/humanizer/SKILL.md)；外部 Lark 及项目级 Skills 不随包捆绑。
4. **严格输入校验与不完整兼容**：[`openchamber/native-config/native-input-validation.mjs`](../openchamber/native-config/native-input-validation.mjs) 对未经转换的原文执行固定 `omo-3.0.8.json` schema 与语义校验，有意严于 OMO 宽容加载器预处理（例如拒绝已移除的 `council` 成员键 `master` 及非法字段类型），不宣称未来版本兼容或运行态可用。
