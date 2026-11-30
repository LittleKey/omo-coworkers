# OMO Coworkers 配置工作台架构与边界（API v5）

> - **文档状态**：现行单一独立平铺默认配置链 + 受管 `preset` 增量发布工作台架构（工作台 API v5）
> - **包版本**：`9.1.0`（受管 preset 增量发布与逐字段编辑；`package.json` 引擎要求 `openchamber >= 2.8.0`、`node >= 20`；[`openchamber/native-config/manifest.json`](../openchamber/native-config/manifest.json) 资产兼容声明 `omo: "3.0.8"`、`opencode: "2.4.2"`、`openchamber: "2.8.0"`）
> - **验证与授权边界**：受管 `preset` 增量发布与逐字段角色编辑器已通过独立 Oracle 实质复审（正确性、安全/权限/隐私、持久化均 PASS），全套离线测试 **149 项中 148 项通过、0 失败、1 项可选 `WORKBENCH_PLAYWRIGHT` 检查跳过**。`9.1.0` 版本同步另经包解析与重定位检查；安装与真实运行态仍未验证。

---

## 1. 设计目标与核心原则

本方案面向维护与使用 `omo-coworkers` 的开发者，定义独立平铺配置维护、逐字段角色交互、受管 `preset` 增量编译发布协议、提示词资源边界与安全约束：

1. **单一独立数据源与受管 Preset 增量编译**：唯一活跃默认数据源 [`openchamber/native-config/defaults/oh-my-opencode-slim.json`](../openchamber/native-config/defaults/oh-my-opencode-slim.json) 与扩展私有草稿（`$OPENCHAMBER_SERVICE_DATA_DIR/native-v1/`）保持普通平铺原生 JSON/JSONC 形态（不以 `preset`/`presets` 维护）；发布时经 `jsonc-parser` 读取现有全局目标文件，将 `agents` 编译写入 `presets["omo-coworkers"].agents` 并切换根 `preset`，将其余显式根配置按作用域增量覆盖，保留其他 `presets`、根 `agents`、未知兄弟键与注释。
2. **逐字段角色编辑与高级原文分离**：一级导航仅保留 **`角色`** 与 **`设置`**。`角色` 页提供面向 `agents`、`acpAgents` 与 `council` 的类型化逐字段编辑（`model`/`wrapperModel` 与 `variant` 支持自由手填及本地目录缓存补全）；`设置` 页保留完整原生 JSON / JSONC 原文编辑器（`高级原文`）、内置默认查看/重置/全局导入与独立安全开关。
3. **诚实反映技术边界**：严守 `允许写入全局配置` 默认关闭、根 `agents` 冲突阻断（`ROOT_AGENT_OVERRIDES`）、预览磁盘不拷贝无关全局凭据、`hotApply: false`、`restore: false`、无自动备份/下载/热重载、`host` 非沙箱及 `provenance: "unverified"` 等边界，不将未接入能力伪装为可用控件。

---

## 2. 信息架构与响应式布局

### 2.1 双页结构与顶栏

- **一级导航**：**`角色`** | **`设置`**，顶栏右侧显示固定发布目标 **`全局 OMO`**，写入完成后追加 **`待重载`** 提示（仅表达落盘后需手动重载 OpenCode）。
- **`角色` 页（逐字段编辑）**：
  - 从当前私有草稿解析 `agents`、`acpAgents` 与 `council` 展示在左侧角色列表；右侧详情按一行一字段渲染：字符串（长文本或 `prompt`/`routing` 类字段用 `<textarea>`）、严格有限 JSON 数字（`inputMode="decimal"`）、布尔复选框、`null` 只读占位、嵌套对象/数组递归面板（支持新增/移除键或数组元素，阻止 `__proto__`/`constructor`/`prototype` 键）。
  - [`openchamber/panel/fields.js`](../openchamber/panel/fields.js) 通过定位 JSONC 值区间原地替换文本，保留兄弟字段、注释与格式；增删字段时仅格式化其直接所属对象。
  - `model` / `wrapperModel` 与 `variant` 始终为自由手填文本框，附带 `<datalist>` 补全（`variant` 仅列本地目录对应模型的真实 `variant` ID），不依赖 `<select>` 或目录可用性。
  - 对 `acpAgents` 明确区分 `wrapperModel` 与外部内部模型；界面仅禁止新增 `requestedVariant`（既有 `requestedVariant` 只读保留），原生 `acpAgents` 同样不支持的 `variant` 若经手工填写则由服务端 schema 校验拒绝。
  - 未完成或非法的字段输入仅保存在页面内存 `fieldDrafts` 中（切换角色、刷新目录或保存冲突时不改写底层 JSON），并在页脚暂停 `预览发布`，直至修正或显式点击 `取消未完成输入`。
- **`设置` 页（四组）**：
  1. **高级原文 · JSON / JSONC**：完整原生文本编辑器（保留注释与未知字段）、未完成字段取消提示、`导出草稿原文`（文本弹窗手动复制，无自动下载或服务端导出）与 `导入原生文件文本`（上限 `50,000` UTF-8 字节，拒绝旧版 `omo-workbench` 备份）。
  2. **内置默认与全局导入**：展示唯一内置默认文件哈希及当前草稿匹配状态，`查看内置默认`、`重置为内置默认`（`POST /workbench/reset-defaults`）与 `导入全局为草稿`（`POST /workbench/import-native`，依据固定原生 schema 识别嵌套 `agents` 映射并将全局激活 `preset` 链与根 `agents` 展平提取为独立平铺草稿；仅当所选预设或其 `extends` 父链最终解析后的有效 `marketplace` 激活列表非空时报 `409 UNSUPPORTED_PRESET_IMPORT` 拒绝并保留原私有草稿、修订号、台账与全局文件，子链清空激活或未选中预设不阻断，不增加 `marketplace` 管理界面）。
  3. **发布与运行**：`允许写入全局配置`（默认关闭）与 `claudeGuard · 独立守卫设置`（默认关闭，不写入原生 OMO JSON）。
  4. **诊断**：`本页诊断元数据 · 30 分钟`（默认关闭，仅页面内存环形缓冲最多 100 条结构化状态元数据，30 分钟自动关闭且刷新清空；严禁记录正文、差异、环境变量或凭据）。

### 2.2 响应式与无障碍约束

| 视口断点 | 布局与交互约束 |
| --- | --- |
| **桌面端（`>= 560px`）** | 左侧 `200px` 角色列表 + 右侧逐字段详情；`设置` 页原生编辑器最小高度 `360px`。 |
| **手机端（`< 560px`）** | 角色列表与详情切换显示（左上返回 `‹ 角色`）；全屏模型目录弹窗搜索框 `16px` 防缩放；底部状态与操作区适配 `env(safe-area-inset-bottom)`。 |
| **通用约束** | 交互控件最小触控高度 `44px`，状态不单纯依赖颜色区分并配备可访问名称；校验提示使用 `aria-invalid` 与 `role="status"`。 |

---

## 3. 角色语义、增量 Preset 编译规则与 7 份提示词资产

1. **受保护与默认启停语义**：`disabled_agents` 控制 Agent 是否实例化与可被委派，不作为全局模型黑名单；默认文件设置 `disabled_agents: []`（其中 `observer` 启用后是否具备视觉输入能力未实测）；`orchestrator` 与 `councillor` 属受保护核心角色。
2. **受管 Preset 与根配置作用域分工**：
   - OMO `3.0.8` 结构化 `preset` 仅接受 `agents` / `extends` / `marketplace`，无法承载 `acpAgents`、`council` 与 `disabled_agents`。
   - [`openchamber/native-config/native-preset.mjs`](../openchamber/native-config/native-preset.mjs)（`compilePreset`）使用 `vendor/jsonc-parser` `modify`/`applyEdits` 在现有全局目标上执行受管增量更新：① 整体替换 `presets["omo-coworkers"]` 为 `{ agents: source.agents ?? {} }` 并将根 `preset` 设为 `"omo-coworkers"`；② 将源中显式存在的其他根字段增量合并到全局根——**源中显式字段按预览覆盖对应字段**（标量与数组直接替换；**`council.presets[name]` 整体替换该命名席位映射以删除旧席位如 `gpt-6.1-sol`**），**未声明字段保留**（对象逐叶递归合并以保留省略的 `cwd` 与 `acpAgents.claude.env` 中未提及凭据/环境变量）；③ 保留其他 `presets`、其他 `council.presets`、未知兄弟键、注释及源中缺省的根字段。
   - **根 `agents` 优先级与保守兼容保护**：OMO `3.0.8` 合并顺序为 `Ancestors < child preset < root agents`。`compilePreset` 依据 `3.0.8` 别名（`explore`/`librarian`/`frontend-ui-ux-engineer`）与 `inheritModelFrom` 语义比对受管 `agents` 与合并后最终有效 `agents`——**仅在能够证明合并结果与源声明相同或兼容时允许发布；无法证明兼容则保守拒绝并报 `409 ROOT_AGENT_OVERRIDES`，保持全局根 `agents` 原样不自动改写**：① 对源声明的 `permission` 执行包含全部合并键、嵌套规则与键顺序的有限递归有序比对（结构或顺序差异即使可能等价亦拒绝）；② 对源声明的 `skills`/`skills_add`/`skills_remove`/`skills_include_local` 按原生指令折叠比对，涉及未知原生默认授权或本地技能包含且无法证明等价时快速失败（源完全未声明技能字段时，无关根授权不触发阻断）；③ 存在实际有效值冲突（含根 `inheritModelFrom` 覆盖或清除受管模型）时直接阻断。
3. **7 份冻结提示词资产与单一源约束**：
   - [`openchamber/native-config/manifest.json`](../openchamber/native-config/manifest.json) 仅保留 `format`、`version`（`"7.0.0"`）、`compatibility` 与 `prompts` 七项清单，启动时经 [`openchamber/native-config/prompt-resources.mjs`](../openchamber/native-config/prompt-resources.mjs) 校验全量 SHA-256（失配报 `PAYLOAD_CHANGED`）。
   - `oh-my-opencode-slim/document-writer.md` 以 [`openchamber/plugin/roles/document-writer.md`](../openchamber/plugin/roles/document-writer.md) 为**单一维护源**；其余 6 份（5 份 `*_append.md` 与 `lark-operator.md`）源自 `openchamber/native-config/prompts/`。
   - **禁止静默覆盖差异 Markdown**：预览与写盘仅校验一致或创建缺失文件（`0o600`）；若目标根（含同名反向 `_append`/非 `_append` 文件、活动 `preset` 子目录或草稿内嵌 `prompt`/`appendPrompt`）存在内容不同的文本，一律报 `409 PERSONAL_CONTENT_BLOCKED` 快速失败，绝不自动改写或覆盖用户自定义 Markdown。

---

## 4. 私有草稿、校验与增量发布状态协议

### 4.1 私有草稿与隔离边界

- 私有目录 `$OPENCHAMBER_SERVICE_DATA_DIR/native-v1/`（`0700`/`0600`）存放 `native-draft.json`、`metadata.json` 与崩溃恢复对 `pending-save.json`（由 [`openchamber/native-config/native-filesystem.mjs`](../openchamber/native-config/native-filesystem.mjs) 提供 `O_NOFOLLOW` 原子写与 `ESRCH` 死锁恢复，`MAX_FILE_BYTES = 4 MiB`）。
- 全新 `native-v1` 仅从内置默认初始化；扩展升级不改写已有草稿；旧版 `workbench-state.json` 仅作只读检测提示，不自动迁移或导入。
- 高级原文、合法字段修改与两项开关通过 300ms 防抖自动保存（`PATCH /workbench/draft`；文本上限 `50,000` UTF-8 字节，HTTP 请求体上限 `63,000` 字节），支持暂未完成语法的原文落盘，确保关闭 `允许写入全局配置` 时无需先修完语法即可持久化。`重置为内置默认` 与 `导入全局为草稿` 仅替换私有文本，保留开关与并发后新输入。

### 4.2 严格校验、无副作用预览（`format: 6`）与隐私持久化

- **严格校验**：预览与写盘前通过 `validateSourceText`（拒绝草稿中顶层 `preset`/`presets`，报 `409 SOURCE_PRESET_UNSUPPORTED`）与 [`openchamber/native-config/native-input-validation.mjs`](../openchamber/native-config/native-input-validation.mjs)（结合 [`openchamber/native-config/native-primitives.mjs`](../openchamber/native-config/native-primitives.mjs)）对照随包未修改 [`openchamber/native-config/schema/omo-3.0.8.json`](../openchamber/native-config/schema/omo-3.0.8.json) 分别校验源配置与合并后的候选配置（目标无效报 `409 INVALID_NATIVE_TARGET`），严于运行态宽容加载器并保留受支持未知字段。由于 OMO `3.0.8` 预设 schema 采用 `z4.xor` 互斥联合（空结构化 `{ agents: {} }` 会因同时匹配平铺与结构化分支而被真实 `loadPluginConfig` 与严格校验器共同拒绝），工作台保持严格校验器与 schema 不做放宽：私有自动保存允许 `{}` 或未完成文本，显式导入仍须通过原生校验；二者均不自动补填占位角色，仅在预览与发布阶段 `source.agents` 缺失或为空时快速失败（`409 EMPTY_AGENT_PRESET`，无 WAL）。
- **无副作用预览与隐私边界**：`POST /workbench/preview`（24 小时有效）不改写草稿或全局文件，仅在响应返回真实 `changes`（`added` / `changed` / `deleted` 与 `["@metadata", "claudeGuardEnabled"]`）、固定目标路径（`.jsonc` > `.json` > 默认 `.jsonc`）、资产哈希与 `READ_ONLY` 阻断标志。**磁盘 `preview.json`（`format: 6`）仅持久化受管源文本与哈希/目标身份元数据，不保存包含无关全局凭据的编译候选、写前全局镜像或 diff**；旧整份覆盖预览在写盘前报 `STALE_PREVIEW` 拒绝。
- **强制确认集合**：每次发布必须手动勾选全部 6 项基础确认（`managedPresetWrite`、`nativeCandidateRoot`、`defaultManagedHost`、`workPaused`、`overwriteAuthority`、`userConsent`）；当 `claudeGuardEnabled` 与现行 `.omo-coworkers/behavior.json` 不一致时须额外勾选 `guardChange`，从关切开时再加 `guardEnable`。前端仅按服务端返回渲染确认项，不再强加 `wholeFileOverwrite`。

### 4.3 写盘顺序、状态未知恢复与安全拒绝

- **锁内内存重编译与非原子写盘**：`POST /workbench/operations` 在私有锁与原生锁内复核最新 `allowGlobalWrites`（关闭即返回 `READ_ONLY`）、`targetId`/文件快照哈希 CAS 与行为修订号，**在内存中重新执行 `compilePreset` 并校验 `candidateHash`、资产、确认项与 `diffDigest`**。先写入 `operation-<id>.json`（`format: 5`，`pending`，上限 `128` 条；幂等台账上限 `4096` 条），再依次：① 补齐缺失的 7 份提示词文件；② 通过 `NativeFilesystem.atomic` 将增量编译后的 JSONC 字节原子写入全局 `.jsonc`/`.json`（物理原子写盘，语义上保留未声明配置）；③ 必要时经 `behavior.lock` 更新 `.omo-coworkers/behavior.json`。**三者非原子整体**，中途异常转入 `unknown`（`RECOVERY_REQUIRED`）。
- **句柄清除与仅查询恢复**：面板发送发布前将 `operationId` 存入 `localStorage`（`omo-workbench-pending-operation-v5`），仅在收到服务端对有限 pre-WAL 拒收（含 `SOURCE_PRESET_UNSUPPORTED`、`EMPTY_AGENT_PRESET`、`ROOT_AGENT_OVERRIDES`、`INVALID_NATIVE_TARGET` 等且核实操作文件尚未生成）返回的 `error.disposition.operationStarted === false` 时清除句柄并要求重新预览；超时、断连、404 或无明确未开始凭据时（含升级前已入账的 `format: 5` 操作）保留句柄并锁定发布，仅允许 `GET /workbench/operations/:id` 经哈希收敛为 `applied` 或 `conflict`（不自动重试、不重放、不覆盖第三方改动）。
- **安全拒绝非写入器**：所有已退役 v3/v4 路由及 `POST /workbench/operations/:id/restore` 均返回 HTTP `410 API_RETIRED`，存在未解决旧版 `.omo-coworkers/{journal,manager-journal}.json` 时返回 `LEGACY_RECOVERY_REQUIRED`——**两者均属纯安全拒绝，不执行写入、回滚或迁移**。

---

## 5. 插件钩子、宿主 CLI 目录与卸载约束

1. **插件仅保留守卫钩子**：[`openchamber/plugin/index.mjs`](../openchamber/plugin/index.mjs) 仅在 `readBehaviorSettings()` 返回 `claudeGuardEnabled: true` 时调用 `claudeAdvisor.setup(ctx)`；旧 `writer` 运行时转换与 `OMO_COWORKERS_ENABLE_WRITER_ROLE` 已移除，`.omo-coworkers/behavior.json` 仅允许省略或 `writerTransformEnabled: false`（否则 fail-closed 为 `blocked`）。
2. **宿主权限与独立 CLI 目录**：服务不含 `provides: ["opencode"]` 代理权限，`runtime: "host"` 监听 `127.0.0.1` + Bearer 鉴权（非沙箱）。[`openchamber/service/model-catalog.mjs`](../openchamber/service/model-catalog.mjs) 独立于插件挂钩执行 `execFile('opencode', ...)` 并行查询（`18s` 总预算、`1 MiB` 上限、`SIGKILL` 直接子进程、`60s` 16 目录 LRU 内存缓存、16 路并发上限 `CATALOG_BUSY`、Linux `path.normalize` 词法校验、无磁盘快照；`source: "host-cli"`、`provenance: "unverified"`），CLI 继承进程环境且可能自动发现或拉起本地服务。
3. **卸载与无悬空引用**：卸载扩展会删除 `$OPENCHAMBER_SERVICE_DATA_DIR`（含 `native-v1/` 草稿与 WAL），不删除或回滚全局 OMO 配置、7 份提示词文件或 `behavior.json`；写入原生文件的配置不包含指向私有数据目录的路径。停止托管前应先关闭 `允许写入全局配置`，并通过 `导出草稿原文` 弹窗手动复制保存本地备份。

---

## 6. 非本版范围与待验证外部边界

- **非本版范围**：多方案市场管理、私有草稿内维护多预设、扩展主动迁移或删除全局根 `agents`、项目级 OMO 覆盖合并、自动写前备份/浏览器下载、`restore` 自动回滚、`hotApply` 热刷新、自动重载/重启外部 OpenCode 进程、`writer` 运行时提示词改写。
- **待验证外部边界**：安装后行为、真实 OpenChamber 宿主权限/加载、真实 `opencode` CLI 与 `magpie` 模型目录返回、`claude-agent-acp` / `agy` 本机 `PATH` 可用性、Claude 默认 `ANTHROPIC_MODEL` / `CLAUDE_CODE_EFFORT_LEVEL` 端点兼容、`observer` 视觉输入、手动重载生效及实机双端视觉均尚待核验。全套中的可选真实浏览器 CSS 检查因未提供 `WORKBENCH_PLAYWRIGHT` 跳过，未自动安装浏览器；既有局部 CSS 证据不代表完整新界面验收。
