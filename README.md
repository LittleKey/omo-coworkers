# omo-coworkers

`9.6.2`：将 `manifest.json` 管理的 7 份官方清单根路径提示词（`oh-my-opencode-slim/*.md`）调整为预览提醒并在显式发布时覆盖更新——一致文件保持不变、缺失文件创建，内容不同时预览逐项发出 `OFFICIAL_PROMPT_OVERWRITE` 提醒并在界面标为 `将覆盖更新`（无需额外确认），无关自定义文件不受影响；非官方定义内容冲突（冲突的内联 `prompt`/`appendPrompt`、同名反向 `_append`/非 `_append` 文件或选中预设子目录提示词资源）仍以 `409 PERSONAL_CONTENT_BLOCKED` 阻断，并返回规范 `resource` 及可选 `field` 供定位。

历史版本 `9.6.1`：明确内容写作与飞书操作的角色分工，清理内容技能中的平台操作知识，隔离 Claude 外部任务与宿主元数据；移除 Writer 提示词中的哈希描述，并简化 Antigravity 在 Writer 不可用时接管全部职责的规则。扩展内技能随包更新，不覆盖 `~/.agents/skills` 中的副本。

历史版本 `9.6.0`：新增根级角色覆盖展示与只读控制，普通角色继续仅发布到 preset；修复别名编辑、清除及数字名称 Council 成员删除。`lark-operator` 默认模型更新为 `magpie/auto/gpt-6.1-terra#medium`。本轮受限全套 34 文件、417 项中 416 通过、0 失败、1 项可选 Playwright 跳过；真实面板/队列到认证 HTTP 隔离发布 35 项断言通过，独立 Oracle 最终复审 PASS。此后仅调整默认模型、发布文档和版本元数据；默认配置已另经校验与分层编译。未执行用户真实全局写入、安装或实机模型/ACP 调用。

本轮根级覆盖修正将普通角色的发布草稿与有效展示分离：草稿按 `默认 < 当前选中 preset < 草稿修改` 维护，角色页再按 OMO Slim 3.0.8 语义叠加用户根级 `agents`。根级覆盖的字段置灰，只更新受管 preset 与选择器，不改写根级 `agents`；ACP、Council、禁用列表及行为设置仍使用各自的原生区域。普通字段递归合并，数组整体覆盖；权限、Skills、模型继承按各自的原生规则处理。Skills 与会话模型仅展示合并声明，不代表已求得完整运行态授权或模型。已有被覆盖的草稿值会保留并提示影响。下文 v9.5.0 发布记录属于修正前基线；本轮使用 `mergeContractVersion: 2` 与预览 `format: 10`，旧预览须重新生成。

`omo-coworkers` 是面向 OpenChamber（`>=2.8.0`，Node `>=20`）的配置工作台扩展，用于在面板中维护个人 `oh-my-opencode-slim` 原生配置。普通角色按 **`defaults < selected preset < explicit draft overrides`** 维护可编辑 preset 草稿，再独立叠加根级 `agents` 展示有效声明；其他受支持配置按 **`defaults < supported global < explicit draft overrides`** 维护。默认配置补齐缺省字段，旧版未分层草稿保留原文并需显式采用或继承后才可发布。发布时编译为受管 `preset` 并按各作用域增量更新全局配置；扩展包含响应式面板（`角色` / `设置`）、宿主侧配置服务（`runtime: "host"`）、OpenCode 可选插件加载器与随包技能。

- **唯一默认配置源**：[openchamber/native-config/defaults/oh-my-opencode-slim.json](openchamber/native-config/defaults/oh-my-opencode-slim.json)（内置 9 个普通角色，Oracle 为 `magpie/auto/gpt-6.3-astra#xhigh`，document-writer 为 `antigravity/gemini-4-hydrogen#high`；`disabled_agents: ["claude", "antigravity"]` 默认关闭两个 ACP 入口，保留其便携定义含 `claude` 五项便携 `env`；`council.presets.default` 仅保留 `astra`（`magpie/auto/gpt-6.3-astra#xhigh`）与 `opus`（`claude-agent/opus#xhigh`），模型与等级使用原生 `model` / `variant` 字段）。
- **扩展私有草稿**：保存于 `$OPENCHAMBER_SERVICE_DATA_DIR/native-v1/`（`0700`/`0600`），保存有效平铺原文及分层来源元数据（未分层旧草稿采用前会先私有备份为 `legacy-draft-backup.jsonc`）。
- **全局写入目标**：默认配置根（`$XDG_CONFIG_HOME/opencode` 或 `~/.config/opencode`）下的 `oh-my-opencode-slim.jsonc`（优先）或 `oh-my-opencode-slim.json`。

## 核心能力与边界

- **逐字段角色编辑、分层比较与高级原文草稿**：
  - `角色` 页将普通角色分为模型与行为、Skills / MCP、说明与提示词；ACP 展示包装模型及外部代理字段，Council 保留原生席位映射，其他字段可在高级结构与原文中编辑。模型与 variant 可自由手填、键盘选择目录建议或从目录应用到发起字段，长模型 ID 保持单行输入；缺省字段仅显示，不自动写入。列表按每次出现独立编辑、筛选、排序和批量追加，保留重复与字面值，提供会随后续相关编辑失效的单步私有撤销。局部修改保留 JSONC 兄弟字段和注释，未完成字段输入保留于本页并阻止发布。
  - 顶部差异概览展示 `N 项待发布`（区分草稿修改与默认待补齐），支持 `全部字段` / `只看待发布` 筛选与跳转 `发布摘要`。与真实全局配置一致的字段不显示来源标记或预留占位；存在草稿修改或默认补齐的字段以浅色标记及可展开 `全局 / 当前 / 默认` 对比展示，并可一键 `恢复全局` 或 `撤销草稿修改`。数组、`permission`（含嵌套权限映射与键序）及命名 `council.presets[name]` 花名册按原子单元比较（Council 成员视觉投影不重复计入待发布数量）。
  - `设置与发布` 页集中展示服务端写入目标、始终私有的写入开关（`allowGlobalWrites`，默认关闭且不参与分层继承）与三项独立可选插件开关（`claudeGuardEnabled`、`vibeguardEnabled`、`staleReasoningEnabled`，均从实际有效全局行为设置继承真实生效值，仅将显式差异记为草稿覆盖），以及 `当前待发布内容` 摘要、固定快照的语义差异、自动检查和提醒。顶部工具区提供 `原始 JSONC`、`诊断溯源`、`导入原生` 与 `重置默认`，手机上可折叠；原生导入可粘贴文本或显式读取目标。读取目标时，普通角色仅继承选中 preset，根 `agents` 保持独立覆盖；粘贴文本作为显式 preset 源处理。若继承链最终有效的 `marketplace` 激活非空，则报 `409 UNSUPPORTED_PRESET_IMPORT`，保留私有草稿与全局配置。诊断元数据默认关闭、仅存内存，30 分钟自动关闭。
  - 已应用的字段、列表及开关修改经 300ms 防抖保存到私有草稿。全量草稿保存与显式替换（`PATCH /workbench/draft`、`POST /workbench/adopt-layers`、`POST /workbench/import-native`、`POST /workbench/reset-defaults`）对分层草稿强制校验 `layerRevision` 令牌，下层变化时返回 `LAYER_REVISION_STALE` 阻断覆盖并保留本页编辑；当全局配置不可用（`GLOBAL_UNAVAILABLE`）时禁止常规修改与开启写入，但仍允许携当前令牌在保持原文与行为不变的前提下将 `allowGlobalWrites` 置为或保持关闭。原始 JSONC 在对话框中编辑，语法检查通过并点击 `应用到工作台` 后才进入保存队列；未应用文本不等于已保存草稿。服务端仍支持持久化未完成语法文本（保留最后有效分层来源）。既有 `revision > 0` 且无分层来源元数据的旧草稿保留原文并标为 `legacy-unresolved`，禁用分层预览与发布直至用户显式选择 `采用已保存草稿` 或 `继承全局配置`（替换前私有备份原草稿为 `legacy-draft-backup.jsonc`）。旧版服务数据目录状态与自定义备份保持原位且不自动导入。
- **手动复制导出**：`导出草稿原文` 会打开纯文本弹窗，**需由用户手动复制并在写盘或卸载前自行保存为本地文件**（不提供浏览器自动下载、自动备份或服务端文件导出）。
- **受管 Preset 增量发布与提示词保护**：
  - 发布审阅在 `设置与发布` 页按作用域、角色和字段展示服务端真实差异，提供编号前后列表及原始 `changes` 索引。服务端执行检查，页面只读展示结果及无法自动核实的提醒；无需逐项勾选。开启写入后，点击发布才提交固定快照。发送前先通过 OpenChamber 实例存储保留独立恢复编号，存储失败不发请求；未知结果只按原编号查询。固定快照与当前草稿不同时会提示差异，发布仍使用原快照，后续私有编辑保留。
  - 维护源中禁止直接包含顶层 `preset` / `presets`（报 `409 SOURCE_PRESET_UNSUPPORTED`）；因 OMO `3.0.8` 预设 schema 采用严格互斥联合（`z4.xor`，`{ agents: {} }` 会同时匹配平铺与结构化分支），私有自动保存允许空对象或未完成文本，显式导入仍须通过原生校验；二者均不自动补填占位角色，仅在 `agents` 缺失或为空的预览与发布阶段快速失败（`409 EMPTY_AGENT_PRESET`，无 WAL）。预览与写盘依据随包 OMO `3.0.8` 规则校验源文本与增量合并后的候选配置，严于运行态宽容加载器。
  - 发布使用 `jsonc-parser` 读取现有全局目标并按分层编译（`layered: true`）执行增量编辑：整体写入 `presets["omo-coworkers"].agents` 并切换根 `preset` 为 `"omo-coworkers"`（仅从原激活预设保留未投影的 agent 扩展选项，并保留存活 Council 成员扩展字段；不吸收根级 `agents`），`acpAgents`、`council` 与 `disabled_agents` 按作用域增量更新到全局根——**源中显式声明的字段（含默认补齐项、标量、数组及 `council.presets[name]` 命名席位表整体替换）按预览覆盖目标对应字段**，对象逐叶合并以保留未声明的 `cwd`、`env` 中未提及凭据、其他 `presets`、根 `agents`、未知兄弟键、注释及源中未提及的根字段。
  - 分层发布允许用户根级 `agents` 按原生规则优先生效，并以 `ROOT_AGENT_OVERRIDES` 提醒根级覆盖；编译与写盘仍核对“preset 与根级合并后的预期配置”是否等于候选实际有效配置。不会为让草稿生效而改写或删除根级配置。旧的非分层编译接口保留保守兼容性拒绝检查。
  - 预览（`format: 10`）持久化仅存受管源、哈希元数据、目标身份、行为修订号与有限检查和提醒，**不落盘拷贝包含无关全局凭据的编译候选、写前全局镜像或差异**；预览响应中因保留机制引入的未投影值以 `{ redacted: true, hash }` 脱敏展示，`diffDigest` 仍绑定完整内存差异与写盘重编译。写盘时在锁内重新内存编译并经原子文件替换落盘（**不创建写前备份、无自动回滚或热重载**）。写盘前先校验并同步 7 份官方清单根路径提示词（`oh-my-opencode-slim/*.md`，[openchamber/plugin/roles/document-writer.md](openchamber/plugin/roles/document-writer.md) 为单一源，另含 5 份 `_append.md` 与 `lark-operator.md`）：一致文件保持不变，缺失文件创建；内容不同时预览逐项以 `OFFICIAL_PROMPT_OVERWRITE` 提醒并在界面标为 `将覆盖更新`（无需额外确认），仅在显式发布时覆盖更新，无关自定义文件不受影响；**非官方定义内容冲突（冲突的内联 `prompt`/`appendPrompt`、同名反向 `_append`/非 `_append` 文件或选中预设子目录提示词资源）仍报 `409 PERSONAL_CONTENT_BLOCKED` 并返回规范 `resource` 及可选 `field`**。最后在任一插件开关变更时单独更新 `.omo-coworkers/behavior.json`（三步非原子整体，原生 OMO JSON 不写入行为开关）；完成后须手动重载 OpenCode，当前运行态仍标记未确认（无热切换）。
- **单一可选插件加载器、安全拒绝与宿主 CLI 目录**：
  - OpenCode 插件（`openchamber/plugin/index.mjs`）读取 `.omo-coworkers/behavior.json`（兼容读取既有 `version: 1` 记录且不自动改写，新写入为 `version: 2`），按 `claudeGuardEnabled`、`vibeguardEnabled` 与 `staleReasoningEnabled` 在启动时独立初始化 `claude-advisor`、`vibeguard` 与 `stale-reasoning`，并统一持有逆序卸载清理。未启用的插件不注册钩子、不包装 `globalThis.fetch`、不创建会话状态或调试文件；`vibeguard` 的规则仅来自随包 `plugins/vibeguard/rules.json`，Settings 开关（`vibeguardEnabled`）是唯一启用依据（`rules.json` 中的 `enabled` 字段不参与启停），不查找外部全局、项目或环境变量配置，也不会自动清理或启用本机既有的独立副本。**旧版 `writer` 运行时改写逻辑与开关已移除**，`.omo-coworkers/behavior.json` 中的 `writerTransformEnabled` 仅接受 `false`。
  - 已退役旧编辑路由（`410 API_RETIRED`）与旧日志阻断（`LEGACY_RECOVERY_REQUIRED`）均属**安全拒绝机制**；历史操作日志保持按原契约的仅查询语义，不重写新增开关。
  - 扩展不含 `provides: ["opencode"]` 代理权限；`runtime: "host"` 以当前用户完整 Node 权限运行，**不是操作系统沙箱**。模型目录按请求目录调用本地 `opencode` CLI（`source: "host-cli"`、`provenance: "unverified"`），不证明当前 OpenChamber 运行时或 `PATH` 可用性。

## 当前状态与文档索引

- **历史版本验证（`9.5.0`，工作台 API v5 增量分层）**：
  - **当前 `9.5.0` 验证证据**（验证于发布提交前、以 `HEAD e8b0353` 为基线的配置分层源码，25 份源码哈希见 `.opencode/work/config-layer-implementation/rereview-1-source-hashes.json`；发布后仅文档/版本元数据变化）：受限离线全套（`.opencode/work/config-layer-implementation/final/suite-20261202T183049/summary.json`，31 个文件全部退出码 `0`，含 OMO `3.0.8` 契约对等用例）**356 项中 355 项通过、0 失败、1 项跳过**（唯一跳过项为需 `WORKBENCH_PLAYWRIGHT` 的可选计算色测试）；真实 Chromium 响应式与双主题界面检查（360/768/1440px）**17 项通过**（使用 mock 后端 API）；真实队列到认证 HTTP 至隔离全局夹具发布链路 **17 项断言通过**（退出码 `0`）；独立 Oracle 复审 **`PASS`**。**未安装/未部署、未执行真实用户全局写入，也未验证真实 OpenCode 宿主运行加载、重载生效或实机 CLI/模型/ACP 执行。**
  - **历史基线记录**：`9.3.0` 可选插件迁移曾完成 36 文件离线受限全套（308 项中 307 通过、0 失败、1 跳过可选 Playwright，`.opencode/work/optional-plugin-migration/final/suite-20261201T085830/summary.json`）、独立 Oracle 复审 `PASS` 与 `npm pack --dry-run`；`9.2.1` 发布恢复基线曾完成 20 文件离线全套（204 项中 203 通过、0 失败、1 跳过，`.opencode/work/publication-recovery/final/suite-20261201T044129/summary.json`）、独立 Oracle 三项 scoped `PASS` 与 opaque-origin iframe 夹具验证。历史基线不替代当前 `9.5.0` 的实际部署或运行态验证。
- **详细文档**：
  - 安装权限、操作流程、字节/容量上限、自动检查、恢复边界与停止托管卸载步骤见 [INSTALL.md](INSTALL.md)。
  - 源码结构、API/模块摘要与历史来源见 [SOURCES.md](SOURCES.md)。
  - 现行工作台架构与状态协议见 [docs/configuration-workbench-design.md](docs/configuration-workbench-design.md)。
  - 现行默认配置逐项决议与能力边界见 [docs/default-configuration-checklist.md](docs/default-configuration-checklist.md)。
