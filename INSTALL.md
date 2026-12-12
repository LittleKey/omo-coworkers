# 安装、私有草稿与受管 Preset 增量发布操作指南（`9.6.7`）

`9.6.7` 将默认 Council 收敛为 `astra`（`magpie/auto/gpt-6.3-astra#xhigh`）与 `opus`（`claude-agent/opus#xhigh`，Claude Agent SDK）；Oracle 默认改为 `magpie/auto/gpt-6.3-astra#xhigh`，document-writer 默认改为 `antigravity/gemini-4-hydrogen#high`。通过 `disabled_agents: ["claude", "antigravity"]` 默认关闭两个 ACP 入口并保留其定义。升级后需在工作台采用所需默认值、预览并发布，再重载并开启新会话；升级本身不改写已有草稿或全局配置。

`9.6.6` 精简 Antigravity 常驻指引，要求每次转派 document-writer 工作（含续作）携带完整有效角色提示词与当前任务上下文；包装层缺少角色提示词时停止调用，并原样透传完整任务。升级后在工作台预览并发布 Antigravity 提示词变化，再重载并开启新会话；升级本身不改写已有全局配置。

`9.6.5` 明确全英文沟通仅约束 caller 与 wrapperModel 向 Claude 发送的消息，不限制 Claude 的回复语言、格式、长度或内容。wrapper 原样返回 Claude 回复；默认任务指引移除通用输出要求，保留省用量的执行偏好。升级后在工作台预览并发布 Claude 提示词变化，再重载并开启新会话。

`9.6.4` 允许 Claude 按任务分析、实现、调试及验证，优先高价值判断与关键改动，避免亲自批量机械执行以节省用量；有合适工具则委派，否则将具体执行步骤交回调用者。默认继承会话目录，支持任务区块外显式 `<claude_cwd>` ASCII 绝对路径（委派入口检查完整 prompt 的 ASCII；原生独立 cwd 字段仍接受 Unicode）；cwd 仅为工作目录，非授权或沙箱，默认 `ask` 与 ASCII/512 KiB 任务护栏不变。升级本身不改写已有全局配置。

`9.6.3` 将默认 Claude ACP 启动命令改为 `env -u BILLION_CONTEXT_PROXY -u BILI_PROVIDER_REWRITES claude-agent-acp`，避免继承 OpenCode 的 bili 宿主路由变量而跳过 Claude 自身的代理启动。保留本机 Claude 的 bili hooks、MCP 与受管 API 地址；需要 `PATH` 中存在支持 `-u` 的 `env` 及 `claude-agent-acp`。扩展升级后，在工作台预览并发布默认 `command` / `args` 的变化，再开启新的 ACP 会话；升级本身不改写已有全局配置。

`9.6.2` 更新 7 份官方清单根路径提示词（`oh-my-opencode-slim/*.md`）的发布同步策略：一致文件保持不变、缺失文件创建，内容不同时预览逐项发出 `OFFICIAL_PROMPT_OVERWRITE` 提醒并在界面标为 `将覆盖更新`（无需额外确认），仅在显式发布时覆盖更新，无关自定义文件不受影响；非官方定义内容冲突（冲突的内联 `prompt`/`appendPrompt`、同名反向 `_append`/非 `_append` 文件或选中预设子目录提示词资源）仍以 `409 PERSONAL_CONTENT_BLOCKED` 阻断，并返回规范 `resource` 及可选 `field`。

历史版本 `9.6.1`：更新默认角色提示词与随包内容技能；扩展通过 `contributes.skills` 提供技能目录，不覆盖 `~/.agents/skills` 中的副本。现有私有草稿与全局配置仍按下文的预览及发布流程更新。

`9.6.0` 发布补充：本轮根级覆盖实现经 34 文件受限全套验证（417 项中 416 通过、0 失败、1 项可选 Playwright 跳过）、真实面板/队列至认证 HTTP 隔离发布 35 项断言和独立 Oracle 最终复审 PASS；此后仅调整默认模型、发布文档与版本元数据。`lark-operator` 默认值为 `model: "magpie/auto/gpt-6.1-terra"`、`variant: "medium"`，已另经配置校验和分层编译；既有显式配置仍优先。仓库与插件清单均为 `9.6.0`。下文明确标为 `9.5.0` 的版本与测试说明保留作历史记录；操作契约以根级覆盖修正及预览格式 `10` 为准。未进行用户真实全局写入、安装或实机模型/ACP 执行。

根级覆盖修正补充：普通角色草稿按 `默认 < 当前选中 preset < 草稿修改` 维护，根级 `agents` 独立叠加用于有效展示及只读判断。`layers.mergeContractVersion: 2` 的保存令牌与旧契约不同，预览格式为 `10`，格式 `9` 及更早快照须重新生成。下列 v9.5.0 测试数量均指已发布版本的历史基线，不替代本轮修正的验证。

本文面向通过 OpenChamber 扩展配置与维护个人 `oh-my-opencode-slim` 原生配置的软件开发者，说明 **`9.5.0`**（引入完整配置分层机制，工作台 API v5 增量 `layers` 契约）的**三层配置继承（`defaults < supported effective global < explicit draft overrides`）、受管 `preset` 增量发布、逐字段角色编辑与可选插件开关**边界及界面操作。当前 `9.5.0` 已完成受限离线全套（31 文件 356 项中 355 通过、0 失败、1 跳过可选 Playwright）、Chromium 响应式双主题检查（17 项通过，使用 mock 后端 API）、队列到认证 HTTP 至隔离全局夹具链路测试（17 项断言通过）及独立 Oracle 复审 `PASS`；**未安装/未部署、未执行真实用户全局写入，也未验证真实宿主运行态、重载生效或实机 CLI/模型/ACP 执行**，不得视为已安装或已通过生产核验。既有的 `9.3.0` 可选插件迁移与 `9.2.1` 发布恢复修复测试及审查均属**历史基线记录**。**私有草稿自动保存、显式增量写盘、宿主手动重载与运行态核验互相独立**，写盘成功不证明运行中的 OpenCode 已加载新配置。

---

## 1. 安装、授权与权限边界

1. **版本声明与包构成**：仓库 `package.json` 与 `openchamber/plugin/package.json` 均声明 `version: "9.6.2"`、Node `>=20` 与 OpenChamber `>=2.8.0`；扩展贡献列表包含 `panel`、`service`（`runtime: "host"`）、`skills` 与 `opencodePlugin`。服务清单**不包含 `provides: ["opencode"]`**。
2. **宿主服务与非沙箱边界**：安装或更新后仅需批准常规扩展宿主服务权限。`runtime: "host"` 以当前用户完整 Node 权限运行，仅监听 `127.0.0.1` 并要求 Bearer 鉴权（**不是操作系统沙箱**）。模型目录通过宿主服务调用本地 `opencode` CLI（`shell: false`）；模型目录模块不自行读取凭据文件、不转储或记录环境变量或凭据，CLI 继承服务进程环境，官方解析器可能自动发现已有服务或启动本地 OpenCode 服务。面板不持有服务令牌。
3. **OpenCode 单一可选插件加载器与旧版 `writer` 移除**：`openchamber/plugin/index.mjs`（`createOptionalPluginLoader`）读取 `.omo-coworkers/behavior.json`（兼容只读既有 `version: 1` 记录且不自动改写，新开关视为 `false`；新写入为 `version: 2`，必须显式包含 `claudeGuardEnabled`、`vibeguardEnabled`、`staleReasoningEnabled` 与可选 `writerTransformEnabled: false`），并在启动时按这三项独立布尔开关初始化对应插件：`claude-advisor`（保留 `guard.mjs` 断言与注册释放）、`vibeguard`（将随包迁移的 `plugins/vibeguard/rules.json` 与显式规范默认值 `prefix: "__VG_"`、`ttlMs: 3600000`、`maxMappings: 100000` 直接传入 `v2-plugin.mjs`；`rules.json` 中的 `enabled: true` **不是**启用依据，不查找全局、项目或环境变量配置，并保留已记录的 WS 与流式恢复边界）及 `stale-reasoning`（状态限定单次 `setup` 生命周期并在清理时清空，移除 `/tmp` 调试日志，仅在仍为 `globalThis.fetch` 当前拥有者时还原原始 `fetch`）。未启用的插件不注册任何钩子、不改写 `fetch`、不创建会话状态或调试文件；加载器统一持有逆序卸载清理与部分失败回滚。仅 `claudeGuardEnabled` 在缺失 `behavior.json` 时保留兼容环境变量 `OMO_COWORKERS_ENABLE_CLAUDE_GUARD=1`，`vibeguardEnabled` 与 `staleReasoningEnabled` **无**环境变量启用入口，也不会自动接管或启用本机既有的独立安装副本（若 `~/.config/opencode/` 下仍有旧独立插件或 `vibeguard.config.json`，须先经单独备份与清理/切换，切勿在未清理重复发现目录时盲目开启扩展开关）。所有开关均为启动配置（`runtimeConfirmed: false`、`reloadRequired: true`、`hotApply: false`），不支持热切换。**旧版 `writer-role` 运行时提示词改写与 `OMO_COWORKERS_ENABLE_WRITER_ROLE` 均已移除且不再执行**；`behavior.json` 中的 `writerTransformEnabled` 仅接受 `false`（任何非 `false` 值、不安全路径或损坏文件均按失败关闭为 `source: "blocked"` 且三项开关全为 `false`）。
4. **目录上下文与固定写路径隔离**：
   - 面板向 `POST /workbench/context` 与 `GET /models?directory=...` 传递的目录仅用于 CLI 模型目录查询的 `cwd` 与 `location[directory]` 参数，**不构成写入授权，也不证明当前运行实例使用该目录**。
   - 写入目标固定由服务端在默认配置根（`$XDG_CONFIG_HOME/opencode` 或 `~/.config/opencode`）下定位：优先使用 `oh-my-opencode-slim.jsonc`（OMO 实际生效优先级），若不存在 `.jsonc` 且存在 `oh-my-opencode-slim.json` 则写入 `.json`，两者都不存在时目标为 `oh-my-opencode-slim.jsonc`。浏览器不能指定任意文件路径。**默认配置根是固定主机目标，不证明运行中的 OpenCode 实例已采用该目录。**
5. **OMO 插件与外置资产分工**：扩展**不打包、不安装** `oh-my-opencode-slim` 或业务技能；OMO 插件本体、provider 凭据与运行依赖由用户在个人 `opencode.json` 中预置。原生配置中便携命令名 `claude-agent-acp` 与 `agy` 的本机 `PATH` 可用性以及默认 `ANTHROPIC_MODEL` / `CLAUDE_CODE_EFFORT_LEVEL` 的端点兼容性均尚未验证。

---

## 2. 双页界面、唯一默认配置与私有草稿

### 2.1 `角色与配置`、`配置差异` 与 `设置与发布` 结构

- **顶部配置差异概览（`#layer-overview`）与分层来源**：
  - 普通角色的可编辑下层来自受支持的选中 preset，按 `defaults < selected preset < explicit draft overrides` 维护；根级 `agents` 独立投影到有效展示与只读来源，不自动吸收到 preset 草稿。`acpAgents`、`council`、`disabled_agents` 则按 `defaults < supported global < explicit draft overrides` 维护。不导入无关全局根键或额外 `acpAgents.env` 密钥/凭据，内置默认补齐缺省受支持字段。若全局目标存在无法解析、校验失败或不支持的非空 `marketplace` 激活，全局投影标为不可用（`layers.global.available === false`），面板隐藏差异标记并保留原始编辑与阻断提示。
  - 当草稿处于已分层模式且全局投影可用时，顶部展示 `N 项待发布`（细分 `X 修改 · Y 补齐`），提供 `全部字段` / `只看待发布` 筛选与 `发布摘要` 跳转按钮；**当前值与真实全局配置一致的字段不显示任何标记或预留占位**（即使全局值不同于内置默认）。
  - 草稿显式修改与默认待补齐字段以浅色标记区分，并展开 `对比` / `默认待补齐`（显示 `全局`、`当前` 与 `默认`，缺失记为 `未配置`）；草稿修改项提供一键 `恢复全局` 或 `撤销草稿修改`，直接回退到下层继承值。数组、`permission` 映射（含嵌套权限及键序，包括 Council 成员权限）及每个命名 `council.presets[name]` 花名册均按原子单元比较；Council 成员控件中的视觉投影不重复计入待发布数量（整份花名册只计 1 项）。
  - **旧草稿显式采用（`legacy-unresolved`）**：存在既有 `revision > 0` 但不含 `provenance` 元数据的旧版私有草稿时，服务不猜测历史意图，将草稿标记为 `legacy-unresolved` 并禁止分层预览发布（`LEGACY_LAYERS_UNRESOLVED`）；面板在顶部展示选择区，提供 `采用已保存草稿`（将现存受支持字段作为相对下层的显式覆盖）或 `继承全局配置`（以当前受支持全局配置与默认补齐项替换草稿，并继承全局行为开关），确认替换前将原草稿私有备份至 `native-v1/legacy-draft-backup.jsonc`。
- **`角色` 页（逐字段编辑）**：
  - `agents` 展示 preset 草稿加根级覆盖后的有效声明，灰色字段不可通过结构化控件修改；可展开查看 preset 草稿与来源。仅存在于根级的自定义角色也展示，编辑其未覆盖字段时仅创建最小 preset 对象。`acpAgents` 与 `council` 展示各自原生结构。普通角色按模型与行为、Skills / MCP、说明与提示词分组，其他字段保留高级入口。控件支持严格有限数字、布尔、`null` 提示和嵌套结构；提示词及其他长文本可用多行输入，`model` / `wrapperModel` / `variant` 始终保持单行文本框。
  - 修改既有值直接原地替换 JSONC 对应值区间，保留兄弟字段、注释与格式；增删字段仅重新格式化其所属对象。
  - `model` / `wrapperModel` 与 `variant` 支持自由手填、方向键 / Enter / Esc 建议选择，以及从“浏览目录”应用到发起字段。variant 建议只来自当前完整模型 ID，目录不可用时仍可手填；更换模型不自动删除已有 variant。缺省 variant 仅展示，输入空字符串与明确移除字段不同。刷新目录不替换输入节点或手填值。
  - Skills、MCP 与参数等字符串列表按每次出现独立编辑，保留顺序、重复、大小写、首尾空白与排除串。筛选时锁定排序，移除仍对应原始出现项；追加重复值需再次确认。批量粘贴先显示空行、重复与空白统计，再追加固定文本。撤销仅恢复上一次移除，本组后续编辑、追加、重排、原文替换或重新打开角色会使其失效；缺省字段不会仅因打开页面而变为 `[]`。
  - `acpAgents` 的 `wrapperModel` 仅控制 OpenCode 包装层，外部代理内部模型由外部运行环境或 `acp_run.model` 决定。OMO `3.0.8` 原生 ACP schema 不支持代理对象直接字段 `variant` / `requestedVariant` / `wrapperVariant`；结构化界面阻止新增，既有值只读并提供原文入口。此限制不适用于 `env.variant` 等环境变量键。高级原文仍可输入任意文本，预览与发布时由服务端严格校验。
  - 单个字段出现非法数值或结构漂移时，未完成输入仅保留于本页内存（切页、刷新目录或保存冲突时不覆盖底层 JSON 也不丢失其他字段），但在修正或点击 `取消未完成输入` 前禁用 `预览发布`。
- **顶部工具区**：工作目录仅用于目录建议，可手动应用与刷新；手机可折叠。`原始 JSONC` 打开完整原文编辑对话框，保留注释、未知字段、`council` 和授权列表；语法通过后点击 `应用到工作台` 才进入私有保存队列，关闭而不应用不会保存这次对话框文本。维护源禁止顶层 `preset` / `presets`。导出入口打开纯文本弹窗供手动复制、自行保存，**无自动下载或服务端文件导出接口**。
- **`导入原生` 与 `重置默认`**：可粘贴最多 `50,000` UTF-8 字节的 JSON/JSONC 原文，或显式请求 `POST /workbench/import-native` 读取受支持配置与默认补齐项。读取目标时，普通角色取选中 preset 的继承链，根 `agents` 不进入草稿；粘贴文本只经前端语法检查后作为显式 preset 源应用，不自动转换顶层 `preset` / `presets`，完整校验在预览发布时执行。读取目标遇到有效 `marketplace` 激活非空时报 `409 UNSUPPORTED_PRESET_IMPORT`，私有草稿、修订号、`mutations` 和全局文件保持不变；子链清空激活或未选中的预设不触发阻断。重置（`POST /workbench/reset-defaults`）使用唯一[内置默认文件](openchamber/native-config/defaults/oh-my-opencode-slim.json)，经确认后仅替换私有草稿，不随扩展升级自动执行；二者在分层草稿下均校验 `layerRevision` 令牌，且保留当前工作台四项设置开关状态。原文、导入与整表重置是显式 preset 源操作，可改变被遮蔽的草稿值，但不会修改根级配置或改变其优先生效值。
- **`设置与发布` 页**：在顶部展示 `当前待发布内容` 摘要（分组列出草稿修改与默认待补齐），下方展示服务端返回的目标路径及 `targetId`，提供**始终私有、默认关闭且不参与分层继承**的 `允许写入目标配置`（`allowGlobalWrites`）与三项独立可选插件开关——Claude 外部代理护栏（`claudeGuardEnabled`）、Vibeguard 敏感信息保护（`vibeguardEnabled`）与过期推理兼容处理（`staleReasoningEnabled`）。三项行为开关从服务端实际有效全局行为设置（`readBehaviorSettings`，含 `behavior.json`、兼容环境变量 `OMO_COWORKERS_ENABLE_CLAUDE_GUARD=1` 及内置 `false`）继承生效值，仅将显式差异记为 `behaviorOverrides`；先保存到私有草稿，发布时在任意开关变更的情况下经 `behavior.lock` 单独写入 `.omo-coworkers/behavior.json`（`version: 2`，固定 `writerTransformEnabled: false`）。**原生 OMO JSON 不包含这些行为开关**，修改后须手动重载 OpenCode 且当前运行态未确认（不支持热切换）。下方按当前服务端快照展开语义差异、提示词资源、只读自动检查、提醒和高级原始 `changes`，提供固定原文查看及发布入口。
- **`诊断溯源`**：显示目录来源、状态与有限诊断代码；诊断记录开关默认关闭，仅在本页内存保留最多 100 条结构化请求/状态元数据，30 分钟自动关闭，刷新即清除。不记录配置正文、差异值、凭据或原始错误。

### 2.2 私有草稿生命周期、分层来源与升级隔离

- **命名空间与首次初始化（分层继承）**：私有状态存放于 `$OPENCHAMBER_SERVICE_DATA_DIR/native-v1/`（目录权限 `0700`、文件 `0600`），包括平铺 preset 源原文 `native-draft.json`、元数据 `metadata.json`（修订号、哈希、分层来源 `provenance` 含 `version` / `nativeOverrides` / `behaviorOverrides` / `invalid`——不含 `mode`，当前分层模式由服务端快照 `snapshot.layers.mode` 返回、`settings` 含始终私有的 `allowGlobalWrites` 与三项可选插件开关 `claudeGuardEnabled`/`vibeguardEnabled`/`staleReasoningEnabled`、`mutations` 台账及 `published` 回执）、崩溃恢复对 `pending-save.json`，以及采用或替换旧版未分层草稿前保留的私有备份 `legacy-draft-backup.jsonc`。**全新 `revision: 0` 草稿在快照 `layers.mode` 下默认处于 `layered` 模式，无草稿覆盖（`nativeOverrides: []`、`behaviorOverrides: {}`）**：普通角色继承选中 preset，其余受支持配置继承实际全局值，并用内置默认补齐缺省字段；根 `agents` 独立叠加展示。三项行为开关继承实际有效全局行为设置（`readBehaviorSettings`），**`allowGlobalWrites` 始终保持私有关闭（`false`）**。
- **扩展升级与旧版草稿/文件隔离**：扩展升级**不触碰**已有 `native-v1` 草稿；若存在 `revision > 0` 但不含分层 `provenance` 元数据的旧版草稿，服务原样保留原文并标为 `legacy-unresolved`，禁止分层预览与发布（`LEGACY_LAYERS_UNRESOLVED`）直至用户通过 `POST /workbench/adopt-layers` 显式选择 `saved`（`采用已保存草稿`）或 `global`（`继承全局配置`），并在替换前备份原文至 `legacy-draft-backup.jsonc`。若服务数据目录存在更早期的 `workbench-state.json`，界面仅展示提示，**旧版文件保持原位不动，不自动转换或导入**。
- **私有保存、令牌校验与不可用全局降级**：已应用原文、合法字段修改与四项设置开关（写入开关与三项可选插件开关）经 300ms 防抖自动保存（`PATCH /workbench/draft`；原文上限 `50,000` UTF-8 字节、整次请求上限 `63,000` 字节）。分层草稿保存强制校验 `layerRevision` 令牌：下层全局配置、行为设置或默认配置发生变化时返回 `LAYER_REVISION_STALE` 并在修改落盘前拒绝请求，保留本页内存编辑供刷新或显式覆盖；已冻结的幂等重放仍被接受。当真实全局目标不可用（`GLOBAL_UNAVAILABLE`）时，禁止常规原文/行为编辑与开启写入，但仍允许携当前不可用 `layerRevision` 令牌、在原文与有效行为开关均保持不变的前提下将 `allowGlobalWrites` 置为或保持 `false`（原样保留已存字节与最后有效 `provenance`）。原文对话框不逐键写入队列，须先通过语法检查并手动应用；非法字段输入保留本页，修正或取消前阻止发布。服务端仍允许未完成语法文本私有保存并保留最后有效 `provenance`。并发冲突（`STALE_REVISION`）或保存失败时保留内存编辑，提供重试、原文导出或显式放弃并读取最新。
- **显式替换边界**：点击 `导入原生` 中的 `从目标配置导入为草稿`（`POST /workbench/import-native`）或 `重置默认`（`POST /workbench/reset-defaults`）在分层模式下均校验 `layerRevision` 令牌，仅替换私有草稿正文（`import-native` 选用受支持当前全局配置与默认补齐项，`reset-defaults` 显式选用内置默认配置），保留四项设置开关状态及确认后在前端新输入的修改；若存在尚未完成的保存会先等待其落盘。

### 2.3 模型目录（宿主 CLI，独立于插件挂钩）

- 目录查询（`GET /models?directory=...`）按显式绝对路径（`<=4096` 字符、无控制字符）隔离执行（未传目录返回 `unbound` 且列表为空；显式传入非法目录或非法查询参数返回 HTTP `400` `INVALID_REQUEST`）。服务端以 `execFile('opencode', ..., { shell: false, cwd: directory })` 并行执行 `opencode models` 与 `opencode api GET /api/model?location[directory]=...`（`URLSearchParams` 编码），共享 **18 秒**预算与单条 **1 MiB** 输出上限，超时向直接子进程发送 `SIGKILL`（不保证中止所有后代或外部服务进程）。
- 完整成功结果按目录在内存中缓存 **60 秒**（最多 `16` 目录 LRU），同目录自动合并；在途未缓存目录并发上限 `16`（超限返回 `CATALOG_BUSY`）。校验响应 `location.directory` 与请求目录经 Linux `path.normalize` 词法一致后才合并 `variant.id`（缺失或不匹配则记录 `variants:location-mismatch`，保留 `models` 清空 `variants` 且不写 60 秒缓存）。界面状态 `CLI 目录 · 运行时未验证` 对应 `source: "host-cli"`、`provenance: "unverified"` 与 `locationMatch: false`，**不证明**与当前 OpenChamber 运行时或 `PATH` 一致；目录获取不依赖插件挂钩或持久化磁盘快照。

---

## 3. 严格校验、受管 Preset 增量编译与发布流程

1. **维护源约束与严格 OMO `3.0.8` 校验**：
   - 执行 `预览发布`（`POST /workbench/preview`）与写盘前，服务端先经 `validateSourceText` 拒绝草稿中顶层 `preset` 或 `presets`（`409 SOURCE_PRESET_UNSUPPORTED`，须通过显式 `导入原生` 或手工整理为独立配置），再通过 [openchamber/native-config/native-input-validation.mjs](openchamber/native-config/native-input-validation.mjs) 对源文本与编译合并后的候选配置分别执行固定 `omo-3.0.8.json` schema 与语义校验（目标不合法报 `409 INVALID_NATIVE_TARGET`）。由于 OMO `3.0.8` 原生 preset schema 采用 `z4.xor` 互斥联合（`{ agents: {} }` 会因同时匹配平铺与结构化分支而被真实 `loadPluginConfig` 与严格校验器共同拒绝），架构保持严格 schema 与校验器不变：私有草稿自动保存允许 `{}` 或未完成文本，显式导入仍须通过原生校验；二者均**不会**补填占位角色，仅在预览与发布阶段 `source.agents` 缺失或为空时在无 WAL 写入前快速失败（`409 EMPTY_AGENT_PRESET`）。该校验**有意比 OMO 运行时宽容加载器预处理更严格**（例如拒绝旧键 `master`、未知 schema 关键字、`orchestrator.orchestratorPrompt` 等），不宣称未来版本兼容或运行态可用。
2. **受管 Preset 分层编译（`layered: true`）与增量合并边界**：
   - [openchamber/native-config/native-preset.mjs](openchamber/native-config/native-preset.mjs) 使用 `vendor/jsonc-parser` `modify`/`applyEdits` 读取现有全局 `.jsonc`/`.json` 并按分层编译（`compilePreset(..., { layered: true })`）执行受管区间增量更新，**保留其他 `presets`、根 `agents`、未知兄弟键、注释及源中未声明的根字段**：
     - 整体替换 `presets["omo-coworkers"]` 的角色映射并将根 `preset` 设为 `"omo-coworkers"`（防止继承残留旧 `extends` 或旧角色）；在 `layered: true` 下仅从原激活预设保留未投影的 agent 扩展选项，并保留存活 Council 成员扩展字段。根级 `agents` 不吸收到受管 preset，原文保持不变；既有显式草稿覆盖即使被根级遮蔽也保留。
     - `acpAgents`、`council` 与 `disabled_agents` 在 OMO `3.0.8` 中无法放入 agent `preset`，故按作用域增量更新到全局根：**源中显式声明的字段（含默认补齐项）按预览覆盖对应目标字段**（例如 `command`、`args`、`wrapperModel`、`permissionMode`、`timeoutMs` 与显式 `env` 键会按当前有效草稿覆盖全局已有对应键；在分层继承下，全局既有的本机绝对路径 `command` 会被草稿继承保留，仅当用户显式重置为默认或手工编辑改写该字段时才被默认便携命令名或新值覆盖），数组与标量直接替换；仅源中未声明的字段（如省略的 `cwd`、`acpAgents.claude.env` 中未提及凭据或环境变量、未知兄弟键）通过对象逐叶递归合并保留原位；**`council.presets[name]` 作为完整席位表整体替换该命名映射（以移除旧席位如 `gpt-6.1-sol`），同时保留其他 `council.presets` 与根 `council` 兄弟键**。
    - **根 `agents` 覆盖与有效配置校验**：分层发布保留用户根级配置的高优先级，普通角色仅写入受管 preset 与选择器。草稿以默认及当前选中 preset 为底层；角色页面独立叠加根级覆盖，根标量/数组接管的字段置灰。模型/继承策略联动锁定，variant 单独判断；根级参与权限或任一 Skills 指令时，相应组合编辑器保守只读，并说明仍按原生语义合并，不能将整组所有 preset 子字段都称为无效。别名先归一化，保留原始来源路径。发布将正常根级覆盖作为 `ROOT_AGENT_OVERRIDES` 提醒，核对完整的 preset 加根级预期与候选有效结果（权限保持键序），不再要求未叠加根级的草稿等于最终结果；旧非分层编译接口仍保留兼容性拒绝检查。没有运行上下文时，Skills 默认/本地授权和会话模型只展示合并声明。
3. **无副作用预览（`format: 10`）与隐私持久化边界**：
   - 界面按作用域、角色、字段展开真实 `changes`，保留结构删除、席位移除、`null` 与未声明区别，数组使用编号前后列表（含 agent 与 Council 成员顶层/嵌套 `permission` 仅键序变化）；每项可追溯原始 `changes[index]`，并保留完整原始差异。摘要不改变候选、digest 或写入权限。有效固定快照可在后续私有编辑存在时发布，界面明确提示修订差异；后续草稿不会被固定快照覆盖。新预览展示自己的检查结果及提醒。
   - `POST /workbench/preview`（24 小时有效，请求体仍保持 `revision` 与 `mode`）在 `legacy-unresolved`、不可用全局投影或下层漂移时直接拒绝（`LEGACY_LAYERS_UNRESOLVED` / `GLOBAL_UNAVAILABLE` / `LAYER_REVISION_STALE`），固定快照前由服务端内部复核当前 `layerRevision` 令牌。预览**不修改**私有草稿或全局文件，仅在 HTTP 响应中返回实际变更 `changes`（`added` / `changed` / `deleted` 与 `["@metadata", "claudeGuardEnabled" | "vibeguardEnabled" | "staleReasoningEnabled"]`，其中因分层保留机制引入的未投影值以 `{ redacted: true, hash }` 脱敏展示，而 `diffDigest` 仍绑定完整内存差异与写盘重编译）、固定写入目标 `writeTarget.path`、`candidateHash`、7 项独立提示词资产哈希与 `READ_ONLY` 阻断标志。
   - **磁盘 `preview.json`（`format: 10`）只保存受管源文本、哈希/目标身份元数据、行为开关修订号及有限检查和提醒，不复制含无关全局凭据的编译候选、写前全局镜像或 diff**；旧版预览（含 `format: 9` 及更早版本）在提交前拒绝为 `STALE_PREVIEW`，需重新预览。扩展不提供自动写前备份或自动回滚。
4. **自动检查、提醒与非原子三步写盘**：
   - 服务端检查源配置、候选编译、绑定目标、提示词资源、行为设置可读性、待恢复记录及写入开关；页面只读显示结果。`requiredConfirmations` 保持空数组，发布请求不回传人工声明；旧服务的确认清单不会被自动代填。
   - 运行实例绑定、其他修改是否暂停及重载要求作为提醒，不能显示为已验证。7 份官方清单根路径提示词存在内容差异时，预览逐项发出 `OFFICIAL_PROMPT_OVERWRITE` 提醒并在界面标为 `将覆盖更新`（无需额外确认），仅在显式发布时覆盖更新；`claudeGuardEnabled`、`vibeguardEnabled` 与 `staleReasoningEnabled` 的启用或关闭变更也在预览中逐项提醒，随用户明确发布应用并提示重载与运行态未确认。
   - 发布提交（`POST /workbench/operations`）在私有锁与原生锁内复核最新 `allowGlobalWrites`、`targetId`/文件快照 CAS、行为修订号，并**在内存中基于当前 CAS 目标重新确定性编译**，重新核验检查结果、提醒、`candidateHash`、资产与 `diffDigest` 后才写入 WAL（`operation-<id>.json`，`format: 6`，绑定三项 `effects` 并校核 `guard` 一致性）。写盘顺序为：① 按 `manifest.json` 校验并同步 7 份官方清单根路径提示词文件（`oh-my-opencode-slim/*.md`：以 `openchamber/plugin/roles/document-writer.md` 为单一源，另含 5 份 `_append.md` 与 `lark-operator.md`；一致文件保持不变，缺失文件创建，仅这 7 个官方根路径内容不同时覆盖更新，无关自定义文件不受影响；**非官方定义内容冲突——包括冲突的内联 `prompt`/`appendPrompt`、同名反向 `_append`/非 `_append` 文件或选中预设子目录提示词资源——仍报 `409 PERSONAL_CONTENT_BLOCKED` 并返回规范 `resource` 及可选 `field`**）；② 通过 `NativeFilesystem.atomic` 将增量编译后的 JSONC 字节原子写入全局 `.jsonc`/`.json`（物理原子写盘，语义上保留未声明配置）；③ 若三项可选插件开关任一项变更，最后经 `behavior.lock` 单独写入 `behavior.json`（`version: 2`）。**三步非原子整体**，中途异常记为 `unknown`（`RECOVERY_REQUIRED`）。
   - 写入成功后 `runtime` 恒为 `"pending"`（顶栏提示 `待重载`，`hotApply: false`、`restore: false`），须由用户手动重载 OpenCode 并在新会话中核验。

---

## 4. 状态未知恢复、安全拒绝、容量与停止托管

1. **发布结果未知与仅查询边界**：发送 `POST /workbench/operations` 前，面板必须通过现有 `host.storage` 实例存储保存独立恢复记录，仅含格式号、`operationId` 与修订号；保存失败不发送请求，首次恢复读取未完成或失败时也不开放发布。浏览器 `localStorage` 在扩展沙箱中不可依赖，只尽力读取旧版裸编号或 `{operationId}` 记录。不同操作使用不同键，不覆盖其他页面的记录；确认写入成功或服务端明确返回 `error.disposition.operationStarted === false` 后，仅清除本条仍指向原编号的记录。超时、断连、404 或无明确未开始凭据时，均保留编号并禁止新发布，只允许 `GET /workbench/operations/:id` 查询；已入账的旧 `format: 5` 操作也保持查询语义，按其原原生/资产/路径/根与 Claude 契约恢复判定（不写入行为文件、不重置新增开关，也不证明新开关状态），而 `format: 6` 要求全部三项 `effects` 一致。404 本身不能证明未写入，目前不会自动解除该阻断。**不自动重试、不重放旧操作，也不覆盖第三方改动。**
2. **安全拒绝边界（非写入器 / 非迁移器）**：已退役的旧版编辑与回滚接口（含 `POST /workbench/operations/:id/restore` 等路由）一律返回 HTTP `410 API_RETIRED`；若默认配置根下存在未解决旧版 `.omo-coworkers/{journal,manager-journal}.json`，服务拒绝接管并返回 `LEGACY_RECOVERY_REQUIRED`。**上述响应仅作为安全拒绝保护既有环境，不执行任何写入、恢复或自动迁移。**
3. **显式容量与大小上限**：原生草稿原文 `50,000` UTF-8 字节、HTTP 请求体 `63,000` 字节、幂等变更台账 `4096` 条、操作日志 `128` 条（超限报 `CAPACITY`）、`NativeFilesystem` 单文件读写上限 `4 MiB`。
4. **停止托管与卸载**：卸载扩展时 OpenChamber 会删除 `$OPENCHAMBER_SERVICE_DATA_DIR`（含 `native-v1/` 私有草稿、`legacy-draft-backup.jsonc` 与 WAL），**不会回滚或删除已写入的全局 OMO 文件、7 份提示词文件、`.omo-coworkers/behavior.json` 或本机遗留的旧独立插件发现目录**。停止托管前请先关闭 `允许写入目标配置`，通过 `导出本页原文`（或 `原始 JSONC` 导出入口）打开原文弹窗、手动复制并在卸载前自行保存为本地文件；写入原生文件的内容不含指向扩展私有数据目录的路径。

---

## 5. 当前验证状态与未证明边界

以下明确区分当前 **`9.5.0`（完整配置分层）** 已验证范围与既有 **`9.3.0` / `9.2.1`** 历史基线记录；当前 `9.5.0` **未安装/未部署、未执行真实用户全局写入，也未验证真实 OpenCode 宿主运行加载、重载生效或实机 CLI/模型/ACP 执行**。

- **当前 `9.5.0` 已验证与未证明边界**（验证于发布提交前、以 `HEAD e8b0353` 为基线的配置分层源码，25 份源码哈希见 `.opencode/work/config-layer-implementation/rereview-1-source-hashes.json`；发布后仅文档/版本元数据变化）：
  - **独立审查、受限离线全套与集成断言**：独立 Oracle 复审（Rereview 1）给出 **`PASS`**（独立核对全部 25 份哈希、原始日志与 R1/R2/R3 边界修复）；最终受限离线全套（`.opencode/work/config-layer-implementation/final/suite-20261202T183049/summary.json`，每文件受 384 MiB cgroup、128 MiB Node heap、30 秒约束，执行已安装 OMO `3.0.8` 契约对等用例）共 **31 个文件全部退出码 `0`**，**356 项中 355 项通过、0 失败、1 项跳过**（唯一跳过项为需 `WORKBENCH_PLAYWRIGHT` 的可选计算色测试）；真实队列至认证 HTTP 至隔离全局夹具发布链路（`.opencode/work/config-layer-implementation/queue-http-integration.mjs`）**17 项断言通过**（退出码 `0`）；真实 Chromium 响应式与双主题界面检查（360/768/1440px）**17 项通过**（使用 mock 后端 API，**不等同于完整浏览器到真实服务的端到端运行验证**）。
  - **未覆盖与待执行项**：**实际扩展安装/部署、旧独立插件目录清理/切换、`handoff-omo --apply`、真实用户全局写入、真实 OpenCode 宿主运行加载、WS/流式边界限制、真实 `opencode` CLI 探测、真实 OpenChamber 宿主加载授权、模型或 ACP 实际执行及手动重载生效等均尚待核验或未证实**。源码与文件索引见 [SOURCES.md](SOURCES.md)。
- **历史基线记录（仅供溯源，不替代当前 `9.5.0` 验证）**：
  - `9.3.0` 可选插件迁移：完成 36 文件离线受限全套（308 项中 307 通过、0 失败、1 跳过可选 Playwright，`.opencode/work/optional-plugin-migration/final/suite-20261201T085830/summary.json`）、同 Oracle 三类 scoped 复审 `PASS` 与 `npm pack --dry-run`。
  - `9.2.1` 发布恢复基线：完成 20 文件离线全套（204 项中 203 通过、0 失败、1 跳过，`.opencode/work/publication-recovery/final/suite-20261201T044129/summary.json`）、独立 Oracle 三项 scoped `PASS` 与 opaque-origin iframe 夹具验证。
