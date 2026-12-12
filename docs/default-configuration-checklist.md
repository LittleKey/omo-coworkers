# 默认配置确认清单与权威边界（`9.3.0` · 包含可选插件迁移 · 受管 Preset 增量发布 / API v5）

既有 `9.2.1` 基线的历史记录中，发布恢复修复已通过独立审查及沙箱协议验证（离线全套 204 项中 203 项通过、0 失败、1 项可选检查跳过），随后移除默认通用 `councillor` 并通过默认配置定向测试 4/4。`9.3.0` 包含可选插件迁移（收编 `vibeguard`、`stale-reasoning` 与 `claude-advisor` 及其三项 Settings 开关），已完成独立 Oracle 三类 scoped 复审 `PASS`（初审 F1 SSE 溢出 `REJECT` 修复后关闭）、36 文件受限离线全套（308 项中 307 通过、0 失败、1 跳过可选 Playwright）及离线打包检查通过（dry-run），**未安装、未清理旧部署或验证运行态**；既有私有草稿与全局配置未随此调整自动改写。

> - **唯一默认配置数据源**：[`openchamber/native-config/defaults/oh-my-opencode-slim.json`](../openchamber/native-config/defaults/oh-my-opencode-slim.json)（独立平铺默认配置，整合 9 个普通角色模型/等级/技能/MCP、2 个便携 ACP 代理含 `claude` 五项便携 `env`、`disabled_agents: ["claude", "antigravity"]`、`council.presets.default` 的 `astra` / `opus` 双席位映射及角色描述/路由字段；发布时由 [`openchamber/native-config/native-preset.mjs`](../openchamber/native-config/native-preset.mjs) 编译入受管 `presets["omo-coworkers"]` 并增量合并显式根配置）。
> - **独立官方提示词资产与外部行为设置**：7 份官方提示词文件由 [`openchamber/native-config/manifest.json`](../openchamber/native-config/manifest.json)（`version = "7.0.0"`，仅包含 `format`、`version`、`compatibility` 与 `prompts`）管理；三项可选插件开关（`claudeGuardEnabled`、`vibeguardEnabled`、`staleReasoningEnabled`）与固定 `writerTransformEnabled: false` 独立写入 `.omo-coworkers/behavior.json`（`version: 2`，兼容读取 `version: 1`），不写入原生 OMO JSON。
> - **状态与未验证声明**：上述 `204/203` 独立审查与内存浏览器验证为 **`9.2.1` 基线迁移前历史记录**，不冒认为本次新开关的浏览器验证。`9.3.0` 包含可选插件迁移且未改动默认 JSON，已完成独立 Oracle 三类 scoped 复审 `PASS`、36 文件离线受限全套（`.opencode/work/optional-plugin-migration/final/suite-20261201T085830/summary.json`，`308` 中 `307` 通过、`0` 失败、`1` 跳过可选 `WORKBENCH_PLAYWRIGHT`，新开关界面仅执行静态与定向夹具检查）及离线打包检查通过（dry-run）；真实宿主磁盘持久性、实际安装、旧独立插件目录清理/切换、CLI/远端模型、`claude-agent-acp`/`agy` `PATH`、`claude-opus-5-5`/`xhigh` 端点、`observer` 视觉输入、重载及实机视觉仍待执行或核验。`manifest.json` 资产兼容声明：`omo@3.0.8`、`opencode@2.4.2`、`openchamber@2.8.0`（`package.json` 引擎要求 `openchamber >= 2.8.0`、`node >= 20`）。

---

## 1. 角色模型、思考等级与启停默认

现行唯一默认文件 [`openchamber/native-config/defaults/oh-my-opencode-slim.json`](../openchamber/native-config/defaults/oh-my-opencode-slim.json) 定义以下 9 个普通角色（`agents.*`）与 2 个 ACP 包装层角色（`acpAgents.*`），并显式设置 **`disabled_agents: ["claude", "antigravity"]`**，默认关闭两个 ACP 入口并保留其定义（`agents.*` 在发布时写入受管 `presets["omo-coworkers"].agents` 并切换根 `preset: "omo-coworkers"`）。默认文件不再定义通用 `councillor` 角色，Council 仅保留 `astra` 与 `opus` 两席。

| 编号 | 角色 ID | 类别与保护边界 | 默认 `model` / `wrapperModel` | 默认 `variant` | 确认说明与例外 |
|---|---|---|---|---|---|
| `M01` | `orchestrator` | 普通角色（受保护核心） | `magpie/auto/gpt-6.1-sol` | `medium` | 对齐 `magpie` 路由；受保护不可停用 |
| `M02` | `explorer` | 普通角色 | `magpie/auto/gpt-6.1-sol` | `low` | 按默认配置确认 |
| `M03` | `oracle` | 普通角色 | `magpie/auto/gpt-6.3-astra` | `xhigh` | 对齐用户指定模型与等级 |
| `M04` | `designer` | 普通角色 | `magpie/auto/gpt-6-astra` | `medium` | 对齐 `magpie/auto/gpt-6-astra` |
| `M05` | `fixer` | 普通角色 | `magpie/auto/gpt-6.1-sol` | `low` | 按默认配置确认 |
| `M06` | `observer` | 普通角色 | `magpie/auto/gpt-6.1-terra` | `medium` | 未列入 `disabled_agents`，新草稿默认启用；未实测该模型视觉输入 |
| `M07` | `council` | 普通角色 | `magpie/auto/gpt-6.1-sol` | `xhigh` | 与 `council.presets.default` 席位映射独立 |
| `M09` | `document-writer` | 普通角色 | `antigravity/gemini-4-hydrogen` | `high` | 对应单一源提示词 `document-writer.md` |
| `M10` | `lark-operator` | 普通角色 | `magpie/auto/glm-5.3-flash` | `max` | 承担全部飞书交互，包括按指定正文创建/写入文档及回读 |
| `M11` | `claude` | ACP 代理（包装层） | `wrapperModel`: `magpie/auto/gpt-6.1-terra` | **原生不支持** | 见第 2 节原生隔离说明 |
| `M12` | `antigravity` | ACP 代理（包装层） | `wrapperModel`: `magpie/auto/gpt-6.1-terra` | **原生不支持** | 见第 2 节原生隔离说明 |

---

## 2. ACP 代理默认与原生 schema 隔离边界

1. **`wrapperModel` ≠ 外部代理内部模型**：`wrapperModel` 仅决定 OpenCode 调用外部 ACP 代理时包装层的 LLM。`claude` 的内部模型由本机外部环境/配置（含默认便携 `env.ANTHROPIC_MODEL`）决定；`antigravity` 的内部模型仅在任务显式指定时经 `acp_run.model` 传入（支持 `gemini-4-hydrogen`、`gemini-4-neon`、`gemini-4-argon`），未指定时由 `agy` 使用其自身默认。
2. **原生 `acpAgents` 不支持代理对象直接字段 `variant` / `requestedVariant` / `wrapperVariant`**：默认 JSON 与增量编译不主动生成它们。结构化界面对这些直接字段阻止新增、对既有值只读展示，并保留原文入口；`env.variant` 等环境变量键可正常编辑。高级原文允许保留输入，预览与发布时仍由服务端严格 schema 校验拒绝不支持的直接字段。
3. **随包便携参数与局部 `env` 合并边界**：`claude-agent-acp` 与 `agy` 在仓库默认中保留便携命令名；`acpAgents.claude.env` 包含以下 5 项便携非敏感默认（其实际可用性仍依赖本机 Claude/端点支持，尚未独立实测）。由于 OMO `3.0.8` 规定 `acpAgents` 不能置于 agent `preset`，发布时增量合并至全局根 `acpAgents`：**源中显式字段按预览覆盖目标对应字段**（例如默认中的便携 `command`、`args`、`wrapperModel`、`permissionMode`、`timeoutMs`、已声明的 `env` 键与提示词字段均会覆盖本机已有对应键值，原有本机绝对路径 `command` 会被便携命令名替换），**仅未声明字段保留**（如源中省略的 `cwd`、`env` 中未提及的凭据或环境变量及未知兄弟键通过对象逐叶增量合并保留原位）。

### 2.1 `acpAgents.claude` 与 `acpAgents.antigravity` 默认字段

| 代理 | 字段路径 | 默认值 | 边界与说明 |
|---|---|---|---|
| `claude` | `command` / `args` / `cwd` | `"env"` / `["-u", "BILLION_CONTEXT_PROXY", "-u", "BILI_PROVIDER_REWRITES", "claude-agent-acp"]` / 省略 | 依赖本机 `PATH` 中支持 `-u` 的 `env` 与 `claude-agent-acp`；移除继承的 bili 宿主路由变量，让 Claude 的 bili hook 管理自己的代理；默认继承会话目录（已有配置 cwd 仍按适配器优先级生效），调用者可用任务区块外唯一 `<claude_cwd>` 显式指定 ASCII 绝对路径（完整委派 prompt 受 ASCII 检查，原生独立 cwd 字段可含 Unicode）；不从证据路径推断，cwd 非授权或沙箱，默认 ask 不变 |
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

## 3. 7 份官方外部提示词资产（`manifest.json`）

以下 7 份提示词文件由 [`openchamber/native-config/manifest.json`](../openchamber/native-config/manifest.json) 索引，在 `NativeWorkbench` 构造时经 [`openchamber/native-config/prompt-resources.mjs`](../openchamber/native-config/prompt-resources.mjs) 读取源文件并校验 SHA-256；后续预览与发布复核已加载正文、目标资产快照及预览一致性。**其中 `document-writer.md` 以 [`openchamber/plugin/roles/document-writer.md`](../openchamber/plugin/roles/document-writer.md) 为单一源，其余 6 份位于 `openchamber/native-config/prompts/`**；这 7 个清单精确根路径（`oh-my-opencode-slim/*.md`）归扩展官方管理：一致文件保持不变，缺失文件创建；内容不同时，预览逐项发出 `OFFICIAL_PROMPT_OVERWRITE` 提醒并在界面标为 `将覆盖更新`（无需额外确认），仅在显式发布时覆盖更新，无关自定义文件不受影响。**非官方定义内容冲突——包括冲突的内联 `prompt`/`appendPrompt`、同名反向 `_append`/非 `_append` 文件或选中预设子目录提示词资源——仍报 `409 PERSONAL_CONTENT_BLOCKED` 并返回规范 `resource` 及可选 `field`**：

| 编号 | 目标安装路径 | 仓库源文件 | SHA-256 | 关键约束摘要 |
|---|---|---|---|---|
| `P01` | `oh-my-opencode-slim/orchestrator_append.md` | [`openchamber/native-config/prompts/orchestrator_append.md`](../openchamber/native-config/prompts/orchestrator_append.md) | `09ebc1c2ca61bec3d78da4f765841b5a67ac6e63722830f8242b4067da81ba7e` | 规范任务交接、证据/版本传递、`bcp_save` 边界、1 初审 + 最多 2 复审、高风险独立 Oracle 门控及 `rg`/`-uu`/`\|\| true`；飞书交接绑定精确正文版本、目标修订、授权与回读；分工与角色身份隔离由 orchestrator 管理；writer 派发存储无关的内容工作，不传平台操作知识，保留业务主题与必要引用中的平台名 |
| `P02` | `oh-my-opencode-slim/oracle_append.md` | [`openchamber/native-config/prompts/oracle_append.md`](../openchamber/native-config/prompts/oracle_append.md) | `3e8387bf74dcbdefbb259e573f611b7876ee18cc4be2932263cc97427801df27` | 规定独立评审 `PASS`/`REJECT`/`BLOCKED`（裁决不等于执行或发布授权）；纯表达交 `document-writer`，保留语义/风险判断 |
| `P03` | `oh-my-opencode-slim/explorer_append.md` | [`openchamber/native-config/prompts/explorer_append.md`](../openchamber/native-config/prompts/explorer_append.md) | `c6d4e92a0552809f7dc6721b0a119765a55d1d9b6070c5cafa4d84093567d173` | 有界调查、区分观察与推断、披露搜索边界与精确位置 |
| `P04` | `oh-my-opencode-slim/designer_append.md` | [`openchamber/native-config/prompts/designer_append.md`](../openchamber/native-config/prompts/designer_append.md) | `fb9ec7703bcfb6edf01a906bae40b8d33c0e2b521fe74dfca54846c738b5dc9c` | 遵循既有设计约束、目标受众界面文案、未检视图像不声明视觉结果 |
| `P05` | `oh-my-opencode-slim/fixer_append.md` | [`openchamber/native-config/prompts/fixer_append.md`](../openchamber/native-config/prompts/fixer_append.md) | `7a0e0126b772351048d6f587cc43a88ffe65ceec85d15a255a51c0c18d30a477` | 优先专用 Grep/Glob；shell 中使用 `rg`/`-uu`/`\|\| true` |
| `P06` | `oh-my-opencode-slim/document-writer.md` | [`openchamber/plugin/roles/document-writer.md`](../openchamber/plugin/roles/document-writer.md) | `4fabc930054fa57eb446128d57c9f30ddc0a17226755ec4fa20282a1060fd6b2` | **单一源**：按 orchestrator 分派负责内容与授权本地文档，不接收平台操作知识；规定 `MODE: WRITE/REVIEW`、`PROFILE: COMMUNICATION/FORMAL`、受众简报、只读/非作者复审与 Oracle/发布门控；FORMAL 交付绑定版本或保留快照，本地审查目标需保留快照，外部版本目标需精确修订及绑定该修订的可读快照，身份或覆盖证据不足时 BLOCKED |
| `P07` | `oh-my-opencode-slim/lark-operator.md` | [`openchamber/native-config/prompts/lark-operator.md`](../openchamber/native-config/prompts/lark-operator.md) | `480e4cb5cdc6621f499ade2700aec562603b003059f99d36b487b98ea3a83fd6` | 按 orchestrator 分派执行全部飞书交互，包括按指定正文创建/写入文档及回读，不擅改业务含义，不感知另一角色；排除本地代码/配置修改，保留授权/有界监听与状态先查询原则 |

---

## 4. 角色描述与包装路由默认（直接内联于默认 JSON）

以下 10 项静态路由与提示词字段直接内联于 [`openchamber/native-config/defaults/oh-my-opencode-slim.json`](../openchamber/native-config/defaults/oh-my-opencode-slim.json) 的 `agents.*` 与 `acpAgents.*` 中（`agents.*` 随受管 `presets["omo-coworkers"]` 发布，`acpAgents.*` 按作用域增量更新到全局根）：

| 编号 | 原生 JSON 路径 | 约束与行为概要 |
|---|---|---|
| `R01` | `agents.document-writer.description` | 面向指定读者在派发范围内起草、适配与审校内容及本地文档；排除内部代理状态与技术决策 |
| `R02` | `agents.document-writer.orchestratorPrompt` | 规定派发时机（简单问答直答，实质读者合成/正式文档再派发）、必传 `MODE`/`PROFILE`/受众/目的/来源/边界及非作者独立评审分工；交付内容或授权本地文档，经主会话获取 operator 来源与回读证据 |
| `R03` | `agents.lark-operator.description` | 执行派发的飞书读取与平台操作，包括按指定内容创建/写入文档，并向 orchestrator 返回实测结果 |
| `R04` | `agents.lark-operator.orchestratorPrompt` | 全部飞书操作交 `lark-operator`；主会话传递精确正文产物/版本、目标修订、范围与授权，回读交 writer 检查；operator 保留业务含义并区分平台验证与内容验收，本地 Skill 文件（含 `lark-skill-maker`）工作交 `fixer` |
| `R05` | `acpAgents.antigravity.description` | 支持按次选择 Hydrogen、Neon 或 Argon 模型的外部 Antigravity CLI 代理 |
| `R06` | `acpAgents.antigravity.prompt` | 包装层提示词：精确调用一次 `acp_run`（`agent="antigravity"`，`prompt` 原文透传），仅显式要求时传入 `model`，不从 `wrapperModel` 推断 |
| `R07` | `acpAgents.antigravity.orchestratorPrompt` | 请求 Antigravity CLI/独立 Gemini 视角或 writer 不可用时使用，接管 writer 全部职责；不可用仅指显式停用或重试一次后仍有 provider 错误，证据缺失、任务拒绝及评审拒绝不触发 fallback；重试或交接前检查部分工作及未知写入结果，只续做剩余工作；精确传递 `gemini-4-hydrogen`/`gemini-4-neon`/`gemini-4-argon` selector，未指定则省略内部模型使用外部默认，不从 `wrapperModel` 推断或追加 effort 后缀；提供完整任务、范围、验证负责人及可读证据路径，要求引用证据并披露限制 |
| `R08` | `acpAgents.claude.description` | 架构、调试与聚焦实现的高级协作者；委派批量执行以节省用量 |
| `R09` | `acpAgents.claude.prompt` | 包装层提示词：唯一 `<claude_task>...</claude_task>` 正文完整原样且保持指令顺序传为 prompt，精确调用一次 acp_run；可选任务区块外唯一 `<claude_cwd>` 绝对路径仅传 cwd，省略则继承会话目录，不猜路径；拒绝缺失、重复、空或畸形 task 及重复、空、畸形或非绝对 cwd；ASCII 英文出站任务上限 512 KiB，外层 cwd 路径须 ASCII，原生独立 cwd 字段可含 Unicode；不转发区块外 Agent Progress、分配及宿主元数据；全英文沟通约束 wrapperModel 发给 Claude 的消息，不限制 Claude 的回复语言、格式、长度或内容；回复原样返回，不翻译、概括、重排或增补 |
| `R10` | `acpAgents.claude.orchestratorPrompt` | 按任务分析、实现、调试及验证，自选授权范围内工具；聚焦判断、定向调查及关键实现，避免批量机械改写、重复搜索、大套检查和常规迁移；有合适工具则委派，否则将批量执行交给调用者，不假定子 agent 存在；允许必要小规模读改及定向检查；caller 与 wrapperModel 使用全英文向 Claude 沟通，不向任务附加通用回复要求；唯一 ASCII 英文 task 以 `Task:` 开头，完整派发 <= 524288 字节，可选区块外显式 cwd；提供可读证据，内容文件可任意语言；外部提交或发布须明确授权 |

调用者必须在每个 `<claude_task>` 正文中写入上述执行偏好（聚焦判断、定向调查及关键改动，避免大量底层机械工作；有合适工具则委派，否则将批量执行交给调用者；允许必要小规模读改及定向检查），确保外部 Claude 收到；wrapper 不追加或改写任务。

---

## 5. 逐角色 `skills` / `mcps` 与 `council.presets.default` 映射

以下 `skills` / `mcps` 位于默认原生 JSON 的 `agents.*`（发布时写入受管 `presets["omo-coworkers"].agents`），`council` 位于默认 JSON 根部（发布时更新根 `council`，其中 `council.presets[name]` 整体替换该命名席位映射以移除旧 `gpt-6.1-sol`，并保留其他 `council.presets` 与未声明字段）：

| 编号 | 配置路径 | 确认默认值 |
|---|---|---|
| `S01` | `agents.orchestrator` | `skills`: `["*", "!lark-*", "!designing-work-loops", "!managing-lark-project-folder"]` · `mcps`: `["gh_grep"]` |
| `S02` | `agents.oracle` | `skills`: `["find-code-simplifications"]` · `mcps`: `[]` |
| `S03` | `agents.explorer` | `skills`: `[]` · `mcps`: `[]` |
| `S04` | `agents.designer` | `skills`: `[]` · `mcps`: `[]` |
| `S05` | `agents.fixer` | `skills`: `["use-modern-go"]` · `mcps`: `[]` |
| `S06` | `agents.observer` | `skills`: `[]` · `mcps`: `[]` |
| `S07` | `agents.council` | `skills`: `[]` · `mcps`: `[]` |
| `S09` | `agents.document-writer` | `skills`: `["maintaining-product-engineering-docs", "yogo-products"]` · `mcps`: `[]` |
| `S10` | `agents.lark-operator` | `skills`: 24 项 `lark-*` + `designing-work-loops` + `managing-lark-project-folder` + `maintaining-product-engineering-docs` + `yogo-products`（共 28 项） · `mcps`: `[]` |
| `K01` | `council.default_preset` | `"default"` |
| `K02` | `council.presets.default["astra"]` | `model`: `"magpie/auto/gpt-6.3-astra"`, `variant`: `"xhigh"` |
| `K03` | `council.presets.default["opus"]` | `model`: `"claude-agent/opus"`, `variant`: `"xhigh"` |

---

## 6. 工作台开关、随包 Skills 与生效边界

1. **安全开关与可选插件开关默认**：`metadata.settings.allowGlobalWrites` 默认 **`false`**（开启后，服务端自动检查通过且用户明确发布固定预览，才增量写入全局；根 `agents` 与受管预设无法证明兼容或存在冲突时，拒绝并保持根配置原样，无需逐项勾选）；三项独立可选插件开关——`claudeGuardEnabled`（默认 **`false`**，保留既有用户选择）、`vibeguardEnabled`（默认 **`false`**）与 `staleReasoningEnabled`（默认 **`false`**）——先保存到私有草稿，随明确发布独立写入 `.omo-coworkers/behavior.json`（`version: 2`，兼容只读 `version: 1`）并固定 **`writerTransformEnabled: false`**（旧版 `writer` 运行时转换及 `OMO_COWORKERS_ENABLE_WRITER_ROLE` 已移除且不再执行）。原生 OMO JSON 不包含上述行为开关；Settings 是新开关的唯一启用权威（不读取 `plugins/vibeguard/rules.json` 中的 `enabled: true`、环境变量或旧独立安装副本），启用前若本机仍存在旧独立插件发现目录须先单独备份清理；所有开关修改后须手动重载 OpenCode 且运行态在核实前保持 `runtimeConfirmed: false`（不支持热切换）。
2. **不设定未显式配置的运行态开关**：默认 JSON 不设置 `liveConfigRefresh`、`presetRouting`、`sidebar` 等运行态刷新/消费开关，工作台 `hotApply` 恒为 `false`，写盘后须手动重载 OpenCode。
3. **随包 Skills（`package.json` `"skills": "skills"`）**：包内随附 [`maintaining-product-engineering-docs`](../skills/maintaining-product-engineering-docs/SKILL.md)、[`domain-modeling`](../skills/domain-modeling/SKILL.md) 与 [`humanizer`](../skills/humanizer/SKILL.md)；外部 Lark 及项目级 Skills 不随包捆绑。
4. **严格输入校验与不完整兼容**：[`openchamber/native-config/native-input-validation.mjs`](../openchamber/native-config/native-input-validation.mjs) 对源文本与增量合并后的候选配置分别执行固定 `omo-3.0.8.json` schema 与语义校验，有意严于 OMO 宽容加载器预处理（例如拒绝已移除的 `council` 成员键 `master` 及非法字段类型），不宣称未来版本兼容或运行态可用。由于 OMO `3.0.8` 预设 schema 采用 `z4.xor` 互斥联合（空结构化 `{ agents: {} }` 会同时匹配平铺与结构化分支而被真实 `loadPluginConfig` 与严格校验器共同拒绝），工作台保持严格校验器与 schema 不做放宽：私有自动保存允许 `{}` 或未完成文本，显式导入仍须通过原生校验；二者均不自动补填占位角色，仅在预览与发布阶段 `source.agents` 缺失或为空时在无 WAL 写入前拦截（`409 EMPTY_AGENT_PRESET`）。
