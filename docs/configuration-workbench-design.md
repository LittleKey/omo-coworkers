# OMO Coworkers 配置工作台架构与边界（API v5）

> - **文档状态**：现行单一原生默认 JSON 工作台架构（工作台 API v5）
> - **包基线**：`9.0.0`（`package.json` 引擎要求 `openchamber >= 2.8.0`、`node >= 20`；[`openchamber/native-config/manifest.json`](../openchamber/native-config/manifest.json) 资产兼容声明 `omo: "3.0.8"`、`opencode: "2.4.2"`、`openchamber: "2.8.0"`）
> - **验证与授权边界**：本文描述 `9.0.0` 版本基线的架构与安全边界，**不代表**安装或真实运行态已核验；本轮单链清理代码与安全/恢复边界已获独立 Oracle 审查 **PASS**，仓库全套离线单测 **115/116 通过（0 失败，1 项需 `WORKBENCH_PLAYWRIGHT` 的可选真实浏览器 CSS 检查跳过）**。

---

## 1. 设计目标与核心原则

本方案面向维护与使用 `omo-coworkers` 的开发者，定义单一原生配置链路的信息架构、草稿与发布协议、提示词资源边界与安全约束：

1. **单一原生配置链路**：唯一活跃默认数据源 [`openchamber/native-config/defaults/oh-my-opencode-slim.json`](../openchamber/native-config/defaults/oh-my-opencode-slim.json) → 扩展私有原生草稿（`$OPENCHAMBER_SERVICE_DATA_DIR/native-v1/`）→ 无副作用预览与整份文件覆盖写入默认配置根（`$XDG_CONFIG_HOME/opencode` 或 `~/.config/opencode`）。不维护并行的推荐覆盖投影或双持久化写入链。
2. **原生直编与只读参考分离**：一级导航仅保留 **`角色`** 与 **`设置`**。`角色` 页只读展示当前草稿文本直接定义的角色与本地 CLI 模型目录参考；`设置` 页承载完整原生 JSON / JSONC 原文编辑器、内置默认查看/重置/导入及独立安全开关。
3. **诚实反映技术边界**：严守 `允许写入全局配置` 默认关闭、`hotApply: false`、`restore: false`、无自动备份/下载/热重载、`host` 非沙箱及 `provenance: "unverified"` 等边界，不将未接入能力伪装为可用控件。

---

## 2. 信息架构与响应式布局

### 2.1 双页结构与顶栏

- **一级导航**：**`角色`** | **`设置`**，顶栏右侧显示固定发布目标 **`全局 OMO`**，写入完成后追加 **`待重载`** 提示（仅表达落盘后需手动重载 OpenCode）。
- **`角色` 页（只读）**：
  - 按当前私有草稿直接解析的 `agents` 与 `acpAgents` 平级展示真实角色 ID、原生配置片段与只读模型目录参考，**不展平 `presets`/`council`、不提供逐字段编辑表单**。
  - 对 `acpAgents` 明确区分 `wrapperModel`（OpenCode 包装层 LLM）与外部内部模型（由外部 CLI 环境或 `acp_run.model` 决定）；原生 `3.0.8` schema 不支持 `requestedVariant`，界面不将其注入原生配置。
  - 模型目录选择器仅以只读弹窗展示 `model` 与 `variants` 参考值，由用户在原文编辑器自行填写。
- **`设置` 页（四组）**：
  1. **完整原生配置 · JSON / JSONC**：唯一可编辑文本区（保留注释、未知原生字段、`presets` 与 `council`）、`导出草稿原文`（打开纯文本弹窗供手动复制并自行保存本地文件，无自动下载或服务端导出）与 `导入原生文件文本`（上限 `50,000` UTF-8 字节，拒绝旧版 `omo-workbench` 备份）。
  2. **内置默认与全局导入**：展示唯一内置默认文件哈希及当前草稿匹配状态，`查看内置默认`、`重置为内置默认`（`POST /workbench/reset-defaults`）与 `导入全局为草稿`（`POST /workbench/import-native`）。
  3. **发布与运行**：`允许写入全局配置`（默认关闭）与 `claudeGuard · 独立守卫设置`（默认关闭，不写入原生 OMO JSON）。
  4. **诊断**：`本页诊断元数据 · 30 分钟`（默认关闭，仅页面内存环形缓冲最多 100 条结构化状态元数据，30 分钟自动关闭且刷新清空；严禁记录正文、差异、环境变量或凭据）。

### 2.2 响应式与无障碍约束

| 视口断点 | 布局与交互约束 |
| --- | --- |
| **桌面端（`>= 560px`）** | 左侧 `200px` 角色列表 + 右侧只读详情；`设置` 页原生编辑器最小高度 `360px`。 |
| **手机端（`< 560px`）** | 角色列表与详情切换显示（左上返回 `‹ 角色`）；全屏模型目录弹窗搜索框 `16px` 防缩放；底部状态与操作区适配 `env(safe-area-inset-bottom)`。 |
| **通用约束** | 交互控件最小触控高度 `44px`，状态不单纯依赖颜色区分并配备可访问名称。 |

---

## 3. 角色语义、Council 映射与 7 份提示词资产

1. **受保护与默认启停语义**：`disabled_agents` 控制 Agent 是否实例化与可被委派，不作为全局模型黑名单；默认文件设置 `disabled_agents: []`（其中 `observer` 启用后是否具备视觉输入能力未实测）；`orchestrator` 与 `councillor` 属受保护核心角色。
2. **`council` 与技能清单管理归属**：10 个普通角色的字面 `skills`/`mcps` 及 `council.default_preset` / `council.presets.default`（`gpt-6-astra`、`gpt-6.1-sol`）均直接包含在内置默认原生 JSON 中并随整份发布覆盖管理；若发布草稿中未保留这些键，全局文件对应键将被整份覆盖删除。
3. **7 份冻结提示词资产与单一源约束**：
   - [`openchamber/native-config/manifest.json`](../openchamber/native-config/manifest.json) 仅保留 `format`、`version`（`"7.0.0"`）、`compatibility` 与 `prompts` 七项清单，启动时经 [`openchamber/native-config/prompt-resources.mjs`](../openchamber/native-config/prompt-resources.mjs) 校验全量 SHA-256（失配报 `PAYLOAD_CHANGED`）。
   - `oh-my-opencode-slim/document-writer.md` 以 [`openchamber/plugin/roles/document-writer.md`](../openchamber/plugin/roles/document-writer.md) 为**单一维护源**；其余 6 份（5 份 `*_append.md` 与 `lark-operator.md`）源自 `openchamber/native-config/prompts/`。
   - **禁止静默覆盖差异 Markdown**：预览与写盘仅校验一致或创建缺失文件（`0o600`）；若目标根（含同名反向 `_append`/非 `_append` 文件、活动 `preset` 子目录或草稿内嵌 `prompt`/`appendPrompt`）存在内容不同的文本，一律报 `409 PERSONAL_CONTENT_BLOCKED` 快速失败，绝不自动改写或覆盖用户自定义 Markdown。

---

## 4. 私有草稿、校验与整份发布状态协议

### 4.1 私有草稿与隔离边界

- 私有目录 `$OPENCHAMBER_SERVICE_DATA_DIR/native-v1/`（`0700`/`0600`）存放 `native-draft.json`、`metadata.json` 与崩溃恢复对 `pending-save.json`（由 [`openchamber/native-config/native-filesystem.mjs`](../openchamber/native-config/native-filesystem.mjs) 提供 `O_NOFOLLOW` 原子写与 `ESRCH` 死锁恢复，`MAX_FILE_BYTES = 4 MiB`）。
- 全新 `native-v1` 仅从内置默认初始化；扩展升级不改写已有草稿；旧版 `workbench-state.json` 仅作只读检测提示，不自动迁移或导入。
- 编辑区与两项开关通过 300ms 防抖自动保存（`PATCH /workbench/draft`；文本上限 `50,000` UTF-8 字节，HTTP 请求体上限 `63,000` 字节），支持暂未完成语法的输入落盘，确保关闭 `允许写入全局配置` 时无需先修完语法即可持久化。`重置为内置默认` 与 `导入全局为草稿` 仅替换私有文本，保留开关与并发后新输入。

### 4.2 严格校验、无副作用预览与写盘确认

- **严格校验**：预览与写盘前通过 [`openchamber/native-config/native-input-validation.mjs`](../openchamber/native-config/native-input-validation.mjs)（结合 [`openchamber/native-config/native-primitives.mjs`](../openchamber/native-config/native-primitives.mjs) 只读 JSONC 解析与去重/原型键拦截）对照随包未修改 [`openchamber/native-config/schema/omo-3.0.8.json`](../openchamber/native-config/schema/omo-3.0.8.json) 执行校验，拒绝未知关键字、`orchestrator.orchestratorPrompt`、非法 `permission`、`council` 缺失/非法回退模型与重复 `marketplace` ID；严于运行态宽容加载器（例如拒绝旧键 `master`），并保留受支持的未知字段。
- **无副作用预览（24 小时有效）**：`POST /workbench/preview` 不改写草稿或全局文件，仅在响应返回完整 `added` / `changed` / `deleted` 键差异及 `["@metadata", "claudeGuardEnabled"]`、固定目标路径（`.jsonc` > `.json` > 默认 `.jsonc`）、资产哈希与 `READ_ONLY` 阻断标志。磁盘 `preview.json` 不保存全局旧值，不提供自动写前备份或自动撤销。
- **强制确认集合**：每次发布必须手动勾选全部 6 项基础确认（`wholeFileOverwrite`、`nativeCandidateRoot`、`defaultManagedHost`、`workPaused`、`overwriteAuthority`、`userConsent`）；当 `claudeGuardEnabled` 与现行 `.omo-coworkers/behavior.json` 不一致时须额外勾选 `guardChange`，从关切开时再加 `guardEnable`。

### 4.3 写盘顺序、状态未知恢复与安全拒绝

- **锁内复核与非原子写盘**：`POST /workbench/operations` 在私有锁与原生锁内复核最新 `allowGlobalWrites`（关闭即返回 `READ_ONLY`）、`targetId`/文件哈希 CAS、行为修订号与 `diffDigest`。先写入 `operation-<id>.json`（`pending`，上限 `128` 条；幂等台账上限 `4096` 条），再依次：① 补齐缺失的 7 份提示词文件；② 原子覆盖全局 `.jsonc`/`.json`；③ 必要时经 `behavior.lock` 更新 `.omo-coworkers/behavior.json`。**三者非原子整体**，中途异常转入 `unknown`（`RECOVERY_REQUIRED`）。
- **句柄清除与仅查询恢复**：面板发送发布前将 `operationId` 存入 `localStorage`（`omo-workbench-pending-operation-v5`），仅在收到服务端对有限 pre-WAL 拒收（且核实操作文件尚未生成）返回的 `error.disposition.operationStarted === false` 时清除句柄并要求重新预览；超时、断连、404 或无明确未开始凭据时保留句柄并锁定发布，仅允许 `GET /workbench/operations/:id` 经目标/资产/守卫哈希收敛为 `applied` 或 `conflict`（不自动重试，不覆盖第三方改动）。
- **安全拒绝非写入器**：所有已退役 v3/v4 路由及 `POST /workbench/operations/:id/restore` 均返回 HTTP `410 API_RETIRED`，存在未解决旧版 `.omo-coworkers/{journal,manager-journal}.json` 时返回 `LEGACY_RECOVERY_REQUIRED`——**两者均属纯安全拒绝，不执行写入、回滚或迁移**。

---

## 5. 插件钩子、宿主 CLI 目录与卸载约束

1. **插件仅保留守卫钩子**：[`openchamber/plugin/index.mjs`](../openchamber/plugin/index.mjs) 仅在 `readBehaviorSettings()` 返回 `claudeGuardEnabled: true` 时调用 `claudeAdvisor.setup(ctx)`；旧 `writer` 运行时转换与 `OMO_COWORKERS_ENABLE_WRITER_ROLE` 已移除，`.omo-coworkers/behavior.json` 仅允许省略或 `writerTransformEnabled: false`（否则 fail-closed 为 `blocked`）。
2. **宿主权限与独立 CLI 目录**：服务不含 `provides: ["opencode"]` 代理权限，`runtime: "host"` 监听 `127.0.0.1` + Bearer 鉴权（非沙箱）。[`openchamber/service/model-catalog.mjs`](../openchamber/service/model-catalog.mjs) 独立于插件挂钩执行 `execFile('opencode', ...)` 并行查询（`18s` 总预算、`1 MiB` 上限、`SIGKILL` 直接子进程、`60s` 16 目录 LRU 内存缓存、16 路并发上限 `CATALOG_BUSY`、Linux `path.normalize` 词法校验、无磁盘快照；`source: "host-cli"`、`provenance: "unverified"`），CLI 继承进程环境且可能自动发现或拉起本地服务。
3. **卸载与无悬空引用**：卸载扩展会删除 `$OPENCHAMBER_SERVICE_DATA_DIR`（含 `native-v1/` 草稿与 WAL），不删除或回滚全局 OMO 配置、7 份提示词文件或 `behavior.json`；写入原生文件的配置不包含指向私有数据目录的路径。停止托管前应先关闭 `允许写入全局配置`，并通过 `导出草稿原文` 弹窗手动复制保存本地备份。

---

## 6. 非本版范围与待验证外部边界

- **非本版范围**：多方案市场/预设展平、逐字段配置表单、项目级 OMO 覆盖合并、自动写前备份/浏览器下载、`restore` 自动回滚、`hotApply` 热刷新、自动重载/重启外部 OpenCode 进程、`writer` 运行时提示词改写。
- **待验证外部边界**：`9.0.0` 安装后行为、真实 OpenChamber 宿主权限/加载、真实 `opencode` CLI 与 `magpie` 模型目录返回、`claude-agent-acp` / `agy` 本机 `PATH` 可用性、`observer` 视觉输入、手动重载生效及实机双端视觉（真实浏览器 CSS 颜色/对比度可选测试因未配置 `WORKBENCH_PLAYWRIGHT` 在全套单测中跳过，未自动安装浏览器）。
