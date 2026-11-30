# 安装、原生草稿与整份发布操作指南（8.0.3）

本文面向通过 OpenChamber 扩展维护个人 OMO 自定义配置的软件开发者，说明 `omo-coworkers` **8.0.3**（工作区原生默认 JSON、独立私有草稿与整份文件发布重构基线，工作台 API v5；**未提交、未安装、未发布**；独立 Oracle 终审复审 2/2 **PASS** 且全套离线单测 **260/261 通过、1 项可选浏览器视觉检查跳过**，真实宿主、CLI/模型/ACP 执行与运行态生效尚未验证）的操作方法、数据边界与升级/卸载注意事项。`docs/configuration-workbench-design.md` 原第 1–9.1 节已被第 9.2 节原生 JSON 方案取代。**私有草稿自动保存、显式整份写盘、宿主手动重载与运行态核验互相独立**，写盘成功不证明运行中的 OpenCode 已加载新配置。

---

## 1. 安装、授权与权限边界

1. **版本声明**：仓库 `package.json` 声明 `version: "8.0.3"`、Node `>=20` 与 OpenChamber `>=2.8.0`；扩展贡献列表包含 `panel`、`service`（`runtime: "host"`）、`skills` 与 `opencodePlugin`。服务清单**不包含 `provides: ["opencode"]`**。
2. **宿主服务与非沙箱边界**：在 OpenChamber 安装或更新后仅需批准常规扩展宿主服务权限。`runtime: "host"` 以当前用户完整 Node 权限运行，仅监听 `127.0.0.1` 并要求 Bearer 鉴权（**不是操作系统沙箱**）。模型目录查询仍通过宿主服务调用本地 `opencode` CLI（`shell: false`）；模型目录模块不自行读取凭据文件、不转储或记录环境变量或凭据，CLI 继承服务进程环境，官方解析器可能自动发现已有服务或启动本地 OpenCode 服务。面板不持有服务令牌。
3. **目录上下文与固定写路径隔离**：
   - 面板向 `POST /workbench/context` 与 `GET /models?directory=...` 传递的目录仅用于 CLI 模型目录查询的 `cwd` 与 `location[directory]` 参数，**不构成写入授权，也不证明当前运行实例使用该目录**。
   - 写入目标固定由服务端在默认配置根（`$XDG_CONFIG_HOME/opencode` 或 `~/.config/opencode`）下定位：优先使用 `oh-my-opencode-slim.jsonc`（OMO 实际生效优先级），若不存在 `.jsonc` 且存在 `oh-my-opencode-slim.json` 则写入 `.json`，两者都不存在时目标为 `oh-my-opencode-slim.jsonc`。浏览器不能指定任意文件路径。**默认配置根是固定主机目标，不证明运行中的 OpenCode 实例已采用该目录。**
4. **OMO 插件与外置资产分工**：扩展**不打包、不安装** `oh-my-opencode-slim` 或业务技能；OMO 插件本体、provider 凭据与运行依赖由用户在个人 `opencode.json` 中预置。原生配置中便携命令名 `claude-agent-acp` 与 `agy` 的本机 `PATH` 可用性尚未验证。

---

## 2. 双页界面、默认配置与私有草稿

### 2.1 `角色` 与 `设置` 双页结构

- **`角色` 页（只读参考）**：仅列出当前私有草稿文本中直接解析到的 `agents` 与 `acpAgents` 定义（原生路径、原始 JSON 片段与只读模型目录参考），**不提供**逐字段表单编辑，也不推断预设继承或展平 `presets`/`council`。对 `acpAgents` 提示内部模型由外部代理决定，原生不支持的 `requestedVariant` 不会写入原生配置文件（历史 `recommended-models.json` 中的相关意向仅作旧记录留存，非现行运行时功能）。点击模型目录条目仅以弹窗展示 `model` 与 `variants` 参考值，需手动填入原文编辑器。
- **`设置` 页（四组）**：
  1. **完整原生配置 · JSON / JSONC**：唯一可编辑区，支持保留注释、未知原生字段、`presets`、`council` 与各角色 `skills`/`mcps`。支持 `导出草稿原文`（打开草稿原文弹窗，供手动复制并自行保存为本地文件；无浏览器自动下载或服务端文件系统导出接口）与 `导入原生文件文本`（粘贴最多 `50 KB` 的 OMO JSON/JSONC 对象；明确拒绝旧版 `omo-workbench` 备份格式）。
  2. **内置默认与全局导入**：显示唯一内置默认文件 [openchamber/native-config/defaults/oh-my-opencode-slim.json](openchamber/native-config/defaults/oh-my-opencode-slim.json) 的哈希，并提示当前已保存草稿哈希是否与之相同（**不会在扩展升级时自动更新或合并草稿**）。提供 `查看内置默认`、`重置为内置默认`（`POST /workbench/reset-defaults`）与 `导入全局为草稿`（`POST /workbench/import-native`）。
  3. **发布与运行**：包含 `允许写入全局配置`（**默认关闭**）与 `claudeGuard · 独立守卫设置`（**默认关闭**，写盘时通过 `behavior.lock` 单独写入 `.omo-coworkers/behavior.json`，固定 `writerTransformEnabled: false`，不写入原生 OMO JSON）。
  4. **诊断**：`本页诊断元数据 · 30 分钟`（默认关闭，仅页面内存环形缓冲最多 100 条结构化请求/状态元数据，30 分钟自动关闭，刷新即清除；严禁记录配置正文、差异值、凭据或原始错误）。

### 2.2 私有草稿生命周期与升级隔离

- **命名空间与首次初始化**：私有状态存放于 `$OPENCHAMBER_SERVICE_DATA_DIR/native-v1/`（目录权限 `0700`、文件 `0600`），包括未经转换的原生原文 `native-draft.json`、元数据 `metadata.json`（修订号、哈希、`allowGlobalWrites`/`claudeGuardEnabled`、`mutations` 台账及 `published` 回执）与崩溃恢复对 `pending-save.json`。**全新 `native-v1` 草稿始终从内置默认初始化**，不自动从全局配置或旧版草稿导入。
- **扩展升级与旧版文件隔离**：扩展升级**不触碰**已有 `native-v1` 草稿；界面检测到旧版 `workbench-state.json` 时仅显示提示，**旧版 v4 状态、日志与 `omo-workbench` 备份保持原位不动，不自动转换或导入**。
- **未完成输入私有保存**：编辑区与两项开关共同经 300ms 防抖自动保存（`PATCH /workbench/draft`；原文上限 `50,000` UTF-8 字节、整次请求上限 `63,000` 字节）。临时语法未完成的 JSON/JSONC 仍可在私有草稿端保存（提示“输入未完成 · 已保留”），确保在编辑途中关闭 `允许写入全局配置` 也能落盘持久化；仅当超过 `50,000` 字节时阻止保存。并发冲突（`STALE_REVISION`）或保存失败时保留本页内存编辑，提供 `重试保存`、`导出草稿原文` 或显式放弃并读取最新。
- **显式替换边界**：点击 `导入全局为草稿` 或 `重置为内置默认` 仅替换私有草稿正文（可保留未完成的原生文本到私有草稿），保留两项开关状态及确认后在前端新输入的修改；若存在尚未完成的保存会先等待其落盘。

### 2.3 模型目录（宿主 CLI，未变）

- 目录查询（`GET /models?directory=...`）按显式绝对路径（`<=4096` 字符、无控制字符）隔离执行（未传目录返回 `unbound` 且列表为空；显式传入非法目录或非法查询参数返回 HTTP `400` `INVALID_REQUEST`）。服务端以 `execFile('opencode', ..., { shell: false, cwd: directory })` 并行执行 `opencode models` 与 `opencode api GET /api/model?location[directory]=...`（`URLSearchParams` 编码），共享 **18 秒**预算与单条 **1 MiB** 输出上限，超时向直接子进程发送 `SIGKILL`（不保证中止所有后代或外部服务进程）。
- 完整成功结果按目录在内存中缓存 **60 秒**（最多 `16` 目录 LRU），同目录自动合并；在途未缓存目录并发上限 `16`（超限返回 `CATALOG_BUSY`）。校验响应 `location.directory` 与请求目录经 Linux `path.normalize` 词法一致后才合并 `variant.id`（缺失或不匹配则记录 `variants:location-mismatch`，保留 `models` 清空 `variants` 且不写 60 秒缓存）。界面状态 `CLI 目录 · 当前运行时未验证` 对应 `source: "host-cli"`、`provenance: "unverified"` 与 `locationMatch: false`，**不证明**与当前 OpenChamber 运行时或 `PATH` 一致；已无插件 SSE 推送与磁盘目录快照。

---

## 3. 严格校验、无副作用预览与整份覆盖发布

1. **严格 OMO `3.0.8` 输入校验（严于宽容加载器）**：执行 `预览整份发布`（`POST /workbench/preview`）与写盘前，服务端通过 [openchamber/native-config/native-input-validation.mjs](openchamber/native-config/native-input-validation.mjs) 对未经转换的原文执行固定 `omo-3.0.8.json` schema 与语义校验（拒绝 `orchestrator.orchestratorPrompt`、非法 `permission` 值、`council` 缺失/非法回退模型、重复 `marketplace` 激活 ID 及未通过 schema 的字段类型）。该校验**有意比 OMO 运行时宽容加载器预处理更严格**（例如不静默迁移或删除旧 `council` 成员键 `master`，而是直接拒绝）；接受受支持的未知根/成员字段并在原文中保留，不宣称未来版本兼容或运行态可用。
2. **无副作用预览与响应限定差异**：预览（24 小时有效）**不修改**私有草稿或全局文件，返回完整 `added` / `changed` / `deleted` 键路径差异（**包含未列入草稿而被整份覆盖删除的全局原生键**，以及独立元数据条目 `["@metadata", "claudeGuardEnabled"]`）、确认后的写入路径 `writeTarget.path`、候选原文哈希 `candidateHash`、7 项独立提示词资产哈希，以及 `READ_ONLY` 阻断状态（`允许写入全局配置` 关闭时仍可预览差异但禁止确认提交）。**完整变化前后数值仅随预览响应返回，磁盘 `preview.json` 只固定新候选原文与哈希，不保存全局旧值、不自动创建写前备份、也不提供自动撤销/恢复；如有需要请在发布前先手动复制全局文件或打开草稿原文弹窗复制并自行保存为本地文件。**
3. **强制整份覆盖确认与非原子外部资源**：
   - 每次预览弹窗**默认不勾选**且必须手动勾选全部 **6 项基础确认**：`wholeFileOverwrite`（即使 `changes` 为空也必须勾选）、`nativeCandidateRoot`、`defaultManagedHost`、`workPaused`、`overwriteAuthority`、`userConsent`。
   - 只要 `claudeGuardEnabled` 与当前 `.omo-coworkers/behavior.json` 状态不同（无论启用或关闭），均须额外勾选 `guardChange`；从关闭改为启用时还须勾选 `guardEnable`。
   - 写盘执行顺序为：① 先在 `manifest.json` 校验并创建缺失的 7 份冻结外部提示词文件（`oh-my-opencode-slim/*.md`；若外部已有不匹配正文、同名 `_append`/非 `_append` 冲突、当前选中 `preset` 下冲突提示词或原生草稿中存在不相等的 `prompt`/`appendPrompt`，则报 `409 PERSONAL_CONTENT_BLOCKED` 快速失败）；② 再原子写入固定原生候选字节覆盖全局 `.jsonc`/`.json`（删除草稿中缺失的键、替换原注释、**不合并**）；③ 若守卫状态变更，最后经 `behavior.lock` 单独写入 `behavior.json`。**提示词文件、原生配置与独立守卫并非原子事务整体**，中途失败时状态记为 `unknown`（`RECOVERY_REQUIRED`）且无法自动回滚。
4. **二次锁校验与手动重载**：写入前服务端在私有锁与原生锁内复核最新 `允许写入全局配置`（关闭即阻断并返回 `READ_ONLY`，旧预览失效）、目标 `targetId`/文件内容哈希 CAS、行为修订号及 `diffDigest`。写入成功后状态记为 `applied`，但 `runtime` 恒为 `"pending"`（顶栏提示 `待重载`，`hotApply: false`、`restore: false`），须由用户手动重载 OpenCode 并在新会话中核验。

---

## 4. 状态未知恢复、已退役接口、容量与停止托管

1. **发布结果未知与仅查询边界**：发送 `POST /workbench/operations` 前，面板将 `operationId` 存入 `localStorage`（`omo-workbench-pending-operation-v5`）。仅当服务端对有限 pre-WAL 错误（含 `READ_ONLY`、`STALE_PREVIEW`、`CONFLICT`、`CONFIRMATION_REQUIRED`、`INVALID_NATIVE_CONFIG`、`NATIVE_TEXT_TOO_LARGE`、`UNSUPPORTED_NATIVE_SCHEMA`、`PERSONAL_CONTENT_BLOCKED` 等）且核实尚无 `operation-<id>.json` 文件返回 `error.disposition.operationStarted === false` 时，面板才清除句柄并提示重新预览。凡超时、断连、404 或无明确未开始凭据的情况，均保留 `operationId` 并**禁止新发布**（`RECOVERY_REQUIRED`），仅允许点击 `查询状态`（`GET /workbench/operations/:id`）经目标/资产/守卫哈希读回收敛为 `applied` 或第三值冲突 `conflict`（**绝不自动以新 `operationId` 重试，也不覆盖第三方改动**）。
2. **已退役接口与旧版锁定**：`POST /workbench/operations/:id/restore` 与其余 14 个 v3/v4 接口均返回 `410 API_RETIRED`。若默认配置根下存在未解决旧版 `.omo-coworkers/{journal,manager-journal}.json`，服务拒绝接管并返回 `LEGACY_RECOVERY_REQUIRED`。
3. **显式容量与大小上限**：原生草稿原文 `50,000` UTF-8 字节、HTTP 请求体 `63,000` 字节、幂等变更台账 `4096` 条、操作日志 `128` 条（超限报 `CAPACITY`）、`NativeStore` 单文件读取 `4 MiB`。
4. **停止托管与卸载**：卸载扩展时 OpenChamber 会删除 `$OPENCHAMBER_SERVICE_DATA_DIR`（含 `native-v1/` 私有草稿与 WAL），**不会回滚或删除已写入的全局 OMO 文件、7 份提示词文件或 `.omo-coworkers/behavior.json`**。停止托管前请先关闭 `允许写入全局配置`，点击 `导出草稿原文` 打开原文弹窗、手动复制并在卸载前自行保存为本地文件；写入原生文件的内容不含指向扩展私有数据目录的路径。

---

## 5. 当前验证状态（终审 PASS · 260/261 离线全套通过）

- **独立静态复审与全套离线单测**：此前初审与复审 1 所提 `R1`–`R6` 问题均已闭环；独立 Oracle 终审复审（第 2/2 轮）在普通正确性、安全/隐私/权限边界及持久化与恢复方面均给出 **PASS**（不构成安装或发布授权）。复审通过后仓库全套离线单测运行 1 次退出码 `0`：**共 261 项，260 项通过、0 项失败、1 项跳过**（显式选用已安装 `oh-my-opencode-slim@3.0.8` 与 `openchamber@2.8.1` 解析夹具；唯一跳过项为需设置 `WORKBENCH_PLAYWRIGHT` 的可选浏览器 CSS 对比度/调色板测试，**未声称通过**）。
- **未执行与未证明边界**：仓库仍处于 `8.0.3` 未提交、未安装、未发布状态（已选 8 项全局配置与提示词哈希未变、dotfiles 保持干净，但不代表全部全局文件均已核验）；**真实 `opencode` CLI 探测、真实 OpenChamber 宿主加载授权、模型/ACP 执行、手动重载生效及实机设备视觉测试均尚未验证**。详细来源与证据索引见 [SOURCES.md](SOURCES.md)。
