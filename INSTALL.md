# 安装、私有草稿与受管 Preset 增量发布操作指南（9.2.1）

本文面向通过 OpenChamber 扩展配置与维护个人 `oh-my-opencode-slim` 原生配置的软件开发者，说明 **9.2.1**、工作台 API v5 的**受管 `preset` 增量发布与逐字段角色编辑**的数据边界及界面操作。发布恢复修复已通过独立审查、隔离浏览器验证与离线全套，后续默认角色调整另有定向检查；这些记录不代表已安装扩展已更新。**私有草稿自动保存、显式增量写盘、宿主手动重载与运行态核验互相独立**，写盘成功不证明运行中的 OpenCode 已加载新配置。

---

## 1. 安装、授权与权限边界

1. **版本声明与包构成**：仓库 `package.json` 声明 `version: "9.2.1"`、Node `>=20` 与 OpenChamber `>=2.8.0`；扩展贡献列表包含 `panel`、`service`（`runtime: "host"`）、`skills` 与 `opencodePlugin`。服务清单**不包含 `provides: ["opencode"]`**。
2. **宿主服务与非沙箱边界**：安装或更新后仅需批准常规扩展宿主服务权限。`runtime: "host"` 以当前用户完整 Node 权限运行，仅监听 `127.0.0.1` 并要求 Bearer 鉴权（**不是操作系统沙箱**）。模型目录通过宿主服务调用本地 `opencode` CLI（`shell: false`）；模型目录模块不自行读取凭据文件、不转储或记录环境变量或凭据，CLI 继承服务进程环境，官方解析器可能自动发现已有服务或启动本地 OpenCode 服务。面板不持有服务令牌。
3. **OpenCode 插件与旧版 `writer` 开关移除**：`openchamber/plugin/index.mjs` 仅读取 `.omo-coworkers/behavior.json`（或兼容环境变量 `OMO_COWORKERS_ENABLE_CLAUDE_GUARD=1`）并在启用时挂接 `claudeGuard`（`claudeAdvisor`）。**旧版 `writer-role` 运行时提示词改写与 `OMO_COWORKERS_ENABLE_WRITER_ROLE` 均已移除且不再执行**；`behavior.json` 中保留的历史兼容字段 `writerTransformEnabled` 仅接受 `false`（任何非 `false` 值或损坏文件均按 `INVALID_SETTINGS` 失败关闭为 `source: "blocked"`），且服务端与插件输出固定为 `writerTransformEnabled: false`。
4. **目录上下文与固定写路径隔离**：
   - 面板向 `POST /workbench/context` 与 `GET /models?directory=...` 传递的目录仅用于 CLI 模型目录查询的 `cwd` 与 `location[directory]` 参数，**不构成写入授权，也不证明当前运行实例使用该目录**。
   - 写入目标固定由服务端在默认配置根（`$XDG_CONFIG_HOME/opencode` 或 `~/.config/opencode`）下定位：优先使用 `oh-my-opencode-slim.jsonc`（OMO 实际生效优先级），若不存在 `.jsonc` 且存在 `oh-my-opencode-slim.json` 则写入 `.json`，两者都不存在时目标为 `oh-my-opencode-slim.jsonc`。浏览器不能指定任意文件路径。**默认配置根是固定主机目标，不证明运行中的 OpenCode 实例已采用该目录。**
5. **OMO 插件与外置资产分工**：扩展**不打包、不安装** `oh-my-opencode-slim` 或业务技能；OMO 插件本体、provider 凭据与运行依赖由用户在个人 `opencode.json` 中预置。原生配置中便携命令名 `claude-agent-acp` 与 `agy` 的本机 `PATH` 可用性以及默认 `ANTHROPIC_MODEL` / `CLAUDE_CODE_EFFORT_LEVEL` 的端点兼容性均尚未验证。

---

## 2. 双页界面、唯一默认配置与私有草稿

### 2.1 `角色与配置` 与 `设置与发布` 双页结构

- **`角色` 页（逐字段编辑）**：
  - 按私有草稿直接展示 `agents`、`acpAgents` 与 `council`。普通角色按模型与行为、Skills / MCP、说明与提示词分组；ACP 与 Council 展示各自原生结构，其他字段保留高级入口。控件支持严格有限数字、布尔、`null` 提示和嵌套结构；提示词及其他长文本可用多行输入，`model` / `wrapperModel` / `variant` 始终保持单行文本框。
  - 修改既有值直接原地替换 JSONC 对应值区间，保留兄弟字段、注释与格式；增删字段仅重新格式化其所属对象。
  - `model` / `wrapperModel` 与 `variant` 支持自由手填、方向键 / Enter / Esc 建议选择，以及从“浏览目录”应用到发起字段。variant 建议只来自当前完整模型 ID，目录不可用时仍可手填；更换模型不自动删除已有 variant。缺省 variant 仅展示，输入空字符串与明确移除字段不同。刷新目录不替换输入节点或手填值。
  - Skills、MCP 与参数等字符串列表按每次出现独立编辑，保留顺序、重复、大小写、首尾空白与排除串。筛选时锁定排序，移除仍对应原始出现项；追加重复值需再次确认。批量粘贴先显示空行、重复与空白统计，再追加固定文本。撤销仅恢复上一次移除，本组后续编辑、追加、重排、原文替换或重新打开角色会使其失效；缺省字段不会仅因打开页面而变为 `[]`。
  - `acpAgents` 的 `wrapperModel` 仅控制 OpenCode 包装层，外部代理内部模型由外部运行环境或 `acp_run.model` 决定。OMO `3.0.8` 原生 ACP schema 不支持代理对象直接字段 `variant` / `requestedVariant` / `wrapperVariant`；结构化界面阻止新增，既有值只读并提供原文入口。此限制不适用于 `env.variant` 等环境变量键。高级原文仍可输入任意文本，预览与发布时由服务端严格校验。
  - 单个字段出现非法数值或结构漂移时，未完成输入仅保留于本页内存（切页、刷新目录或保存冲突时不覆盖底层 JSON 也不丢失其他字段），但在修正或点击 `取消未完成输入` 前禁用 `预览发布`。
- **顶部工具区**：工作目录仅用于目录建议，可手动应用与刷新；手机可折叠。`原始 JSONC` 打开完整原文编辑对话框，保留注释、未知字段、`council` 和授权列表；语法通过后点击 `应用到工作台` 才进入私有保存队列，关闭而不应用不会保存这次对话框文本。维护源禁止顶层 `preset` / `presets`。导出入口打开纯文本弹窗供手动复制、自行保存，**无自动下载或服务端文件导出接口**。
- **`导入原生` 与 `重置默认`**：可粘贴最多 `50,000` UTF-8 字节的原生 JSON/JSONC 对象（拒绝旧版 `omo-workbench` 备份），或显式请求 `POST /workbench/import-native` 读取全局配置，展平激活预设继承链及根 `agents` 并移除顶层 `preset` / `presets`。有效 `marketplace` 激活非空时报 `409 UNSUPPORTED_PRESET_IMPORT`，私有草稿、修订号、`mutations` 和全局文件保持不变；子链清空激活或未选中的预设不触发阻断。重置使用唯一[内置默认文件](openchamber/native-config/defaults/oh-my-opencode-slim.json)，经确认后仅替换私有草稿，不随扩展升级自动执行。
- **`设置与发布` 页**：展示服务端返回的目标路径及 `targetId`，提供默认关闭的 `允许写入目标配置` 和 Claude 守卫开关。守卫发布时通过 `behavior.lock` 单独写 `.omo-coworkers/behavior.json`，固定 `writerTransformEnabled: false`；不写入原生 OMO JSON。下方按当前服务端快照展开语义差异、提示词资源、只读自动检查、提醒和高级原始 `changes`，提供固定原文查看及发布入口。
- **`诊断溯源`**：显示目录来源、状态与有限诊断代码；诊断记录开关默认关闭，仅在本页内存保留最多 100 条结构化请求/状态元数据，30 分钟自动关闭，刷新即清除。不记录配置正文、差异值、凭据或原始错误。

### 2.2 私有草稿生命周期与升级隔离

- **命名空间与首次初始化**：私有状态存放于 `$OPENCHAMBER_SERVICE_DATA_DIR/native-v1/`（目录权限 `0700`、文件 `0600`），包括未经转换的平铺原生原文 `native-draft.json`、元数据 `metadata.json`（修订号、哈希、`allowGlobalWrites`/`claudeGuardEnabled`、`mutations` 台账及 `published` 回执）与崩溃恢复对 `pending-save.json`。**全新 `native-v1` 草稿始终从内置默认初始化**，不自动从全局配置或旧版草稿导入。
- **扩展升级与旧版文件隔离**：扩展升级**不触碰**已有 `native-v1` 草稿；若服务数据目录存在旧版 `workbench-state.json`，界面仅展示提示，**旧版文件保持原位不动，不自动转换或导入**。
- **私有保存与临时输入**：已应用原文、合法字段修改与两项开关经 300ms 防抖自动保存（`PATCH /workbench/draft`；原文上限 `50,000` UTF-8 字节、整次请求上限 `63,000` 字节）。原文对话框不逐键写入队列，须先通过语法检查并手动应用；非法字段输入保留本页，修正或取消前阻止发布。服务端仍允许未完成语法文本私有保存，读取这类已有草稿后也能保存关闭写入开关，不将其当作可发布配置。并发冲突（`STALE_REVISION`）或保存失败时保留内存编辑，提供重试、原文导出或显式放弃并读取最新。
- **显式替换边界**：点击 `导入全局为草稿` 或 `重置为内置默认` 仅替换私有草稿正文，保留两项开关状态及确认后在前端新输入的修改；若存在尚未完成的保存会先等待其落盘。

### 2.3 模型目录（宿主 CLI，独立于插件挂钩）

- 目录查询（`GET /models?directory=...`）按显式绝对路径（`<=4096` 字符、无控制字符）隔离执行（未传目录返回 `unbound` 且列表为空；显式传入非法目录或非法查询参数返回 HTTP `400` `INVALID_REQUEST`）。服务端以 `execFile('opencode', ..., { shell: false, cwd: directory })` 并行执行 `opencode models` 与 `opencode api GET /api/model?location[directory]=...`（`URLSearchParams` 编码），共享 **18 秒**预算与单条 **1 MiB** 输出上限，超时向直接子进程发送 `SIGKILL`（不保证中止所有后代或外部服务进程）。
- 完整成功结果按目录在内存中缓存 **60 秒**（最多 `16` 目录 LRU），同目录自动合并；在途未缓存目录并发上限 `16`（超限返回 `CATALOG_BUSY`）。校验响应 `location.directory` 与请求目录经 Linux `path.normalize` 词法一致后才合并 `variant.id`（缺失或不匹配则记录 `variants:location-mismatch`，保留 `models` 清空 `variants` 且不写 60 秒缓存）。界面状态 `CLI 目录 · 运行时未验证` 对应 `source: "host-cli"`、`provenance: "unverified"` 与 `locationMatch: false`，**不证明**与当前 OpenChamber 运行时或 `PATH` 一致；目录获取不依赖插件挂钩或持久化磁盘快照。

---

## 3. 严格校验、受管 Preset 增量编译与发布流程

1. **维护源约束与严格 OMO `3.0.8` 校验**：
   - 执行 `预览发布`（`POST /workbench/preview`）与写盘前，服务端先经 `validateSourceText` 拒绝草稿中顶层 `preset` 或 `presets`（`409 SOURCE_PRESET_UNSUPPORTED`，须通过显式 `导入全局为草稿` 或手工整理为独立配置），再通过 [openchamber/native-config/native-input-validation.mjs](openchamber/native-config/native-input-validation.mjs) 对源文本与编译合并后的候选配置分别执行固定 `omo-3.0.8.json` schema 与语义校验（目标不合法报 `409 INVALID_NATIVE_TARGET`）。由于 OMO `3.0.8` 原生 preset schema 采用 `z4.xor` 互斥联合（`{ agents: {} }` 会因同时匹配平铺与结构化分支而被真实 `loadPluginConfig` 与严格校验器共同拒绝），架构保持严格 schema 与校验器不变：私有草稿自动保存允许 `{}` 或未完成文本，显式导入仍须通过原生校验；二者均**不会**补填占位角色，仅在预览与发布阶段 `source.agents` 缺失或为空时在无 WAL 写入前快速失败（`409 EMPTY_AGENT_PRESET`）。该校验**有意比 OMO 运行时宽容加载器预处理更严格**（例如拒绝旧键 `master`、未知 schema 关键字、`orchestrator.orchestratorPrompt` 等），不宣称未来版本兼容或运行态可用。
2. **受管 Preset 编译与增量合并边界**：
   - [openchamber/native-config/native-preset.mjs](openchamber/native-config/native-preset.mjs) 使用 `vendor/jsonc-parser` `modify`/`applyEdits` 读取现有全局 `.jsonc`/`.json` 并执行受管区间增量更新，**保留其他 `presets`、根 `agents`、未知兄弟键、注释及源中未声明的根字段**：
     - 整体替换 `presets["omo-coworkers"]` 为 `{ agents: source.agents ?? {} }`（防止继承残留旧 `extends` 或旧角色），并将根 `preset` 设为 `"omo-coworkers"`；
     - `acpAgents`、`council` 与 `disabled_agents` 在 OMO `3.0.8` 中无法放入 agent `preset`，故按作用域增量更新到全局根：**源中显式声明的字段按预览覆盖对应目标字段**（例如 `command`、`args`、`wrapperModel`、`permissionMode`、`timeoutMs` 与显式 `env` 键会覆盖全局已有对应键，原有本机绝对路径 `command` 会被默认便携命令名替换），数组与标量直接替换；仅源中未声明的字段（如省略的 `cwd`、`acpAgents.claude.env` 中未提及凭据或环境变量、未知兄弟键）通过对象逐叶递归合并保留原位；**`council.presets[name]` 作为完整席位表整体替换该命名映射（以移除旧席位如 `gpt-6.1-sol`），同时保留其他 `council.presets` 与根 `council` 兄弟键**。
   - **根 `agents` 冲突与保守兼容性保护（`409 ROOT_AGENT_OVERRIDES`）**：由于 OMO `3.0.8` 规定根 `agents` 优先级高于 `preset`，编译与写盘前按 OMO `3.0.8` 别名与继承语义比对受管预设与最终有效 `agents`——**仅在能够证明合并结果与源声明相同或兼容时允许发布；无法证明兼容时保守拒绝并保持全局根 `agents` 原样**（绝不自动改写或迁移根配置）：① 对源中显式声明的 `permission`，按合并后所有键、嵌套规则与键顺序执行有限递归有序比对（结构或顺序差异即使可能等价亦会拒绝）；② 对源中声明的技能字段（`skills`/`skills_add`/`skills_remove`/`skills_include_local`），按原生指令折叠比对，在涉及未知原生默认授权或本地技能包含且无法证明兼容时快速失败（源完全未声明技能字段时，无关根技能授权不触发接管阻断）；③ 存在实际有效值冲突（含根 `inheritModelFrom` 覆盖或清除受管模型）时直接阻断。
3. **无副作用预览（`format: 7`）与隐私持久化边界**：
   - 界面按作用域、角色、字段展开真实 `changes`，保留结构删除、席位移除、`null` 与未声明区别，数组使用编号前后列表；每项可追溯原始 `changes[index]`，并保留完整原始差异。摘要不改变候选、digest 或写入权限。有效固定快照可在后续私有编辑存在时发布，界面明确提示修订差异；后续草稿不会被固定快照覆盖。新预览展示自己的检查结果及提醒。
   - `POST /workbench/preview`（24 小时有效）**不修改**私有草稿或全局文件，仅在 HTTP 响应中返回实际变更 `changes`（`added` / `changed` / `deleted` 与 `["@metadata", "claudeGuardEnabled"]`）、固定写入目标 `writeTarget.path`、`candidateHash`、7 项独立提示词资产哈希与 `READ_ONLY` 阻断标志。
   - **磁盘 `preview.json`（`format: 7`）只保存受管源文本、哈希/目标身份元数据及有限检查和提醒，不复制含无关全局凭据的编译候选、写前全局镜像或 diff**；旧版预览（含 `format: 6`）在提交前拒绝为 `STALE_PREVIEW`，需重新预览。扩展不提供自动写前备份或自动回滚。
4. **自动检查、提醒与非原子三步写盘**：
   - 服务端检查源配置、候选编译、绑定目标、提示词资源、行为设置可读性、待恢复记录及写入开关；页面只读显示结果。`requiredConfirmations` 保持空数组，发布请求不回传人工声明；旧服务的确认清单不会被自动代填。
   - 运行实例绑定、其他修改是否暂停及重载要求作为提醒，不能显示为已验证。守卫启用或关闭变更也在预览中提醒，随用户明确发布应用。
   - 发布提交（`POST /workbench/operations`）在私有锁与原生锁内复核最新 `allowGlobalWrites`、`targetId`/文件快照 CAS、行为修订号，并**在内存中基于当前 CAS 目标重新确定性编译**，重新核验检查结果、提醒、`candidateHash`、资产与 `diffDigest` 后才写入 WAL（`operation-<id>.json`）。写盘顺序为：① 按 `manifest.json` 校验并创建缺失的 7 份冻结外部提示词文件（`oh-my-opencode-slim/*.md`：以 `openchamber/plugin/roles/document-writer.md` 为单一源，另含 5 份 `_append.md` 与 `lark-operator.md`；**内容冲突报 `409 PERSONAL_CONTENT_BLOCKED`**）；② 通过 `NativeFilesystem.atomic` 将增量编译后的 JSONC 字节原子写入全局 `.jsonc`/`.json`（物理原子写盘，语义上保留未声明配置）；③ 若守卫状态变更，最后经 `behavior.lock` 单独写入 `behavior.json`。**三步非原子整体**，中途异常记为 `unknown`（`RECOVERY_REQUIRED`）。
   - 写入成功后 `runtime` 恒为 `"pending"`（顶栏提示 `待重载`，`hotApply: false`、`restore: false`），须由用户手动重载 OpenCode 并在新会话中核验。

---

## 4. 状态未知恢复、安全拒绝、容量与停止托管

1. **发布结果未知与仅查询边界**：发送 `POST /workbench/operations` 前，面板必须通过现有 `host.storage` 实例存储保存独立恢复记录，仅含格式号、`operationId` 与修订号；保存失败不发送请求，首次恢复读取未完成或失败时也不开放发布。浏览器 `localStorage` 在扩展沙箱中不可依赖，只尽力读取旧版裸编号或 `{operationId}` 记录。不同操作使用不同键，不覆盖其他页面的记录；确认写入成功或服务端明确返回 `error.disposition.operationStarted === false` 后，仅清除本条仍指向原编号的记录。超时、断连、404 或无明确未开始凭据时，均保留编号并禁止新发布，只允许 `GET /workbench/operations/:id` 查询；已入账的旧 `format: 5` 操作也保持查询语义。404 本身不能证明未写入，目前不会自动解除该阻断。**不自动重试、不重放旧操作，也不覆盖第三方改动。**
2. **安全拒绝边界（非写入器 / 非迁移器）**：已退役的旧版编辑与回滚接口（含 `POST /workbench/operations/:id/restore` 等路由）一律返回 HTTP `410 API_RETIRED`；若默认配置根下存在未解决旧版 `.omo-coworkers/{journal,manager-journal}.json`，服务拒绝接管并返回 `LEGACY_RECOVERY_REQUIRED`。**上述响应仅作为安全拒绝保护既有环境，不执行任何写入、恢复或自动迁移。**
3. **显式容量与大小上限**：原生草稿原文 `50,000` UTF-8 字节、HTTP 请求体 `63,000` 字节、幂等变更台账 `4096` 条、操作日志 `128` 条（超限报 `CAPACITY`）、`NativeFilesystem` 单文件读写上限 `4 MiB`。
4. **停止托管与卸载**：卸载扩展时 OpenChamber 会删除 `$OPENCHAMBER_SERVICE_DATA_DIR`（含 `native-v1/` 私有草稿与 WAL），**不会回滚或删除已写入的全局 OMO 文件、7 份提示词文件或 `.omo-coworkers/behavior.json`**。停止托管前请先关闭 `允许写入全局配置`，点击 `导出草稿原文` 打开原文弹窗、手动复制并在卸载前自行保存为本地文件；写入原生文件的内容不含指向扩展私有数据目录的路径。

---

## 5. 当前验证状态与未证明边界

以下记录发布恢复修复的验证范围；移除默认 `councillor` 后另有默认配置定向测试。隔离验证不代表已安装扩展与真实运行态已更新。

- **当前工作树验证记录**：本轮修复已通过独立 Oracle 三项 scoped 审查及真实 opaque-origin iframe/官方 SDK 夹具验证，尚未发布或安装。最终离线全套 **204 项中 203 项通过、0 失败、1 项跳过**，记录为 `.opencode/work/publication-recovery/final/suite-20261201T044129/summary.json`（退出码 `0`）。20 个文件逐个使用 384 MiB 内存、128 MiB Node heap 与 30 秒上限，选用 OMO `3.0.8` / OpenChamber `2.8.1` 夹具。唯一跳过项需 `WORKBENCH_PLAYWRIGHT`；独立 Chromium 的存储父桥和 API 是内存夹具，不证明真实宿主磁盘持久性。
- **未证明边界**：**安装后行为、真实 `opencode` CLI 探测、真实 OpenChamber 宿主加载授权、模型（含 `claude-opus-5-5` / `xhigh` 端点支持）或 ACP 实际执行、手动重载生效及实机设备视觉检查等均尚待核验**。源码与文件索引见 [SOURCES.md](SOURCES.md)。
