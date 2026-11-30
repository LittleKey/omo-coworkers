# 默认配置确认清单与权威边界（9.1.0 · 受管 Preset 增量发布 / API v5）

> - **唯一默认配置数据源**：[`openchamber/native-config/defaults/oh-my-opencode-slim.json`](../openchamber/native-config/defaults/oh-my-opencode-slim.json)（独立平铺默认配置，整合全部 10 个普通角色模型/等级/技能/MCP、2 个便携 ACP 代理含 `claude` 五项便携 `env`、`disabled_agents: []`、`council.presets.default` 双席位映射及角色描述/路由字段；发布时由 [`openchamber/native-config/native-preset.mjs`](../openchamber/native-config/native-preset.mjs) 编译入受管 `presets["omo-coworkers"]` 并增量合并显式根配置）。
> - **独立冻结资产与外部守卫**：7 份活动提示词文件由 [`openchamber/native-config/manifest.json`](../openchamber/native-config/manifest.json)（`version = "7.0.0"`，仅包含 `format`、`version`、`compatibility` 与 `prompts`）管理；`claudeGuardEnabled` 与固定 `writerTransformEnabled: false` 独立写入 `.omo-coworkers/behavior.json`。
> - **状态与未验证声明**：受管 `preset` 增量发布、默认配置与逐字段角色编辑已通过独立 Oracle 实质复审（正确性、安全/权限/隐私、持久化均 PASS），全套离线测试 **149 项中 148 项通过、0 失败、1 项可选 `WORKBENCH_PLAYWRIGHT` 检查跳过**。`9.1.0` 版本同步另经包解析与重定位检查；真实安装、宿主、CLI/远端模型、`claude-agent-acp`/`agy` `PATH`、`claude-opus-5-5`/`xhigh` 端点、`observer` 视觉输入、重载及实机视觉仍待核验。既有局部 CSS 证据不代表完整新界面验收。`manifest.json` 资产兼容声明：`omo@3.0.8`、`opencode@2.4.2`、`openchamber@2.8.0`（`package.json` 引擎要求 `openchamber >= 2.8.0`、`node >= 20`）。

---

## 1. 角色模型、思考等级与启停默认

现行唯一默认文件 [`openchamber/native-config/defaults/oh-my-opencode-slim.json`](../openchamber/native-config/defaults/oh-my-opencode-slim.json) 定义以下 10 个普通角色（`agents.*`）与 2 个 ACP 包装层角色（`acpAgents.*`），并显式设置 **`disabled_agents: []`**（`agents.*` 在发布时写入受管 `presets["omo-coworkers"].agents` 并切换根 `preset: "omo-coworkers"`）：

| 编号 | 角色 ID | 类别与保护边界 | 默认 `model` / `wrapperModel` | 默认 `variant` | 确认说明与例外 |
|---|---|---|---|---|---|
| `M01` | `orchestrator` | 普通角色（受保护核心） | `magpie/auto/gpt-6.1-sol` | `medium` | 对齐 `magpie` 路由；受保护不可停用 |
| `M02` | `explorer` | 普通角色 | `magpie/auto/gpt-6.1-sol` | `low` | 按默认配置确认 |
| `M03` | `oracle` | 普通角色 | `magpie/auto/gpt-6-astra` | `xhigh` | 对齐用户指定模型与等级（由 `gemini-4-neon`/`high` 调整） |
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

1. **`wrapperModel` ≠ 外部代理内部模型**：`wrapperModel` 仅决定 OpenCode 调用外部 ACP 代理时包装层的 LLM。`claude` 的内部模型由本机外部环境/配置（含默认便携 `env.ANTHROPIC_MODEL`）决定；`antigravity` 的内部模型仅在任务显式指定时经 `acp_run.model` 传入（支持 `gemini-4-hydrogen`、`gemini-4-neon`、`gemini-4-argon`），未指定时由 `agy` 使用其自身默认。
2. **原生 `acpAgents` 不支持 `variant` / `requestedVariant`**：OMO `3.0.8` 原生 `acpAgents.<id>` schema（[`openchamber/native-config/schema/omo-3.0.8.json`](../openchamber/native-config/schema/omo-3.0.8.json) 第 1616 行起）不存在 `variant` 或 `requestedVariant` 字段；现行默认 JSON 与工作台增量编译均不主动生成该字段。其中界面（[`openchamber/panel/app.js`](../openchamber/panel/app.js)）仅阻止在 `acpAgents` 下新增 `requestedVariant` 并对既有 `requestedVariant` 保持只读保留；`acpAgents` 下的 `variant` 可在界面或原文中手工输入，但在预览与发布时会由服务端严格 `omo-3.0.8.json` schema 校验拒绝。
3. **随包便携参数与局部 `env` 合并边界**：`claude-agent-acp` 与 `agy` 在仓库默认中保留便携命令名；`acpAgents.claude.env` 包含以下 5 项便携非敏感默认（其实际可用性仍依赖本机 Claude/端点支持，尚未独立实测）。由于 OMO `3.0.8` 规定 `acpAgents` 不能置于 agent `preset`，发布时增量合并至全局根 `acpAgents`：**源中显式字段按预览覆盖目标对应字段**（例如默认中的便携 `command`、`args`、`wrapperModel`、`permissionMode`、`timeoutMs`、已声明的 `env` 键与提示词字段均会覆盖本机已有对应键值，原有本机绝对路径 `command` 会被便携命令名替换），**仅未声明字段保留**（如源中省略的 `cwd`、`env` 中未提及的凭据或环境变量及未知兄弟键通过对象逐叶增量合并保留原位）。

### 2.1 `acpAgents.claude` 与 `acpAgents.antigravity` 默认字段

| 代理 | 字段路径 | 默认值 | 边界与说明 |
|---|---|---|---|
| `claude` | `command` / `args` / `cwd` | `"claude-agent-acp"` / `[]` / 省略 | 便携命令名依赖本机 `PATH`；省略 `cwd` 时由外部运行使用会话目录 |
| `claude` | `wrapperModel` | `"magpie/auto/gpt-6.1-terra"` | 仅包装层模型 |
| `claude` | `permissionMode` / `timeoutMs` | `"ask"` / `3600000` | 外部权限询问确认；60 分钟超时 |
| `claude` | `env.ANTHROPIC_MODEL` | `"claude-opus-5-5"` | 默认外部 Claude 模型名（便携配置，端点支持未独立验证） |
| `claude` | `env.CLAUDE_CODE_DISABLE_CLAUDE_MDS` | `"1"` | 禁用 `CLAUDE.md` 记忆加载 |
| `claude` | `env.CLAUDE_CODE_DISABLE_BUNDLED_SKILLS` | `"1"` | 禁用内置 Skills 与工作流 |
| `claude` | `env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS` | `"0"` | 保持启用后台任务能力 |
| `claude` | `env.CLAUDE_CODE_EFFORT_LEVEL` | `"xhigh"` | 默认推理强度（便携配置，端点支持未独立验证） |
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

以下 10 项静态路由与提示词字段直接内联于 [`openchamber/native-config/defaults/oh-my-opencode-slim.json`](../openchamber/native-config/defaults/oh-my-opencode-slim.json) 的 `agents.*` 与 `acpAgents.*` 中（`agents.*` 随受管 `presets["omo-coworkers"]` 发布，`acpAgents.*` 按作用域增量更新到全局根）：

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

以下 `skills` / `mcps` 位于默认原生 JSON 的 `agents.*`（发布时写入受管 `presets["omo-coworkers"].agents`），`council` 位于默认 JSON 根部（发布时更新根 `council`，其中 `council.presets[name]` 整体替换该命名席位映射以移除旧 `gpt-6.1-sol`，并保留其他 `council.presets` 与未声明字段）：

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
| `K03` | `council.presets.default["gemini-4-neon"]` | `model`: `"magpie/auto/gemini-4-neon"`, `variant`: `"high"` |

---

## 6. 工作台开关、随包 Skills 与生效边界

1. **安全开关默认**：`metadata.settings.allowGlobalWrites` 默认 **`false`**（仅开启并勾选服务端返回的 `managedPresetWrite` 等 6 项基础确认，且根 `agents` 与受管预设经保守比对证明相同或兼容后增量写入全局；无法证明兼容或存在冲突时拒绝并保持根配置原样）；`metadata.settings.claudeGuardEnabled` 默认 **`false`**（安装后实际状态在核实前视为 `unknown`，从关切开须勾选 `guardChange` 与 `guardEnable`）；独立 `.omo-coworkers/behavior.json` 固定写入 **`writerTransformEnabled: false`**（旧版 `writer` 运行时转换及 `OMO_COWORKERS_ENABLE_WRITER_ROLE` 已移除且不再执行）。
2. **不设定未显式配置的运行态开关**：默认 JSON 不设置 `liveConfigRefresh`、`presetRouting`、`sidebar` 等运行态刷新/消费开关，工作台 `hotApply` 恒为 `false`，写盘后须手动重载 OpenCode。
3. **随包 Skills（`package.json` `"skills": "skills"`）**：包内随附 [`maintaining-product-engineering-docs`](../skills/maintaining-product-engineering-docs/SKILL.md)、[`domain-modeling`](../skills/domain-modeling/SKILL.md) 与 [`humanizer`](../skills/humanizer/SKILL.md)；外部 Lark 及项目级 Skills 不随包捆绑。
4. **严格输入校验与不完整兼容**：[`openchamber/native-config/native-input-validation.mjs`](../openchamber/native-config/native-input-validation.mjs) 对源文本与增量合并后的候选配置分别执行固定 `omo-3.0.8.json` schema 与语义校验，有意严于 OMO 宽容加载器预处理（例如拒绝已移除的 `council` 成员键 `master` 及非法字段类型），不宣称未来版本兼容或运行态可用。由于 OMO `3.0.8` 预设 schema 采用 `z4.xor` 互斥联合（空结构化 `{ agents: {} }` 会同时匹配平铺与结构化分支而被真实 `loadPluginConfig` 与严格校验器共同拒绝），工作台保持严格校验器与 schema 不做放宽：私有自动保存允许 `{}` 或未完成文本，显式导入仍须通过原生校验；二者均不自动补填占位角色，仅在预览与发布阶段 `source.agents` 缺失或为空时在无 WAL 写入前拦截（`409 EMPTY_AGENT_PRESET`）。
