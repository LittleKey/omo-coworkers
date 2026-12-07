# OMO Coworkers 配置工作台架构与边界（API v5）

版本 `9.2.1` 历史基线完成宿主存储恢复与自动检查修复，并从默认配置移除通用 `councillor`；该历史基线的发布恢复修复独立 Oracle 三项 scoped 审查均 PASS，离线全套 204 项中 203 项通过、0 失败、1 项可选 Playwright 检查跳过，后续默认角色调整通过定向测试。`9.3.0` 包含可选插件迁移（收编 `vibeguard`、`stale-reasoning` 与 `claude-advisor` 及三项 Settings 开关），现已完成本轮独立 Oracle 三类 scoped 复审 `PASS`（初审 F1 SSE 溢出 `REJECT` 修复后关闭）、36 文件离线受限全套（`308` 项中 `307` 通过、`0` 失败、`1` 跳过可选 Playwright）及离线打包检查通过（dry-run），**未安装、未执行全局写盘、未清理旧部署或验证运行态**；API v5 请求外壳与原生配置 schema 保持不变，私有预览格式升级为 `8`，操作日志升级为 `6`（兼容查询 `format: 5`），行为文件升级为 `version: 2`（兼容只读 `version: 1`）。

> - **文档状态**：现行单一独立平铺默认配置链 + 受管 `preset` 增量发布工作台架构（工作台 API v5 · `9.3.0`，包含可选插件迁移）
> - **包版本**：`9.3.0`（包含可选插件迁移、受管 preset 增量发布与逐字段编辑；`package.json` 引擎要求 `openchamber >= 2.8.0`、`node >= 20`；[`openchamber/native-config/manifest.json`](../openchamber/native-config/manifest.json) 资产兼容声明 `omo: "3.0.8"`、`opencode: "2.4.2"`、`openchamber: "2.8.0"`）
> - **验证与授权边界**：历史 `9.2.1` 基线独立 Oracle 三项 scoped 审查均 PASS，离线测试 **204 项中 203 项通过、0 失败、1 项可选 `WORKBENCH_PLAYWRIGHT` 检查跳过**，沙箱与官方 SDK 的恢复协议已通过内存父桥验证。`9.3.0` 可选插件迁移已完成独立 Oracle 三类 scoped 复审 `PASS`（初审 F1 SSE 溢出 `REJECT` 修复后关闭）、36 文件受限全套（`.opencode/work/optional-plugin-migration/final/suite-20261201T085830/summary.json`，`coworkers` 225/226 + 1 可选 Playwright 跳过、`dotfiles` 82/82，合计 **308 项中 307 通过、0 失败、1 跳过**，最大进程 RSS `108668 KiB`，OMO `3.0.8` 与 OpenChamber `2.8.2` 解析/重定位通过）及离线打包检查通过（dry-run）；新开关界面仅运行静态解析与定向夹具检查（未跑新浏览器/实机视觉），真实宿主磁盘持久性、实际安装、旧独立插件目录清理/切换与运行态仍未执行或未验证。

---

## 1. 设计目标与核心原则

本方案面向维护与使用 `omo-coworkers` 的开发者，定义独立平铺配置维护、逐字段角色交互、受管 `preset` 增量编译发布协议、提示词资源边界与安全约束：

1. **单一独立数据源与受管 Preset 增量编译**：唯一活跃默认数据源 [`openchamber/native-config/defaults/oh-my-opencode-slim.json`](../openchamber/native-config/defaults/oh-my-opencode-slim.json) 与扩展私有草稿（`$OPENCHAMBER_SERVICE_DATA_DIR/native-v1/`）保持普通平铺原生 JSON/JSONC 形态（不以 `preset`/`presets` 维护）；发布时经 `jsonc-parser` 读取现有全局目标文件，将 `agents` 编译写入 `presets["omo-coworkers"].agents` 并切换根 `preset`，将其余显式根配置按作用域增量覆盖，保留其他 `presets`、根 `agents`、未知兄弟键与注释。
2. **逐字段角色编辑与高级原文分离**：一级导航仅保留 **`角色`** 与 **`设置`**。`角色` 页提供面向 `agents`、`acpAgents` 与 `council` 的类型化逐字段编辑（`model`/`wrapperModel` 与 `variant` 支持自由手填及本地目录缓存补全）；`设置` 页保留完整原生 JSON / JSONC 原文编辑器（`高级原文`）、内置默认查看/重置/全局导入与独立安全开关。
3. **诚实反映技术边界**：严守 `允许写入全局配置` 默认关闭、根 `agents` 冲突阻断（`ROOT_AGENT_OVERRIDES`）、预览磁盘不拷贝无关全局凭据、`hotApply: false`、`restore: false`、无自动备份/下载/热重载、`host` 非沙箱及 `provenance: "unverified"` 等边界，不将未接入能力伪装为可用控件。

---

## 2. 信息架构与响应式布局

### 2.1 双页结构与顶栏

- **一级导航**：**`角色与配置`** | **`设置与发布`**。顶栏展示草稿状态与宿主主题；服务端目标路径及 `targetId` 位于设置页，不从工作目录推算目标。写入完成后的待重载状态仅表达需手动重载 OpenCode。
- **`角色` 页（逐字段编辑）**：
   - 从私有草稿解析 `agents`、`acpAgents` 与 `council` 展示角色列表；普通角色按模型与行为、Skills / MCP、说明与提示词分组，ACP 与 Council 保留各自原生字段结构，未知字段通过高级结构编辑。字符串、严格有限数字、布尔、`null` 与嵌套字段保持类型化控件；字符串列表使用独立出现项，支持筛选、排序、批量预览追加及会随后续相关编辑失效的单步私有撤销。
  - [`openchamber/panel/fields.js`](../openchamber/panel/fields.js) 通过定位 JSONC 值区间原地替换文本，保留兄弟字段、注释与格式；增删字段时仅格式化其直接所属对象。
   - `model` / `wrapperModel` 与 `variant` 始终为自由手填单行文本框，`combobox.js` 提供键盘建议，`app.js` 连接目录浏览与发起字段。variant 仅列完整模型 ID 对应的真实建议，目录不可用时仍可手填；缺省值不自动写入，空字符串与显式移除分开，刷新保留输入节点。
   - 对 `acpAgents` 明确区分 `wrapperModel` 与外部内部模型；结构化界面仅对代理对象直接字段 `variant` / `requestedVariant` / `wrapperVariant` 禁止新增、只读展示既有值，环境变量同名键仍可编辑。高级原文输入仍由服务端严格 schema 校验。
  - 未完成或非法的字段输入仅保存在页面内存 `fieldDrafts` 中（切换角色、刷新目录或保存冲突时不改写底层 JSON），并在页脚暂停 `预览发布`，直至修正或显式点击 `取消未完成输入`。
- **工具与发布区分工**：顶部工具区连接工作目录、建议刷新、原始 JSONC、诊断、原生导入与重置；手机可折叠。原文对话框在通过语法检查并手动应用后才保存，导出使用文本弹窗手动复制，不提供自动下载。粘贴导入上限 `50,000` UTF-8 字节并拒绝旧版 `omo-workbench` 备份。
- **显式替换**：重置从唯一默认文件替换私有草稿；读取全局配置使用 `POST /workbench/import-native`，展平激活继承链与根 `agents`。有效 `marketplace` 激活非空时报 `409 UNSUPPORTED_PRESET_IMPORT` 且不改草稿或全局文件；子链清空激活、未选中预设不阻断。
- **`设置与发布` 页**：展示实际目标、默认关闭的写入开关（`allowGlobalWrites` / `toggle-allow-writes`）与三项独立可选插件开关（`claudeGuardEnabled` / `toggle-claude-guard` 保留既有选择，新初始化为 `false`；`vibeguardEnabled` / `settings-vibeguard-toggle` 默认 `false`；`staleReasoningEnabled` / `settings-stale-reasoning-toggle` 默认 `false`）、语义发布差异、独立提示词资源、只读自动检查、提醒及高级原始差异。三项开关先保存至私有草稿，随发布单独写入 `.omo-coworkers/behavior.json`（不写入原生 OMO JSON），并在开关旁与预览提醒中标明发布后需手动重载、当前运行态尚未确认（不支持热切换）。发布审阅嵌在本页，不再另开预览弹窗。诊断对话框的记录开关默认关闭，仅页面内存最多 100 条、30 分钟自动关闭，禁止记录正文、差异值、环境变量和凭据。

### 2.2 响应式与无障碍约束

| 视口断点 | 布局与交互约束 |
| --- | --- |
| **宽屏（`> 760px`）** | 左侧 `244px` 配置导航与右侧字段详情并排；发布审阅位于设置页。 |
| **窄屏（`<= 760px`）** | 单栏详情，以“当前编辑对象”下拉选择普通角色、ACP 或 Council；顶部目录与草稿工具可折叠。 |
| **手机或粗指针** | 实际点击盒至少 `44px`、可编辑输入字号至少 `16px`，长值与建议可达；具体视口须由独立浏览器测量，不以媒体查询存在代替通过。 |
| **通用约束** | 状态不单靠颜色区分，控件有可访问名称，校验提示使用 `aria-invalid` 与 `role="status"`。 |

---

## 3. 角色语义、增量 Preset 编译规则与 7 份提示词资产

1. **受保护与默认启停语义**：`disabled_agents` 控制 Agent 是否实例化与可被委派，不作为全局模型黑名单；默认文件设置 `disabled_agents: []`（其中 `observer` 启用后是否具备视觉输入能力未实测）；`orchestrator` 与 `councillor` 属受保护核心角色。
2. **受管 Preset 与根配置作用域分工**：
   - OMO `3.0.8` 结构化 `preset` 仅接受 `agents` / `extends` / `marketplace`，无法承载 `acpAgents`、`council` 与 `disabled_agents`。
   - [`openchamber/native-config/native-preset.mjs`](../openchamber/native-config/native-preset.mjs)（`compilePreset`）使用 `vendor/jsonc-parser` `modify`/`applyEdits` 在现有全局目标上执行受管增量更新：① 整体替换 `presets["omo-coworkers"]` 为 `{ agents: source.agents ?? {} }` 并将根 `preset` 设为 `"omo-coworkers"`；② 将源中显式存在的其他根字段增量合并到全局根——**源中显式字段按预览覆盖对应字段**（标量与数组直接替换；**`council.presets[name]` 整体替换该命名席位映射以删除旧席位如 `gpt-6.1-sol`**），**未声明字段保留**（对象逐叶递归合并以保留省略的 `cwd` 与 `acpAgents.claude.env` 中未提及凭据/环境变量）；③ 保留其他 `presets`、其他 `council.presets`、未知兄弟键、注释及源中缺省的根字段。
   - **根 `agents` 优先级与保守兼容保护**：OMO `3.0.8` 合并顺序为 `Ancestors < child preset < root agents`。`compilePreset` 依据 `3.0.8` 别名（`explore`/`librarian`/`frontend-ui-ux-engineer`）与 `inheritModelFrom` 语义比对受管 `agents` 与合并后最终有效 `agents`——**仅在能够证明合并结果与源声明相同或兼容时允许发布；无法证明兼容则保守拒绝并报 `409 ROOT_AGENT_OVERRIDES`，保持全局根 `agents` 原样不自动改写**：① 对源声明的 `permission` 执行包含全部合并键、嵌套规则与键顺序的有限递归有序比对（结构或顺序差异即使可能等价亦拒绝）；② 对源声明的 `skills`/`skills_add`/`skills_remove`/`skills_include_local` 按原生指令折叠比对，涉及未知原生默认授权或本地技能包含且无法证明等价时快速失败（源完全未声明技能字段时，无关根授权不触发阻断）；③ 存在实际有效值冲突（含根 `inheritModelFrom` 覆盖或清除受管模型）时直接阻断。
3. **7 份官方提示词资产与单一源约束**：
   - [`openchamber/native-config/manifest.json`](../openchamber/native-config/manifest.json) 仅保留 `format`、`version`（`"7.0.0"`）、`compatibility` 与 `prompts` 七项清单，启动时经 [`openchamber/native-config/prompt-resources.mjs`](../openchamber/native-config/prompt-resources.mjs) 校验全量 SHA-256（失配报 `PAYLOAD_CHANGED`）。
   - `oh-my-opencode-slim/document-writer.md` 以 [`openchamber/plugin/roles/document-writer.md`](../openchamber/plugin/roles/document-writer.md) 为**单一维护源**；其余 6 份（5 份 `*_append.md` 与 `lark-operator.md`）源自 `openchamber/native-config/prompts/`。
   - **官方根路径覆盖提醒与非官方内容冲突保护**：这 7 个清单精确根路径（`oh-my-opencode-slim/*.md`）归扩展官方管理——内容一致时保持不变，缺失时创建（`0o600`）；内容不同时，预览逐项生成 `OFFICIAL_PROMPT_OVERWRITE` 提醒并在面板资产列表标为 `将覆盖更新`（无需额外确认），仅在显式发布时覆盖更新，无关自定义文件保持原位不动。**非官方定义内容冲突继续阻断**：若生效配置存在冲突的内联 `prompt`/`appendPrompt`（含别名与继承合并结果）、存在同名反向 `_append`/非 `_append` 文件，或选中 `preset` 子目录下存在内容不同/反向角色提示词文件（或非法 `preset` 名），预览与写盘一律报 `409 PERSONAL_CONTENT_BLOCKED` 并返回规范 `resource` 与可选 `field`（面板错误提示原样展示），绝不改写非官方自定义内容。

---

## 4. 私有草稿、校验与增量发布状态协议

### 4.1 私有草稿与隔离边界

- 私有目录 `$OPENCHAMBER_SERVICE_DATA_DIR/native-v1/`（`0700`/`0600`）存放 `native-draft.json`、`metadata.json`（`format: 1`，兼容读取旧双键 `allowGlobalWrites`/`claudeGuardEnabled` 与新版四键设置且不在读取时改写，快照/预览在内存中将缺失新开关投影为 `false`，用户保存物化四键并在旧调用方未传新开关时保留已存值）与崩溃恢复对 `pending-save.json`（由 [`openchamber/native-config/native-filesystem.mjs`](../openchamber/native-config/native-filesystem.mjs) 提供 `O_NOFOLLOW` 原子写与 `ESRCH` 死锁恢复，`MAX_FILE_BYTES = 4 MiB`）。
- 全新 `native-v1` 仅从内置默认初始化；扩展升级不改写已有草稿；旧版 `workbench-state.json` 仅作只读检测提示，不自动迁移或导入。
- 高级原文、合法字段修改与四项设置开关通过 300ms 防抖自动保存（`PATCH /workbench/draft`；文本上限 `50,000` UTF-8 字节，HTTP 请求体上限 `63,000` 字节；`openchamber/panel/model.js` 在 `editSetting` 与 `replace` 晚到回执合并两个键名列表中覆盖全部四键），支持暂未完成语法的原文落盘，确保关闭 `允许写入全局配置` 时无需先修完语法即可持久化。`重置为内置默认` 与 `导入全局为草稿` 仅替换私有文本，保留开关与并发后新输入。

### 4.2 严格校验、无副作用预览（`format: 8`）与隐私持久化

- **严格校验**：预览与写盘前通过 `validateSourceText`（拒绝草稿中顶层 `preset`/`presets`，报 `409 SOURCE_PRESET_UNSUPPORTED`）与 [`openchamber/native-config/native-input-validation.mjs`](../openchamber/native-config/native-input-validation.mjs)（结合 [`openchamber/native-config/native-primitives.mjs`](../openchamber/native-config/native-primitives.mjs)）对照随包未修改 [`openchamber/native-config/schema/omo-3.0.8.json`](../openchamber/native-config/schema/omo-3.0.8.json) 分别校验源配置与合并后的候选配置（目标无效报 `409 INVALID_NATIVE_TARGET`），严于运行态宽容加载器并保留受支持未知字段。由于 OMO `3.0.8` 预设 schema 采用 `z4.xor` 互斥联合（空结构化 `{ agents: {} }` 会因同时匹配平铺与结构化分支而被真实 `loadPluginConfig` 与严格校验器共同拒绝），工作台保持严格校验器与 schema 不做放宽：私有自动保存允许 `{}` 或未完成文本，显式导入仍须通过原生校验；二者均不自动补填占位角色，仅在预览与发布阶段 `source.agents` 缺失或为空时快速失败（`409 EMPTY_AGENT_PRESET`，无 WAL）。
- **无副作用预览与隐私边界**：`POST /workbench/preview`（24 小时有效）不改写草稿或全局文件，在响应返回真实 `changes`（含 `["@metadata", "claudeGuardEnabled" | "vibeguardEnabled" | "staleReasoningEnabled"]`）、固定目标路径（`.jsonc` > `.json` > 默认 `.jsonc`）、资产哈希、检查结果及提醒。**磁盘 `preview.json`（`format: 8`）绑定全部三项行为开关、`diffDigest` 与 `behaviorRevision`，仅持久化受管源文本、哈希/目标身份元数据与有限检查及提醒，不保存包含无关全局凭据的编译候选、写前全局镜像或 diff**；旧格式（含 `format: 7` 及更早版本）在写盘前报 `STALE_PREVIEW` 拒绝。
- **自动检查与明确发布**：源配置、候选编译、目标、提示词资源、行为设置、待恢复操作及写入开关由服务端检查，页面只读呈现。运行实例绑定、工作是否暂停及手动重载要求作为未验证提醒，7 份官方清单根路径提示词存在差异待覆盖（`OFFICIAL_PROMPT_OVERWRITE`）与三项可选插件开关变更另行逐项提醒。保留写入开关和明确发布动作；`requiredConfirmations` 与提交的 `confirmations` 均为空，不渲染或代填人工声明。旧服务若返回确认清单，页面阻断并要求更新本扩展服务、重新预览。

### 4.3 写盘顺序、状态未知恢复与安全拒绝

- **锁内内存重编译与非原子写盘**：`POST /workbench/operations` 在私有锁与原生锁内复核最新 `allowGlobalWrites`（关闭即返回 `READ_ONLY`）、`targetId`/文件快照哈希 CAS 与行为修订号，**在内存中重新执行 `compilePreset`，复核检查结果、提醒、`candidateHash`、资产（含 `beforeHash` 快照；预览后漂移在 WAL 前报 `STALE_PREVIEW`）与 `diffDigest`**。先写入 `operation-<id>.json`（`format: 6`，含精确三字段 `effects` 与一致性字段 `guard`，`pending`，上限 `128` 条；幂等台账上限 `4096` 条），再依次：① 对 `beforeHash !== hash` 的官方清单根路径提示词在原子写前复核当前快照 CAS 后创建缺失文件或覆盖更新差异文件（一致文件不重写，无关自定义文件不触碰）；② 通过 `NativeFilesystem.atomic` 将增量编译后的 JSONC 字节原子写入全局 `.jsonc`/`.json`；③ 任一可选插件开关变更时经 `behavior.lock` 更新 `.omo-coworkers/behavior.json`（`version: 2`）。**三者非原子整体**，中途异常转入 `unknown`（`RECOVERY_REQUIRED`）。
- **句柄清除与仅查询恢复**：面板通过 `host.storage` 默认实例作用域先保存每操作独立键，值仅含格式号、编号及修订号；存储失败不发请求，首次恢复列表未读完或读取失败时也不发布。`recovery.js` 仅尽力读取旧 `localStorage` 裸编号/JSON 记录。已确认 `applied` 或服务端明确 `operationStarted === false` 后，只删除本条仍匹配编号的记录；不同页面的其他记录保留。超时、断连、404 或结果不明时保留句柄并阻断新发布，仅按原编号 GET 查询，不重发、不覆盖第三方改动；历史 `format: 5` 台账保持可查询，按其原原生、提示词资产、路径/根与 `guard === claudeGuardEnabled` 契约恢复判定（不调用行为写入器、不重置新增开关，也不证明新开关状态），而 `format: 6` 要求全部三项 `effects` 匹配。宿主存储仅提供客户端恢复索引，服务端日志仍是发布状态权威。
- **安全拒绝非写入器**：所有已退役 v3/v4 路由及 `POST /workbench/operations/:id/restore` 均返回 HTTP `410 API_RETIRED`，存在未解决旧版 `.omo-coworkers/{journal,manager-journal}.json` 时返回 `LEGACY_RECOVERY_REQUIRED`——**两者均属纯安全拒绝，不执行写入、回滚或迁移**。

---

## 5. 单一可选插件加载器、宿主 CLI 目录与卸载约束

1. **单一加载器与启停生命周期**：[`openchamber/plugin/index.mjs`](../openchamber/plugin/index.mjs)（`createOptionalPluginLoader`）通过 `readBehaviorSettings()` 读取 `.omo-coworkers/behavior.json`（兼容只读 `version: 1` 且不改写，新开关取 `false`；写入为 `version: 2`；仅文件缺失时为 `claudeGuardEnabled` 保留 `OMO_COWORKERS_ENABLE_CLAUDE_GUARD=1` 兼容回退；不安全路径或畸形 JSON 失败关闭为 `blocked` 且三项全为 `false`），按 `claudeGuardEnabled`、`staleReasoningEnabled`、`vibeguardEnabled` 在启动时独立调用对应 `setup(ctx)` 并返回逆序 `cleanup`（部分初始化失败时逆序回滚并保留全部清理异常）。未启用的插件不注册钩子、不包装 `globalThis.fetch`、不创建会话状态或调试文件：
   - `plugins/claude-advisor/index.js`：保留 `guard.mjs` 断言谓词与注册释放。
   - `plugins/stale-reasoning/index.js`：移除 `/tmp` 调试日志，状态限定于单次 `setup` 并在清理时清空；仅在仍拥有 `globalThis.fetch` 时还原原始函数，否则退化为无操作透传。
   - `plugins/vibeguard/`：`index.mjs` 将随包 `rules.json` 与显式规范默认值（`prefix: "__VG_"`、`ttlMs: 3600000`、`maxMappings: 100000`）直接传入 `v2-plugin.mjs`，Settings 开关为唯一启用依据（`rules.json` 的 `enabled: true` 不生效，不查找全局/项目/环境变量配置）。
   - 旧 `writer` 运行时转换与 `OMO_COWORKERS_ENABLE_WRITER_ROLE` 已移除，`.omo-coworkers/behavior.json` 仅允许省略或 `writerTransformEnabled: false`。
2. **宿主权限与独立 CLI 目录**：服务不含 `provides: ["opencode"]` 代理权限，`runtime: "host"` 监听 `127.0.0.1` + Bearer 鉴权（非沙箱）。[`openchamber/service/model-catalog.mjs`](../openchamber/service/model-catalog.mjs) 独立于插件挂钩执行 `execFile('opencode', ...)` 并行查询（`18s` 总预算、`1 MiB` 上限、`SIGKILL` 直接子进程、`60s` 16 目录 LRU 内存缓存、16 路并发上限 `CATALOG_BUSY`、Linux `path.normalize` 词法校验、无磁盘快照；`source: "host-cli"`、`provenance: "unverified"`），CLI 继承进程环境且可能自动发现或拉起本地服务。
3. **卸载与无悬空引用**：卸载扩展会删除 `$OPENCHAMBER_SERVICE_DATA_DIR`（含 `native-v1/` 草稿与 WAL），不删除或回滚全局 OMO 配置、7 份提示词文件、`.omo-coworkers/behavior.json` 或本机既有的旧独立插件发现副本（需单独备份清理/切换）；写入原生文件的配置不包含指向私有数据目录的路径。停止托管前应先关闭 `允许写入全局配置`，并通过 `导出草稿原文` 弹窗手动复制保存本地备份。

---

## 6. 非本版范围与待验证外部边界

- **非本版范围**：多方案市场管理、私有草稿内维护多预设、扩展主动迁移或删除全局根 `agents`、项目级 OMO 覆盖合并、自动写前备份/浏览器下载、`restore` 自动回滚、`hotApply` 热刷新/可选插件热切换、自动清理既有独立插件目录、自动重载/重启外部 OpenCode 进程、`writer` 运行时提示词改写。
- **待验证外部边界**：`9.3.0` 包含可选插件迁移，离线打包检查通过（dry-run）；本轮仅完成上述受限离线全套、独立 Oracle 三类复审 `PASS`，以及新增开关界面的静态解析与定向夹具检查；安装后行为、旧独立插件目录清理/切换、`handoff-omo --apply`、实机重启、真实 OpenChamber 宿主权限/加载、WS/流式边界限制、真实 `opencode` CLI 与 `magpie` 模型目录返回、`claude-agent-acp` / `agy` 本机 `PATH` 可用性、Claude 默认 `ANTHROPIC_MODEL` / `CLAUDE_CODE_EFFORT_LEVEL` 端点兼容、`observer` 视觉输入、手动重载生效及实机双端视觉均尚待执行或仍未证实。已发布 `9.2.0` 与 `9.2.1` 基线的历史浏览器验证记录（含 `9.2.0` 可选 Playwright 检查跳过与 `9.2.1` 发布恢复夹具验证）不覆盖本次新增开关界面，物理 IME、原生 200% 缩放、完整屏幕阅读器与真实多标签客户端仍未验证。
