# 默认配置确认清单（历史 68 项基线 + 原生 JSON v5 现行权威说明）

> **现行唯一默认权威（`8.0.3` 原生 JSON 重构）**：当前版本已重构为原生 JSON 直编、独立私有草稿（`native-v1/`）与整份文件覆盖发布（工作台 API v5）。**唯一活跃默认配置数据源已变更为 [`openchamber/native-config/defaults/oh-my-opencode-slim.json`](../openchamber/native-config/defaults/oh-my-opencode-slim.json)**（整合了本清单确认的普通角色模型/等级、`S01`–`S10` 字面 `skills`/`mcps`、`K01`–`K03` `council.presets.default` 双席位映射、`R01`–`R10` 描述/路由叶子及便携 ACP 入口）。
> **清单历史数据说明**：下文 `M01`–`M12`、`C01`–`C11`、`A01`–`A08`、`P01`–`P07`、`R01`–`R10`、`G01`–`G03`、`B01`–`B04`、`S01`–`S10`、`K01`–`K03` 保留原始 68 项逐项确认记录不作批量改写；**请结合第 7 节补充边界与第 9 节原生 JSON v5 权威更新理解当前生效方式**（例如 `S01`–`S10` 与 `K01`–`K03` 现已直接写入默认原生 JSON 并随整份发布覆盖管理，不再适用旧版“外部非托管不写入”路径；`recommended-models.json`、`recommended-role-grants.json`、`acpAgents.*.requestedVariant` 与按推荐版本升级迁移均已退为历史元数据）。
> **包版本与状态**：`package.json` 与 `openchamber/panel/model.js` 仍为 `8.0.3` / API v5（**未提交、未安装、未发布、未写入全局**）；`R1`–`R6` 已闭环，独立 Oracle 终审复审 2/2 在普通正确性、安全/隐私/权限及持久化与恢复边界均给出 **PASS**（不构成发布授权）；仓库离线全套单测 261 项中 **260 通过、0 失败、1 项可选浏览器视觉检查跳过**（显式选用已安装 `3.0.8` 加载器与 `2.8.1` 解析夹具；跳过项需自备 `WORKBENCH_PLAYWRIGHT`，未声称通过）；真实宿主、CLI/模型/ACP 执行与运行态生效尚未验证。
> **兼容声明基线**：`omo@3.0.8`、`opencode@2.4.2`、`openchamber@2.8.0`（[`openchamber/native-config/manifest.json`](../openchamber/native-config/manifest.json) `version = "7.0.0"`，7 份冻结提示词资产不变）。

## 确认结果总览

以下为原始 68 项逐项确认决议（现行落盘位置与管理边界已按上方“现行唯一默认权威”收口至 `defaults/oh-my-opencode-slim.json` 与整份文件发布流程）：

- **显式覆写（`M03`）**：`oracle` 确认为 `magpie/auto/gemini-4-neon`、`variant = "high"`（显式覆写，不采用当前全局配置中的 `magpie/auto/gpt-6-astra` / `xhigh`）。
- **原生配置隔离 ACP 私有意向（`M11`/`C03`、`M12`/`A03`）**：`claude` 与 `antigravity` 在原生 OMO `acpAgents` schema 中不支持 `requestedVariant`，现行 `defaults/oh-my-opencode-slim.json` 不包含该字段；原 `recommended-models.json` 中的 `requestedVariant = "high"` 仅作为历史推荐元数据保留，非现行运行时功能。
- **其余普通角色、ACP、提示词、叶子、守卫与技能项按建议确认**：`M01`–`M02`、`M04`–`M10`（含 `M08 councillor` 保留 `openai/gpt-6-astra` / `xhigh`）、`C01`–`C02`、`C04`–`C11`、`A01`–`A02`、`A04`–`A08`、`P01`–`P07`、`R01`–`R10`、`G01`–`G03`、`B01`–`B04` 均已整合进现行默认 JSON 或独立冻结资产。
- **`S01`–`S10` 与 `K01`–`K03` 归属变更**：原确认值本身（`skills`、`mcps`、`council.presets.default`）保持不变，但已从早期 v4“外部非托管”迁移为**直接纳入 `defaults/oh-my-opencode-slim.json` 并随原生 JSON 整份覆盖发布**（见第 7 节与第 9 节）。

---

## 1. 全部角色模型、思考等级与启停默认（`M01`–`M12`）

本节对应 [`openchamber/native-config/recommended-models.json`](../openchamber/native-config/recommended-models.json) 与 [`openchamber/native-config/workbench-state.mjs`](../openchamber/native-config/workbench-state.mjs) 中 `initialDraft()` 的 12 个工作台托管角色（10 个普通角色 + 2 个 ACP 包装层角色）。

| 编号 | 角色 ID | 类别 | 原默认（8.0.2） | 确认 `model` / `wrapperModel`（8.1.0） | 确认 `variant` / `requestedVariant`（8.1.0） | 确认 `enabled`（8.1.0） | 状态与说明 |
|---|---|---|---|---|---|---|---|
| `M01` | `orchestrator` | 普通角色（锁定不可停用） | `openai/gpt-6-astra` / `low` / `true` | `magpie/auto/gpt-6.1-sol` | `medium` | `true` | **已确认** · 模型与等级对齐全局 `magpie` 方案 |
| `M02` | `explorer` | 普通角色 | `openai/gpt-6.1-terra` / `medium` / `true` | `magpie/auto/gpt-6.1-sol` | `low` | `true` | **已确认** · 模型与等级对齐全局 `magpie` 方案 |
| `M03` | `oracle` | 普通角色 | `magpie/agy-cli/gemini-4-neon` / `high` / `true` | `magpie/auto/gemini-4-neon` | `high` | `true` | **已确认（用户显式覆写）** · 全局现用配置为 `magpie/auto/gpt-6-astra` / `xhigh`；本次显式覆写为 `magpie/auto/gemini-4-neon` / `high`，不与全局旧值对齐 |
| `M04` | `designer` | 普通角色 | `openai/gpt-6-astra` / `medium` / `true` | `magpie/auto/gpt-6-astra` | `medium` | `true` | **已确认** · 模型路由变更为 `magpie/auto/gpt-6-astra` |
| `M05` | `fixer` | 普通角色 | `openai/gpt-6.2-sol` / `low` / `true` | `magpie/auto/gpt-6.1-sol` | `low` | `true` | **已确认** · 模型变更为 `magpie/auto/gpt-6.1-sol` |
| `M06` | `observer` | 普通角色 | `openai/gpt-6.1-terra` / `medium` / `false` | `magpie/auto/gpt-6.1-terra` | `medium` | `true` | **已确认** · 路由变更且新草稿默认由 `false` 改为 `true`；启用后需确认所选模型支持视觉输入 |
| `M07` | `council` | 普通角色 | `openai/gpt-6.1-sol` / `xhigh` / `true` | `magpie/auto/gpt-6.1-sol` | `xhigh` | `true` | **已确认** · 路由变更为 `magpie/auto/gpt-6.1-sol`；不影响外部 `council` 席位（见 `K01`–`K03`） |
| `M08` | `councillor` | 普通角色（锁定不可停用） | `openai/gpt-6-astra` / `xhigh` / `true` | `openai/gpt-6-astra` | `xhigh` | `true` | **已确认例外（保留旧推荐）** · 全局源未显式配置 `councillor` 且不从外部 `council` 席位反推；随其余项按建议确认保留旧推荐 |
| `M09` | `document-writer` | 普通角色 | `magpie/agy-cli/gemini-4-hydrogen` / `medium` / `true` | `magpie/auto/gemini-4-hydrogen` | `high` | `true` | **已确认** · 模型路由与等级对齐全局配置 |
| `M10` | `lark-operator` | 普通角色 | `openai/gpt-6.1-terra` / `medium` / `true` | `magpie/auto/glm-5.3-flash` | `max` | `true` | **已确认** · 模型与等级对齐全局配置 |
| `M11` | `claude` | ACP 代理（包装层） | `wrapperModel`: `openai/gpt-6.1-terra` / `requestedVariant`: `medium` / `true` | `wrapperModel`: `magpie/auto/gpt-6.1-terra` | `requestedVariant`: `high` | `true` | **已确认** · 保留私有意向字段 `requestedVariant` 并设为 `high`；全部连接与行为字段见 `C01`–`C11` |
| `M12` | `antigravity` | ACP 代理（包装层） | `wrapperModel`: `magpie/agy-cli/gemini-4-neon` / `requestedVariant`: `high` / `true` | `wrapperModel`: `magpie/auto/gpt-6.1-terra` | `requestedVariant`: `high` | `true` | **已确认** · 保留私有意向字段 `requestedVariant`（规范化原输入 `requestVariant` 拼写）并设为 `high`；全部连接字段见 `A01`–`A08` |

> **例外说明（`M03 oracle` 与 `M08 councillor`）**：全部 12 个角色中有两项非“从当前全局直采对齐”的已确认例外：（1）`M03 oracle`：全局源仍为 `magpie/auto/gpt-6-astra` / `xhigh`，本次确认为显式覆写 `magpie/auto/gemini-4-neon` / `high`；（2）`M08 councillor`：当前全局配置未显式声明 `councillor` 的 `model` 与 `variant`，且不从 `council` 实际席位（`K02`、`K03`）推断赋值，已随其余项按建议显式确认保留旧推荐 `openai/gpt-6-astra` / `xhigh`。

---

## 2. ACP 代理逐字段默认与语义边界（`C01`–`C11`、`A01`–`A08`）

### ACP 核心语义与安全隔离约束

1. **`wrapperModel` ≠ 外部代理内部模型**：`wrapperModel` 仅决定 OpenCode 调用外部 ACP 代理时包装层的 LLM，不控制外部 CLI 内部模型。`claude` 的内部模型由本机外部环境/运行时决定；`antigravity` 的内部模型仅在任务显式要求时通过 `acp_run` 的 `model` 参数指定（支持 `gemini-4-hydrogen`、`gemini-4-neon`、`gemini-4-argon`），未指定时由 `agy` 使用其自身默认（见 `R06`、`R07`）。
2. **`requestedVariant` 私有意向保留与原生 schema 隔离**：OMO 3.0.8 原生 `acpAgents.<id>` schema（[`openchamber/native-config/schema/omo-3.0.8.json`](../openchamber/native-config/schema/omo-3.0.8.json) 第 1616–1686 行）不存在 `variant` 或 `requestedVariant` 字段，工作台投影（[`openchamber/native-config/workbench-projection.mjs`](../openchamber/native-config/workbench-projection.mjs) 第 77–78 行）亦不会写入该字段；`requestedVariant` 仅为工作台私有意向元数据，不进入原生运行配置。`8.1.0` 已确认在 `recommended-models.json` 中保留 `claude` 与 `antigravity` 的 `requestedVariant = "high"`（其中 `antigravity` 输入中的 `requestVariant` 拼写已规范化为既有字段 `requestedVariant`），且不投影到原生 ACP。
3. **本机绝对路径、凭据与受保护环境变量不进仓库**：全局配置中 `claude` / `antigravity` 的本机绝对可执行路径仅保留于个人本机配置，绝不复制到仓库默认；`ANTHROPIC_MODEL`、`CLAUDE_CODE_EFFORT_LEVEL` 及任意凭据保留在外部本机环境，不读取、不展示其值、不纳入仓库确认默认。

### 2.1 `claude` 逐字段清单（`C01`–`C11`）

| 编号 | 字段路径（`draft.roles.claude.*`） | 原默认（8.0.2） | 确认默认（8.1.0） | 状态与说明 |
|---|---|---|---|---|
| `C01` | `enabled` | `true` | `true` | **已确认** · 新建草稿默认启用 |
| `C02` | `wrapperModel` | `openai/gpt-6.1-terra` | `magpie/auto/gpt-6.1-terra` | **已确认** · 仅包装层模型，不指定 Claude 内部模型 |
| `C03` | `requestedVariant` | `medium` | **`"high"`** | **已确认（保留并设值）** · 保留工作台私有意向字段并设为 `"high"`；原生 ACP 不存在此字段，不写入原生配置 |
| `C04` | `command` | `claude-agent-acp` | `claude-agent-acp` | **已确认** · 便携命令名；全局本机绝对可执行路径保留在外部不入库，使用该便携值需本机 `PATH` 可解析 |
| `C05` | `args` | `[]` | `[]` | **已确认** · 保持便携空参数列表 |
| `C06` | `cwd` | 省略（未设置） | **省略（未设置）** | **已确认** · 缺省时由外部运行使用当前会话目录 |
| `C07` | `permissionMode` | `ask` | `ask` | **已确认** · 仅控制外部 ACP 内部权限策略，不等于 `enabled`，也不绕过宿主 spawn 权限；修改连接/权限字段将在发布预览触发 `acpExecution` 显式确认 |
| `C08` | `timeoutMs` | `0`（无超时） | `3600000`（60 分钟） | **已确认** · 新草稿起始默认由无超时改为 `3600000` ms；旧版 `acp-settings.mjs` 路径语义见第 8 节 |
| `C09` | `behaviorEnv.CLAUDE_CODE_DISABLE_CLAUDE_MDS` | 未设置 | `"1"` | **已确认** · 面板标签：`禁用 CLAUDE.md 记忆加载`（`"1"` = 禁用，`"0"` = 启用）；已确认默认设为禁用 |
| `C10` | `behaviorEnv.CLAUDE_CODE_DISABLE_BUNDLED_SKILLS` | 未设置 | `"1"` | **已确认** · 面板标签：`禁用内置 Skills 与工作流`（`"1"` = 禁用，`"0"` = 启用）；已确认默认设为禁用 |
| `C11` | `behaviorEnv.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS` | 未设置 | `"0"` | **已确认** · 面板标签：`禁用后台任务能力`（`"1"` = 禁用，`"0"` = 启用）；已确认值为 `"0"`，即保持启用后台任务能力 |

> **受保护外部保留项（不纳入默认编号）**：`claude.env.ANTHROPIC_MODEL`、`claude.env.CLAUDE_CODE_EFFORT_LEVEL` 与本机 `command` 绝对路径保留在本机配置中，未读取其值，也不会被默认配置覆盖或清空。

### 2.2 `antigravity` 逐字段清单（`A01`–`A08`）

| 编号 | 字段路径（`draft.roles.antigravity.*`） | 原默认（8.0.2） | 确认默认（8.1.0） | 状态与说明 |
|---|---|---|---|---|
| `A01` | `enabled` | `true` | `true` | **已确认** · 新建草稿默认启用 |
| `A02` | `wrapperModel` | `magpie/agy-cli/gemini-4-neon` | `magpie/auto/gpt-6.1-terra` | **已确认** · 仅包装层模型，不决定 `agy` 内部模型（按次通过 `acp_run.model` 显式传入或使用 `agy` 默认） |
| `A03` | `requestedVariant` | `high` | **`"high"`** | **已确认（保留并设值）** · 保留工作台私有意向字段（原输入 `requestVariant` 拼写已规范化为 `requestedVariant`）并设为 `"high"`；原生 ACP 不存在此字段，不写入原生配置 |
| `A04` | `command` | `agy` | `agy` | **已确认** · 便携命令名；全局本机绝对可执行路径保留在外部不入库，使用该便携值需本机 `PATH` 可解析 |
| `A05` | `args` | `["acp"]` | `["acp"]` | **已确认** · 保持便携启动子命令参数 |
| `A06` | `cwd` | 省略（未设置） | **省略（未设置）** | **已确认** · 缺省时由外部运行使用当前会话目录 |
| `A07` | `permissionMode` | `ask` | `ask` | **已确认** · 内部权限策略为询问确认；变更时触发发布 `acpExecution` 确认 |
| `A08` | `timeoutMs` | `0`（无超时） | `3600000`（60 分钟） | **已确认** · 新草稿起始默认由无超时改为 `3600000` ms |

---

## 3. 活动提示词文件（`P01`–`P07`，均未变更）

7 份随包交付的活动提示词文件当前与全局配置逐字节一致，本轮已确认维持原状，不修改冻结资源、`manifest.json` 及其 SHA-256。

| 编号 | 目标安装路径 | 项目源文件（相对路径） | SHA-256 | 实际行为摘要（基于源码） | 状态 |
|---|---|---|---|---|---|
| `P01` | `oh-my-opencode-slim/orchestrator_append.md` | [`openchamber/native-config/prompts/orchestrator_append.md`](../openchamber/native-config/prompts/orchestrator_append.md) | `6e597a5ff764bce909772a82ad3f4588a4e228613e6ee18e10d18002653edd08` | 规范任务交接、版本/证据传递、`bcp_save` 边界、1 初审 + 最多 2 复审及高风险独立 Oracle 门控；规定软件开发者默认受众（仅限当前对话，不跨文档污染）、`document-writer` 分派与 `COMM`/`FORMAL` 隔离；要求 shell 搜索使用 `rg`/`-uu`/`\|\| true` | **已确认 · 未变更** |
| `P02` | `oh-my-opencode-slim/oracle_append.md` | [`openchamber/native-config/prompts/oracle_append.md`](../openchamber/native-config/prompts/oracle_append.md) | `3e8387bf74dcbdefbb259e573f611b7876ee18cc4be2932263cc97427801df27` | 规定独立评审输出 `PASS`/`REJECT`/`BLOCKED`（证据不足仍报告已知缺陷，裁决不等于执行或发布授权）；将纯文字表达问题交 `document-writer`，保留事实/技术/决策/风险（含改变语义或承诺强度的措辞）判断；要求复审基于未解决项与可信增量或全量重读 | **已确认 · 未变更** |
| `P03` | `oh-my-opencode-slim/explorer_append.md` | [`openchamber/native-config/prompts/explorer_append.md`](../openchamber/native-config/prompts/explorer_append.md) | `c6d4e92a0552809f7dc6721b0a119765a55d1d9b6070c5cafa4d84093567d173` | 要求按分派问题有界调查（不做全仓盘点）、区分观察与推断、标明搜索边界与未知项、给出精确路径/符号/行号/版本，并优先使用专用搜索工具及 `rg`/`-uu` | **已确认 · 未变更** |
| `P04` | `oh-my-opencode-slim/designer_append.md` | [`openchamber/native-config/prompts/designer_append.md`](../openchamber/native-config/prompts/designer_append.md) | `fb9ec7703bcfb6edf01a906bae40b8d33c0e2b521fe74dfca54846c738b5dc9c` | 维护任务遵循既有 token/组件/约定（仅明确要求时探索新视觉方向）；界面文案使用目标受众语言；仅在检视过截图/图像/快照后才能声明视觉结果，否则只描述代码意图并说明未视觉验证 | **已确认 · 未变更** |
| `P05` | `oh-my-opencode-slim/fixer_append.md` | [`openchamber/native-config/prompts/fixer_append.md`](../openchamber/native-config/prompts/fixer_append.md) | `7a0e0126b772351048d6f587cc43a88ffe65ceec85d15a255a51c0c18d30a477` | 优先使用专用 Grep/Glob 工具；在 shell 命令及管道中使用 `rg` 代替 `grep`，搜索隐藏/忽略文件时加 `-uu`，无匹配场景加 `\|\| true` 避免中断 `&&`/`set -e` 脚本 | **已确认 · 未变更** |
| `P06` | `oh-my-opencode-slim/document-writer.md` | [`openchamber/plugin/roles/document-writer.md`](../openchamber/plugin/roles/document-writer.md) | `36ef44de293053e5fbeb743851d63ba5c9965a85c78147e2b40dacc50f71fd9d` | 规定 `MODE: WRITE/REVIEW` 与 `PROFILE: COMMUNICATION/FORMAL`（省略即 `FORMAL`）、受众简报与事实/决策/版本诚实；`FORMAL` 写作须最小授权修改、回读校验与 SHA-256 绑定；`REVIEW` 禁止作者自审并输出 `PASS`/`REJECT`/`BLOCKED`；严格区分内容留存与业务发布并遵守 Oracle 风险门控 | **已确认 · 未变更** |
| `P07` | `oh-my-opencode-slim/lark-operator.md` | [`openchamber/native-config/prompts/lark-operator.md`](../openchamber/native-config/prompts/lark-operator.md) | `b6e2bee850cf8ff2a5d9ab6ebea03f6c1695aae34eda6beea6aac11f88b31abb` | 承担独立飞书读取、资源管理与平台操作（排除正式文档写作与本地代码/配置/Skill 维护）；写操作须可追溯授权、高风险需 Oracle 审批；事件监听强制有界；超时或状态未知先查询不盲目重试；区分项目作用域 `.agents/skills/` 与全局安装；返回 `DONE`/`BLOCKED`/`NEEDS_AUTHORIZATION`/`NEEDS_REVIEW` | **已确认 · 未变更** |

---

## 4. 路由与角色描述叶子片段（`R01`–`R10`，均未变更）

以下 10 项配置叶子来自 [`openchamber/native-config/fragments/leaves.json`](../openchamber/native-config/fragments/leaves.json)（SHA-256 `d4c84712e3e819c7757f9c8a14326050be48fd7106a5977abd5214849c1af384`），与当前全局配置逐字符串相等，本轮已确认维持不变；其中 `R01`、`R02` 与 [`openchamber/plugin/roles/routing.json`](../openchamber/plugin/roles/routing.json)（SHA-256 `9de5fb6d0ee5244e6398424326620ef557bfc478beef8a793d36d5f1186da115`）镜像一致。

| 编号 | 原生 JSON 路径 | 路由与行为概要（基于实际配置片段） | 状态 |
|---|---|---|---|
| `R01` | `agents.document-writer.description` | 面向指定读者起草、适配与审校说明、摘要、消息、指南与正式文档；排除内部代理状态、事实/技术决策及独立平台操作 | **已确认 · 未变更** |
| `R02` | `agents.document-writer.orchestratorPrompt` | 规定何时派发 `document-writer`（简单问答/状态更新直答，实质读者合成/正式文档再派发）、须传递 `MODE`/`PROFILE`/受众/目的/来源/授权边界，并区分作者修订与独立非作者评审及与 `lark-operator` 分工 | **已确认 · 未变更** |
| `R03` | `agents.lark-operator.description` | 处理独立飞书读取与平台操作，排除正式文档写作与本地文件维护 | **已确认 · 未变更** |
| `R04` | `agents.lark-operator.orchestratorPrompt` | 规定独立飞书读取/动作交给 `lark-operator`（不在主编排器直接运行平台 Skills），本地 Skill 文件（含 `lark-skill-maker`）工作交给 `fixer`，由 `lark-operator` 提供平台事实与独立授权验证 | **已确认 · 未变更** |
| `R05` | `acpAgents.antigravity.description` | 支持按次选择 Hydrogen、Neon 或 Argon 模型的外部 Antigravity CLI 代理 | **已确认 · 未变更** |
| `R06` | `acpAgents.antigravity.prompt` | 包装层提示词：精确调用一次 `acp_run`（`agent="antigravity"`，`prompt` 原文透传），仅在任务显式指定时传入 `model`（如 `gemini-4-hydrogen`/`gemini-4-neon`/`gemini-4-argon`），不从 `wrapperModel` 推断或附加 effort 后缀 | **已确认 · 未变更** |
| `R07` | `acpAgents.antigravity.orchestratorPrompt` | 仅在用户要求 Antigravity CLI 或独立 Gemini 视角时使用 `@antigravity`（不默认替代专职角色）；说明 `acp_run.model` 按次选择机制、`wrapperModel` 仅包装层及证据路径/限制披露要求 | **已确认 · 未变更** |
| `R08` | `acpAgents.claude.description` | 软件架构、问题重构（reframing）与关键设计评审首席顾问 | **已确认 · 未变更** |
| `R09` | `acpAgents.claude.prompt` | 包装层提示词：精确调用一次 `acp_run`（`agent="claude"`，`prompt` 原文透传），严格只传这两个参数，出站 prompt 保持 ASCII 英文并忠实返回外部顾问答案与工具失败 | **已确认 · 未变更** |
| `R10` | `acpAgents.claude.orchestratorPrompt` | 仅用于架构升级、独立设计二审、卡点重构或关键权衡；规定 ASCII 英文派发（<= 524288 字节、以 `"Task: <short title>"` 开头）、要求 800 词内四段英文结构化输出与 ASCII 项目相对证据路径，且每项决策限一次会诊 | **已确认 · 未变更** |

---

## 5. 工作台安全与运行态开关（`G01`–`G03`）

| 编号 | 配置项 / 开关 | 原默认（8.0.2） | 确认默认（8.1.0） | 状态与说明 |
|---|---|---|---|---|
| `G01` | `draft.settings.allowGlobalWrites` | `false` | `false` | **已确认** · 保持安全关闭；仅当用户在面板显式开启并完成目标授权确认后，才允许向全局原生配置写入 |
| `G02` | `draft.settings.claudeGuardEnabled` | `false` | `false` | **已确认** · 新草稿保持安全关闭；说明：在全局安装环境下该守卫当前实际启用状态为 **`unknown`**，不根据已安装插件或授权状态推断为开启（启用时须通过发布确认 `guardEnable`） |
| `G03` | 运行态刷新与消费开关（`liveConfigRefresh`、`presetRouting`、`sidebar`） | 未配置 | **不推断 / 不设定默认** | **已确认** · 当前全局配置中未显式设置这三项，不根据其他配置推断运行态默认；与 [`openchamber/native-config/workbench-hot.mjs`](../openchamber/native-config/workbench-hot.mjs) 第 12–14 行的未验证保护保持一致 |

---

## 6. 包随附 Skills 与能力依赖声明（`B01`–`B04`）

插件包通过 [`package.json`](../package.json) 第 39 行（`"skills": "skills"`）随附 3 个本地 Skills，并在 [`openchamber/native-config/manifest.json`](../openchamber/native-config/manifest.json) 第 4–10 行声明能力依赖等级。

| 编号 | 随附项 / 声明位置 | 源文件 / 声明范围 | 依赖分类 | 实际功能说明 | 状态 |
|---|---|---|---|---|---|
| `B01` | `maintaining-product-engineering-docs` | [`skills/maintaining-product-engineering-docs/SKILL.md`](../skills/maintaining-product-engineering-docs/SKILL.md) | `document-role` **必需（`required`）** | 产研文档维护与编辑规范（覆盖 PRD、技术方案、架构/接口设计、交付文档、ADR 的三通道边界、读取校验与事实/决策状态区分） | **已确认 · 未变更** |
| `B02` | `domain-modeling` | [`skills/domain-modeling/SKILL.md`](../skills/domain-modeling/SKILL.md) | `document-role` **可选（`optional`）** | 项目领域建模规范（术语校准、`CONTEXT.md` 与架构决策记录 ADR 的编写与演进） | **已确认 · 未变更** |
| `B03` | `humanizer` | [`skills/humanizer/SKILL.md`](../skills/humanizer/SKILL.md) | `document-role` **可选（`optional`）** | 去除 AI 写作腔调的文风改写规范（保留原意与事实，消除模板化修辞与填充词） | **已确认 · 未变更** |
| `B04` | `manifest.json` 能力依赖策略 | [`openchamber/native-config/manifest.json`](../openchamber/native-config/manifest.json) 第 4–10 行 | `document-role` 仅 `B01` 为 `required`、`B02`/`B03` 为 `optional`；`lark-role`、`collaboration`、`antigravity-acp-guidance`、`claude-acp-guidance` 均为 `required: []`、`optional: []` | 保持外部 Lark/业务 Skills 不作为包必需依赖，不将 `S09` 中的外部 Lark 清单改写为包级 `required` | **已确认 · 未变更** |

---

## 7. 逐角色 Skills / MCPs 与 Council 席位配置（`S01`–`S10`、`K01`–`K03`）

> **现行归属更新（原生 JSON v5）**：以下 13 项的具体配置值（`S01`–`S10` 字面 `skills`/`mcps` 与 `K01`–`K03` `council.presets.default` 双席位映射）在后续原生 JSON 重构中**已全部整合进入 [`openchamber/native-config/defaults/oh-my-opencode-slim.json`](../openchamber/native-config/defaults/oh-my-opencode-slim.json)**（其中 `S08 councillor` 仍未显式设置 `skills`/`mcps`）。现行 v5 工作台发布时按整份原生 JSON/JSONC 整体覆盖目标文件，**不再执行早期 v4 “保留外部非托管叶”逻辑**——若用户未保留在草稿中，全局对应字段将被删除。下表保留原始确认记录的数值与“早期 v4 边界”标签供历史溯源。

### 7.1 逐角色 `skills` 与 `mcps` 完整清单（`S01`–`S10`）

| 编号 | 角色 ID | 当前全局 `skills`（逐项完整列出） | 当前全局 `mcps` | 管理归属与状态 |
|---|---|---|---|---|
| `S01` | `orchestrator` | `["*", "!lark-*", "!designing-work-loops", "!managing-lark-project-folder", "!yogo-products"]` | `["gh_grep"]` | **已确认 · 保留外部**（外部非托管，不纳入管理） |
| `S02` | `oracle` | `["find-code-simplifications"]` | `[]` | **已确认 · 保留外部**（外部非托管，不纳入管理） |
| `S03` | `explorer` | `[]` | `[]` | **已确认 · 保留外部**（外部非托管，不纳入管理） |
| `S04` | `designer` | `[]` | `[]` | **已确认 · 保留外部**（外部非托管，不纳入管理） |
| `S05` | `fixer` | `["use-modern-go"]` | `[]` | **已确认 · 保留外部**（外部非托管，不纳入管理） |
| `S06` | `observer` | `[]` | `[]` | **已确认 · 保留外部**（外部非托管，不纳入管理） |
| `S07` | `council` | `[]` | `[]` | **已确认 · 保留外部**（外部非托管，不纳入管理） |
| `S08` | `councillor` | 全局未显式配置（不推断） | 全局未显式配置（不推断） | **已确认 · 保留外部**（外部非托管，不纳入管理） |
| `S09` | `document-writer` | `["maintaining-product-engineering-docs", "domain-modeling", "lark-doc", "lark-markdown", "lark-sheets", "lark-base", "lark-slides", "lark-drive", "lark-wiki", "lark-whiteboard", "lark-shared", "yogo-products"]` | `[]` | **已确认 · 保留外部**（外部非托管，不纳入管理） |
| `S10` | `lark-operator` | `["lark-approval", "lark-apps", "lark-attendance", "lark-base", "lark-calendar", "lark-contact", "lark-doc", "lark-drive", "lark-event", "lark-im", "lark-mail", "lark-markdown", "lark-meeting", "lark-okr", "lark-openapi-explorer", "lark-shared", "lark-sheets", "lark-slides", "lark-task", "lark-whiteboard", "lark-wiki", "lark-workflow-meeting-summary", "lark-workflow-standup-report", "designing-work-loops", "lark-worklog", "managing-lark-project-folder", "yogo-products"]` | `[]` | **已确认 · 保留外部**（外部非托管，不纳入管理） |

### 7.2 Council 预设与席位清单（`K01`–`K03`）

| 编号 | 外部配置路径 | 当前全局值 | 管理归属与状态 |
|---|---|---|---|
| `K01` | `council.default_preset` | `"default"` | **已确认 · 保留外部**（外部非托管，不纳入管理） |
| `K02` | `council` 席位 `gpt-6-astra` | `magpie/auto/gpt-6-astra#xhigh` | **已确认 · 保留外部**（外部非托管，不纳入管理） |
| `K03` | `council` 席位 `gpt-6.1-sol` | `magpie/auto/gpt-6.1-sol#xhigh` | **已确认 · 保留外部**（外部非托管，不纳入管理） |

> 说明：工作台对 `M07 council` 与 `M08 councillor` 的模型配置均不会覆盖上述外部 `council` 席位（[`openchamber/panel/app.js`](../openchamber/panel/app.js) 第 78 行）。

---

## 8. 生效机制、版本边界与未验证限制

### 8.1 四层配置边界（推荐默认 ≠ 已有私有草稿 ≠ 本机原生配置 ≠ 运行态）

1. **包推荐默认（`recommended-models.json` + `initialDraft()`）**：仅作为**全新空工作台**且原生配置导入失败时的兜底初始基线，以及 UI 中“恢复推荐 / 推荐版本升级”的参照数据源。
2. **已有私有草稿（`workbench-state.json`）**：工作台目录一旦存在持久化状态文件（[`openchamber/native-config/workbench-state.mjs`](../openchamber/native-config/workbench-state.mjs) 第 95–103 行），启动时直接恢复该草稿；推荐版本升级到 `8.1.0` **不会静默迁移或覆盖已有私有草稿**（既有的 `observer=false`、`timeoutMs=0`、自定义模型、旧 `requestedVariant` 意向及行为环境变量覆盖均原样保留）。
3. **新草稿初始化时的原生导入优先级与 `disabled_agents` / ACP 语义差异**：首次初始化无私有草稿的工作台时，`Workbench` 构造函数（[`openchamber/native-config/workbench.mjs`](../openchamber/native-config/workbench.mjs) 第 53–56 行）**优先**调用 `importNativeDraft(target.text, claudeGuardEnabled)` 从当前本机原生配置导入，仅在导入失败时才回退到 `initialDraft()`。两者是不同入口：
   - **原生导入入口（`importNativeDraft`）**：保留原生配置实际语义，不把新草稿起始行为默认强加到既有原生文件上。当原生文件省略 `disabled_agents` 字段时，仍沿用原生缺省语义默认禁用 `observer`（[`openchamber/native-config/workbench-projection.mjs`](../openchamber/native-config/workbench-projection.mjs) 第 38 行：`native.disabled_agents ?? ['observer']`）；当原生文件显式配置 `disabled_agents` 列表且未包含 `observer`（例如当前全局配置的 `[]`，或 `["fixer"]`）时，`observer` 导入为 `enabled = true`。对 ACP 角色导入（`workbench-projection.mjs` 第 18–37 行）：若原生配置缺少 `timeoutMs`、`permissionMode`、`behaviorEnv` 或 `cwd`，按原生语义导入为 `timeoutMs = 0`、`permissionMode = "ask"`，并保持 `behaviorEnv` 与 `cwd` 未设置（不注入 `initialDraft()` 的 `3600000` 与 `1/1/0`）；若原生已存在 `acpAgents.<id>` 条目但缺少 `wrapperModel`，导入后仍保持缺省，仅在整条 `acpAgents.<id>` 完全缺失时保留推荐 `wrapperModel` 与便携连接参数回退。普通角色模型导入采用 `direct > selected preset`（`agents.<id>` 优先于 `presets.<preset>.agents.<id>` / `presets.<preset>.<id>`）解析，并禁止 `extends` 与 `inheritModelFrom`；若原生配置仅显式设置了 `model` 而未设置 `variant`，导入会移除默认 `variant`（`workbench-projection.mjs` 第 30–31 行）。
   - **兜底初始草稿入口（`initialDraft()`）**：仅在无私有草稿且无法从原生配置导入时启用，本次 `8.1.0` 默认在此入口将全部 12 个角色设为 `enabled = true`、ACP `timeoutMs = 3600000` 并附带 `claude.behaviorEnv`（`1/1/0`）（`workbench-state.mjs` 第 17–25 行）。
4. **当前运行态（OpenCode 内存/会话实例）**：已确认的新默认值不会改动正在运行的实例；即使后续经预览确认并发布写入磁盘原生文件，工作台仍标记 `runtime: "pending"` 与 `runtimeBinding.applied: "unverified"`（`workbench.mjs` 第 158–159、262 行），需宿主或 OpenCode 重载后才对后续会话生效。

### 8.2 “恢复推荐”与“推荐版本升级”的作用范围（仅模型与思考等级）

- [`openchamber/panel/app.js`](../openchamber/panel/app.js) 中的单角色“恢复推荐”（`resetRole`，第 35–38 行）、全局“全部恢复推荐”（第 153 行）以及跨推荐版本升级操作（`8.0.2 -> 8.1.0`，第 154–165 行）**只更新普通角色的 `model`/`variant` 与 ACP 角色的 `wrapperModel`/`requestedVariant`**。
- 上述操作**不会**重置或覆盖已有私有草稿中的 `observer.enabled`、`acpAgents.*.timeoutMs`（`3600000`）、`claude.behaviorEnv` 三个环境变量开关、`command`、`args`、`cwd`、`permissionMode` 或 `settings.*`。新增的非模型起始默认值仅在新建 `initialDraft()` 时生效，或由用户手动编辑调整。

### 8.3 版本号分离与历史 ACP 路径边界

- **推荐版本与包版本分离**：`8.1.0` 仅指已确认的 `recommendationVersion`（`recommended-models.json`），当前包发布版本仍为 `8.0.3`（`package.json`、`openchamber/panel/model.js`），**尚未发布新版本**。
- **旧版 `acp-settings.mjs` 故意保持不变（非默认漏改）**：[`openchamber/native-config/acp-settings.mjs`](../openchamber/native-config/acp-settings.mjs) 属于已退役旧能力/通用意图路径（[`openchamber/service/main.mjs`](../openchamber/service/main.mjs) 第 19–20、42 行对 `POST /intent-preview` 等旧路由返回 `410 API_RETIRED`），当前 v4 工作台不会调用其 `acp-create` 路径。其中 `defaults.timeoutMs = 0`（`acp-settings.mjs` 第 13 行）表达的是 OMO 原生 schema 缺省语义（`omo-3.0.8.json` 第 1666 行），刻意保留不变，不应混淆为默认配置未改齐。

### 8.4 当前状态、例外确认与未验证限制

- **仓库变更与验证边界**：仓库中已按确认结果更新 [`openchamber/native-config/recommended-models.json`](../openchamber/native-config/recommended-models.json)（`oracle` 为 `magpie/auto/gemini-4-neon` / `high`，`claude` 与 `antigravity` 保留 `requestedVariant = "high"`，`councillor` 保留 `openai/gpt-6-astra` / `xhigh`），连同 [`openchamber/native-config/workbench-state.mjs`](../openchamber/native-config/workbench-state.mjs)、[`openchamber/native-config/workbench-projection.mjs`](../openchamber/native-config/workbench-projection.mjs) 及对应测试已通过定向回归校验（`test/workbench-defaults.test.mjs`、`test/workbench-backend.test.mjs`、`test/workbench-panel.test.mjs`：28 passed, 0 failed, 0 skipped；推荐数据增量后未重跑全量测试，此前基线全量测试为 200 passed, 0 failed, 1 optional visual skip）。所有变更**仍为未提交、未发布、未安装、未写入全局的仓库内状态**。
- **两项非“全局直采对齐”的已确认例外**：（1）`M03 oracle`：全局配置源仍为 `magpie/auto/gpt-6-astra` / `xhigh`，本次已确认为用户显式覆写 `magpie/auto/gemini-4-neon` / `high`；（2）`M08 councillor`：全局配置未显式指定，且不从 `council` 席位反推，已随其余项按建议确认保留旧推荐 `openai/gpt-6-astra` / `xhigh`。
- **`G02 claudeGuardEnabled`**：全局当前启用状态为 `unknown`，无法由安装记录推断；新草稿默认已确认为 `false`。
- **`G03` 热刷新与消费开关**：全局未显式配置 `liveConfigRefresh`、`presetRouting`、`sidebar`，已确认不设定默认；运行态热刷新能力未验证。
- **`M06 observer` 视觉能力**：新草稿兜底默认 `enabled` 已确认由 `false` 改为 `true`，但未实测 `magpie/auto/gpt-6.1-terra` 是否支持视觉输入。
- **`C04 / A04` 便携命令可用性**：`claude-agent-acp` / `agy` 已确认保留便携命令名，依赖执行环境 `PATH` 可解析，或需由本机保留绝对路径。
- **远端模型可达性**：`M03 oracle` 为显式覆写模型、`M08 councillor` 为保留旧推荐模型，其余角色模型 ID 取自当前全局配置显式声明；全部模型均未执行远端模型目录连通性或推理调用验证。

---

## 9. 原生 JSON v5 现行唯一默认权威与边界更新（2026-11-29）

本节补充 `8.0.3` 原生 JSON 重构（API v5）后的现行生效规则，不改写上文第 1–8 节的历史逐项记录：

1. **唯一默认配置数据源**：[`openchamber/native-config/defaults/oh-my-opencode-slim.json`](../openchamber/native-config/defaults/oh-my-opencode-slim.json) 已替代 `recommended-models.json`、`recommended-role-grants.json`、`workbench-state.mjs#initialDraft()` 与 `fragments/leaves.json` 作为工作台唯一活跃默认来源。全新 `native-v1/` 私有草稿始终由此文件初始化，不自动读取全局配置或旧版 `workbench-state.json`，扩展升级亦不覆盖已有 `native-v1/` 草稿。
2. **第 7 节 `S01`–`S10` 与 `K01`–`K03` 的管理边界变更**：该 13 项已确认值现已直接组装进上述默认 JSON 中。由于工作台 API v5 采用**整份固定字节覆盖**而非早期 v4 有限叶合并，发布时不再“绕过外部非托管字段”；全局文件中未保留在草稿文本内的键均会被删除。
3. **外部提示词与原生不可表示字段**：`P01`–`P07`（7 份外部提示词文件）与 `skills/` 仍通过 `manifest.json` 独立管理，原生 JSON 无法内嵌覆盖或冲突的 `prompt`/`appendPrompt`（因 OMO 原生不支持单独通过此方式取代独立 append 资产且校验阻断冲突）。`C03` / `A03` 的 `requestedVariant` 因 OMO `3.0.8` 原生 `acpAgents` schema 不支持而不列入默认 JSON，原推荐文件记录仅作历史元数据保留。
4. **严格输入校验与未验证限制**：预览与发布使用 [`openchamber/native-config/native-input-validation.mjs`](../openchamber/native-config/native-input-validation.mjs) 对未经转换的输入执行固定 `omo-3.0.8.json` schema 与语义校验，有意严于 OMO 宽容加载器的修复/迁移预处理（例如拒绝已移除的 `council` 成员键 `master` 及非法字段类型），不宣称未来版本兼容或运行态可用；当前 `R1`–`R6` 已闭环，独立 Oracle 终审复审 2/2 **PASS** 且离线全套单测 **260/261 通过（1 项可选 `WORKBENCH_PLAYWRIGHT` 浏览器视觉检查跳过，未声称通过）**，但 `C04` / `A04` 便携命令 `PATH` 可用性、真实宿主/模型/ACP 执行、手动重载生效与实机视觉仍均未验证。
