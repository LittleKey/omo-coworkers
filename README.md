# omo-coworkers

`omo-coworkers` 是面向 OpenChamber（`>=2.8.0`，Node `>=20`）的配置工作台扩展，用于在面板中维护个人 `oh-my-opencode-slim` 原生配置。扩展保持**单一独立默认配置链**：以平铺原生默认配置为唯一编辑源，在扩展私有目录维护未转换草稿，并在发布时编译为受管 `preset` 增量更新全局配置；包含响应式面板（`角色` / `设置`）、宿主侧配置服务（`runtime: "host"`）、OpenCode 可选插件加载器与随包技能。

- **唯一默认配置源**：[openchamber/native-config/defaults/oh-my-opencode-slim.json](openchamber/native-config/defaults/oh-my-opencode-slim.json)（内置 9 个普通角色、`disabled_agents: []`、2 个便携 ACP 代理含 `claude` 五项便携 `env`、`council.presets.default` 双席位映射 `gpt-6-astra` 与 `gemini-4-neon` 及角色描述/路由字段）。
- **扩展私有草稿**：保存于 `$OPENCHAMBER_SERVICE_DATA_DIR/native-v1/`（`0700`/`0600`），保持平铺独立格式。
- **全局写入目标**：默认配置根（`$XDG_CONFIG_HOME/opencode` 或 `~/.config/opencode`）下的 `oh-my-opencode-slim.jsonc`（优先）或 `oh-my-opencode-slim.json`。

## 核心能力与边界

- **逐字段角色编辑与高级原文草稿**：
  - `角色` 页将普通角色分为模型与行为、Skills / MCP、说明与提示词；ACP 展示包装模型及外部代理字段，Council 保留原生席位映射，其他字段可在高级结构与原文中编辑。模型与 variant 可自由手填、键盘选择目录建议或从目录应用到发起字段，长模型 ID 保持单行输入；缺省字段仅显示，不自动写入。列表按每次出现独立编辑、筛选、排序和批量追加，保留重复与字面值，提供会随后续相关编辑失效的单步私有撤销。局部修改保留 JSONC 兄弟字段和注释，未完成字段输入保留于本页并阻止发布。
  - `设置与发布` 页集中展示服务端写入目标、默认关闭的写入开关（`allowGlobalWrites`）与三项独立可选插件开关（`claudeGuardEnabled`、`vibeguardEnabled`、`staleReasoningEnabled`，其中新增两项默认 `false`、既有 `claudeGuardEnabled` 选择保留），以及固定快照的语义差异、自动检查和提醒。顶部工具区提供 `原始 JSONC`、`诊断溯源`、`导入原生` 与 `重置默认`，手机上可折叠；原生导入可粘贴文本或显式读取全局配置。全局导入将激活预设与根 `agents` 展平为独立草稿；若继承链最终有效的 `marketplace` 激活非空，则报 `409 UNSUPPORTED_PRESET_IMPORT`，保留私有草稿与全局配置。诊断元数据默认关闭、仅存内存，30 分钟自动关闭。
  - 已应用的字段、列表及开关修改经 300ms 防抖保存到私有草稿。原始 JSONC 在对话框中编辑，语法检查通过并点击 `应用到工作台` 后才进入保存队列；未应用文本不等于已保存草稿。服务端仍支持持久化未完成语法文本，已有这类草稿不会被升级改写。旧版状态与自定义备份保持原位且不自动导入。
- **手动复制导出**：`导出草稿原文` 会打开纯文本弹窗，**需由用户手动复制并在写盘或卸载前自行保存为本地文件**（不提供浏览器自动下载、自动备份或服务端文件导出）。
- **受管 Preset 增量发布与提示词保护**：
  - 发布审阅在 `设置与发布` 页按作用域、角色和字段展示服务端真实差异，提供编号前后列表及原始 `changes` 索引。服务端执行检查，页面只读展示结果及无法自动核实的提醒；无需逐项勾选。开启写入后，点击发布才提交固定快照。发送前先通过 OpenChamber 实例存储保留独立恢复编号，存储失败不发请求；未知结果只按原编号查询。固定快照与当前草稿不同时会提示差异，发布仍使用原快照，后续私有编辑保留。
  - 维护源中禁止直接包含顶层 `preset` / `presets`（报 `409 SOURCE_PRESET_UNSUPPORTED`）；因 OMO `3.0.8` 预设 schema 采用严格互斥联合（`z4.xor`，`{ agents: {} }` 会同时匹配平铺与结构化分支），私有自动保存允许空对象或未完成文本，显式导入仍须通过原生校验；二者均不自动补填占位角色，仅在 `agents` 缺失或为空的预览与发布阶段快速失败（`409 EMPTY_AGENT_PRESET`，无 WAL）。预览与写盘依据随包 OMO `3.0.8` 规则校验源文本与增量合并后的候选配置，严于运行态宽容加载器。
  - 发布使用 `jsonc-parser` 读取现有全局目标并执行增量编辑：整体写入 `presets["omo-coworkers"].agents` 并切换根 `preset` 为 `"omo-coworkers"`；`acpAgents`、`council` 与 `disabled_agents` 按作用域增量更新到全局根——**源中显式声明的字段（含标量、数组及 `council.presets[name]` 命名席位表整体替换）按预览覆盖目标对应字段**，对象逐叶合并以保留未声明的 `cwd`、`env` 中未提及凭据、其他 `presets`、根 `agents`、未知兄弟键、注释及源中未提及的根字段。
  - 若全局根 `agents` 与受管预设存在冲突，或因权限结构/顺序、技能指令与未知默认/本地技能包含而**无法证明兼容**时，**保守拒绝发布并报 `409 ROOT_AGENT_OVERRIDES`**，绝不擅自改写或删除根 `agents`；仅在可证明相同或兼容时允许共存（源未声明权限或技能字段时，无关根授权不触发接管阻断）。
   - 预览持久化仅存受管源、哈希元数据与有限检查和提醒，**不落盘拷贝包含无关全局凭据的编译候选、写前全局镜像或差异**；写盘时在锁内重新内存编译并经原子文件替换落盘（**不创建写前备份、无自动回滚或热重载**）。写盘前先校验补齐 7 份冻结提示词（[openchamber/plugin/roles/document-writer.md](openchamber/plugin/roles/document-writer.md) 为单一源，另含 5 份 `_append.md` 与 `lark-operator.md`；**内容冲突报 `409 PERSONAL_CONTENT_BLOCKED`**），最后在任一插件开关变更时单独更新 `.omo-coworkers/behavior.json`（三步非原子整体，原生 OMO JSON 不写入行为开关）；完成后须手动重载 OpenCode，当前运行态仍标记未确认（无热切换）。
- **单一可选插件加载器、安全拒绝与宿主 CLI 目录**：
  - OpenCode 插件（`openchamber/plugin/index.mjs`）读取 `.omo-coworkers/behavior.json`（兼容读取既有 `version: 1` 记录且不自动改写，新写入为 `version: 2`），按 `claudeGuardEnabled`、`vibeguardEnabled` 与 `staleReasoningEnabled` 在启动时独立初始化 `claude-advisor`、`vibeguard` 与 `stale-reasoning`，并统一持有逆序卸载清理。未启用的插件不注册钩子、不包装 `globalThis.fetch`、不创建会话状态或调试文件；`vibeguard` 的规则仅来自随包 `plugins/vibeguard/rules.json`，Settings 开关（`vibeguardEnabled`）是唯一启用依据（`rules.json` 中的 `enabled` 字段不参与启停），不查找外部全局、项目或环境变量配置，也不会自动清理或启用本机既有的独立副本。**旧版 `writer` 运行时改写逻辑与开关已移除**，`.omo-coworkers/behavior.json` 中的 `writerTransformEnabled` 仅接受 `false`。
  - 已退役旧编辑路由（`410 API_RETIRED`）与旧日志阻断（`LEGACY_RECOVERY_REQUIRED`）均属**安全拒绝机制**；历史操作日志保持按原契约的仅查询语义，不重写新增开关。
  - 扩展不含 `provides: ["opencode"]` 代理权限；`runtime: "host"` 以当前用户完整 Node 权限运行，**不是操作系统沙箱**。模型目录按请求目录调用本地 `opencode` CLI（`source: "host-cli"`、`provenance: "unverified"`），不证明当前 OpenChamber 运行时或 `PATH` 可用性。

## 当前状态与文档索引

- **版本与验证**：当前版本 `9.3.0`（API v5）包含本次可选插件迁移（收编 `vibeguard`、`stale-reasoning` 与 `claude-advisor` 及三项 Settings 开关）；**历史 `9.2.1` 基线**记录（发布恢复修复与移除默认通用 `councillor`）经当时独立 Oracle 三项审查与真实 opaque-origin iframe/官方 SDK 夹具验证，离线全套 **204 项中 203 项通过、0 失败、1 项可选 Playwright 检查跳过**（20 个文件逐个受 384 MiB 内存、128 MiB Node heap 和 30 秒上限约束），随后默认角色调整通过默认配置定向测试。本轮 `9.3.0` 可选插件迁移已完成独立 Oracle 初审（F1 SSE 溢出 `REJECT`，其余两项 scoped `PASS`）及修复流式实现、测试与 `PROVENANCE.md` 后的同 Oracle 三类 scoped 复审 `PASS`（关闭 F1），最终离线全套（`.opencode/work/optional-plugin-migration/final/suite-20261201T085830/summary.json`）共 **36 个文件全部退出码 `0`**（每文件受 384 MiB cgroup、128 MiB Node heap、30 秒无 swap 约束，最大进程 RSS `108668 KiB`，已安装 OMO `3.0.8` 与 OpenChamber `2.8.2` 解析/重定位通过，测试前后源码与所检 11 项全局哈希在测试快照内无变化）：总计 **308 项中 307 项通过、0 失败、1 项跳过**（`coworkers` **226 项中 225 项通过、0 失败、1 项可选 `WORKBENCH_PLAYWRIGHT` 真实 CSS/对比度/调色板检查跳过**；`dotfiles` **82 项中 82 项通过**），离线打包检查（`npm pack --dry-run`）已通过；但**未安装、未清理旧部署目录、未执行全局写入或实机交接**，新增开关界面仅执行静态解析与定向夹具检查（未跑新浏览器/实机视觉，不以 `9.2.1` 历史浏览器证据替代），真实宿主运行加载、WS/流式边界限制、CLI/模型/ACP 执行与手动重载生效仍未证实。
- **详细文档**：
  - 安装权限、操作流程、字节/容量上限、自动检查、恢复边界与停止托管卸载步骤见 [INSTALL.md](INSTALL.md)。
  - 源码结构、API/模块摘要与历史来源见 [SOURCES.md](SOURCES.md)。
  - 现行工作台架构与状态协议见 [docs/configuration-workbench-design.md](docs/configuration-workbench-design.md)。
  - 现行默认配置逐项决议与能力边界见 [docs/default-configuration-checklist.md](docs/default-configuration-checklist.md)。
