import { connectHost } from "./vendor/host.js"
import { applyHostReady } from "./vendor/theme.js"
import { request, clone, parseNative, modelId, createDraftQueue, usablePreview, catalogPath } from "./model.js"
import { createDiagnostics } from "./diagnostics.js"
const $=id=>document.getElementById(id)
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
const button=(text,fn,cls)=>{const b=el("button",text,cls);b.type="button";b.onclick=fn;return b}
const note=text=>el("small",text)
const check=(text,value,fn)=>{const l=el("label",undefined,"check"),i=el("input");i.type="checkbox";i.checked=value;i.onchange=()=>fn(i.checked);l.append(i,document.createTextNode(text));return l}
const trace=createDiagnostics()
let host,snapshot,queue,tab="roles",selected=null,preview=null,previewText="",operation=null,operationBusy=false,previewBusy=false,actionBusy=false,logs=false,logTimer
let catalog={models:[],status:"waiting"},catalogEpoch=0,contextEpoch=0,contextDirectory,refreshing=false
const operationStorageKey="omo-workbench-pending-operation-v5"
const memory=()=>queue.state.memory
const call=(method,path,body)=>request({serviceRequest:input=>logs?trace.serviceRequest(host,input):host.serviceRequest(input)},method,path,body)
function banner(text,actions=[]){const b=$("banner");b.replaceChildren();b.hidden=!text;if(text)b.append(document.createTextNode(text));for(const [label,fn]of actions)b.append(button(label,fn))}
// Server codes only: neither raw parser errors nor draft values enter diagnostics or error banners.
function error(e){banner(`未完成 · ${/^[A-Z_]+$/.test(e?.code||"")?e.code:"REQUEST_FAILED"}。本页输入已保留。`)}
function openDialog(id){const d=$(id);d.returnFocus=document.activeElement;d.showModal()}
for(const id of ["picker","review","data-dialog","import-dialog"])$(id).addEventListener("close",()=>{$(id).returnFocus?.focus();renderFooter()})
function showData(title,text,confirm){$("data-title").textContent=title;$("data-text").textContent=text;$("data-confirm").hidden=!confirm;$("data-confirm").onclick=()=>{$("data-dialog").close();return confirm?.()};openDialog("data-dialog")}
function exportText(){showData("原生草稿原文 · 可复制保存",memory().text)}
const busy=()=>operationBusy||Boolean(operation)||previewBusy||actionBusy
function stateChanged(){
  renderFooter();renderList()
  if(["conflict","failed"].includes(queue.state.phase))banner(queue.state.phase==="conflict"?"草稿已被其他页面更新；本页输入仍保留。请先导出，再明确选择读取最新。":"保存未完成；本页输入仍保留。可重试同一请求；如需放弃此请求，请先导出再读取最新草稿。",[["导出本页原文",exportText],["放弃本页并读取最新",()=>showData("读取最新草稿","丢弃本页尚未保存的输入，不覆盖服务器。",async()=>{try{const next=await call("GET","/workbench");queue.acceptLatest(next);snapshot=next;banner("");render()}catch(e){error(e)}})]])
}
function parsed(){try{return parseNative(memory().text)}catch{return null}}
function roleEntries(){
  const doc=parsed();if(!doc)return []
  return ["agents","acpAgents"].flatMap(root=>doc[root]&&typeof doc[root]==="object"&&!Array.isArray(doc[root])?Object.entries(doc[root]).filter(([,r])=>r&&typeof r==="object"&&!Array.isArray(r)).map(([id,r])=>({id,root,r,key:JSON.stringify([root,id])})):[])
}
function editNative(){tab="settings";render();$("native-text").focus()}
function renderList(){
  if(!queue)return
  const entries=roleEntries();if(!entries.some(x=>x.key===selected))selected=entries[0]?.key??null
  $("list").replaceChildren()
  for(const item of entries.filter(x=>x.id.includes($("role-search").value||""))){const b=button(item.id,()=>{selected=item.key;$("app").dataset.open="true";renderList();renderDetail();$("role-title").focus()});b.dataset.role=item.id;b.setAttribute("aria-current",String(item.key===selected));b.append(note(item.r.model||item.r.wrapperModel||item.root));$("list").append(b)}
  if(!entries.length)$("list").append(note("没有可直接展示的角色；请查看完整原生配置。"))
}
function renderDetail(){
  if(!queue)return
  const box=$("detail");box.replaceChildren();box.append(button("‹ 角色",()=>{$("app").dataset.open="false";$("role-search").focus()},"back"))
  const item=roleEntries().find(x=>x.key===selected),title=el("h1",item?.id||"原生角色配置");title.id="role-title";title.tabIndex=-1;box.append(title)
  box.append(note("这里只展示 agents / acpAgents 的直接定义，不推断预设继承或运行态。修改请进入完整原生配置，保留注释、未知字段与原生语义。"))
  if(item){box.append(note(`原生路径：${JSON.stringify([item.root,item.id])}`),el("pre",JSON.stringify(item.r,null,2)))
    if(item.root==="acpAgents")box.append(note("ACP 内部模型由外部代理决定；requestedVariant 不作为原生配置生成。"))}
  box.append(button("编辑完整原生配置",editNative),button("查看模型目录",()=>{$("search").value="";renderOptions();openDialog("picker")}))
  const doc=parsed();if(doc?.presets||doc?.council)box.append(note("角色预设、council 成员映射与回退配置均保留在完整原文中；此处不展平或代改。"))
}
function group(title){const g=el("section");g.append(el("h2",title));$("settings-view").append(g);return g}
function confirmReplace(route,title){
  if(busy()||["failed","conflict"].includes(queue.state.phase))return
  showData(title,"将替换插件私有草稿原文；写入开关与守卫设置保留，不发布。未完成的输入也会被替换，可先取消并导出原文。已开始的保存会先完成，确认之后的新编辑仍保留。",async()=>{
    if(busy())return
    actionBusy=true;renderFooter()
    try{await queue.replace(body=>call("POST",route,body),()=>call("GET","/workbench"));render()}catch(e){error(e)}finally{actionBusy=false;renderFooter()}
  })
}
function renderSettings(){
  if(!queue)return
  $("settings-view").replaceChildren()
  let g=group("完整原生配置 · JSON / JSONC")
  g.append(note("原文自动保存为私有草稿，不写入全局；未完成的 JSON 也会保存。所有 OMO 字段都在此编辑，发布预览由服务端严格校验。"))
  const label=el("label","OMO 原生配置原文"),text=el("textarea");text.id="native-text";text.rows=22;text.spellcheck=false;text.value=memory().text
  text.oninput=()=>{queue.editText(text.value);$("native-error").textContent=queue.state.invalid; text.setAttribute("aria-invalid",String(Boolean(queue.state.invalid)))}
  text.setAttribute("aria-invalid",String(Boolean(queue.state.invalid)));label.append(text);g.append(label)
  const hint=note(queue.state.invalid);hint.id="native-error";hint.setAttribute("role","status");g.append(hint)
  g.append(button("导出草稿原文",exportText),button("导入原生文件文本",()=>{$("import-error").textContent="";openDialog("import-dialog")}))
  g=group("内置默认与全局导入")
  g.append(note(`内置默认哈希：${snapshot.defaults.hash}`),note(queue.state.hash===snapshot.defaults.hash?"已保存草稿与此内置默认哈希一致。":"草稿与内置默认不同；不会自动更新或合并。"),button("查看内置默认",()=>showData("内置默认原文",snapshot.defaults.text)),button("重置为内置默认",()=>confirmReplace("/workbench/reset-defaults","重置为内置默认")),button("导入全局为草稿",()=>confirmReplace("/workbench/import-native","导入全局为草稿")))
  if(snapshot.legacyAvailable)g.append(note("检测到旧版工作台数据，原文件保持不动；不会自动转换或导入。旧版自定义备份不能作为原生配置导入。"))
  g=group("发布与运行")
  g.append(check("允许写入全局配置",memory().settings.allowGlobalWrites,v=>queue.editSetting("allowGlobalWrites",v)),check("claudeGuard · 独立守卫设置",memory().settings.claudeGuardEnabled,v=>queue.editSetting("claudeGuardEnabled",v)),note("发布整体覆盖 OMO 文件：草稿中缺失的原生键会删除，原全局注释会被草稿原文替换。没有自动备份或撤销，请自行保留需要的原文。"),note("守卫等资源另行写入，不与原生文件构成原子整体。写入后待手动重载；SDK 无公开重载接口，运行实例是否采用此目录未确认。"))
  g=group("诊断")
  g.append(check("本页诊断元数据 · 30 分钟",logs,v=>{logs=v;clearTimeout(logTimer);if(v)logTimer=setTimeout(()=>{logs=false;renderSettings()},1800000)}),note("默认关闭，仅内存；不记录配置文本、差异值、凭据或原始错误。"),button("导出诊断",()=>showData("诊断元数据",trace.export())))
}
function renderFooter(){
  if(!queue)return
  const s=queue.state;$("status").textContent=operationBusy?"发布中…":({waiting:"等待自动保存…",saving:"正在保存…",invalid:"输入未完成 · 已保留",failed:"保存失败 · 可重试",conflict:"草稿冲突 · 已保留"})[s.phase]||"已自动保存"
  $("retry").hidden=s.phase!=="failed"
  $("publish").disabled=queue.dirty()||s.phase!=="saved"||busy()||!snapshot.capabilities.publish
}
function render(){const roles=tab==="roles";$("roles-view").hidden=!roles;$("settings-view").hidden=roles;$("tab-roles").setAttribute("aria-current",roles?"page":"false");$("tab-settings").setAttribute("aria-current",roles?"false":"page");renderList();renderDetail();renderSettings();renderFooter()}
const labels={wholeFileOverwrite:"我确认整体覆盖 OMO 文件，删除草稿中缺失的键并替换原全局注释；没有自动备份或撤销",nativeCandidateRoot:"我确认显示的默认配置目录是本次写入目标",defaultManagedHost:"我确认修改的是扩展服务所在主机的文件",workPaused:"我已暂停其他配置修改",overwriteAuthority:"我授权覆盖所列完整配置",userConsent:"我同意本次写入，不将写入视为运行态已生效",guardEnable:"我确认启用全局 claudeGuard 守卫"}
labels.guardChange="我确认独立 claudeGuard 守卫的启用或关闭变更"
async function openPreview(){
  if($("publish").disabled)return
  previewBusy=true;renderFooter();const pinned=queue.state.saved.text
  try{
    preview=await call("POST","/workbench/preview",{revision:queue.state.revision,mode:"publish"});previewText=pinned
    $("diffs").replaceChildren();$("risk").replaceChildren()
    for(const c of preview.changes){const row=el("div",undefined,"diff");row.append(el("strong",`${({added:"新增",changed:"修改",deleted:"删除"})[c.kind]||"变更"} · ${JSON.stringify(c.keys)}`),el("pre",JSON.stringify(c.before),"before"),el("pre","→ "+JSON.stringify(c.after),"after"));$("diffs").append(row)}
    if(!preview.changes.length)$("diffs").append(note("原生字段无差异；本次仍为完整文件覆盖。"))
    $("risk").append(note(`写入目标：${preview.writeTarget?.path||"不可用"}`),note(`候选原文哈希：${preview.candidateHash}`),button("查看本次固定原文",()=>showData("本次发布固定原文",previewText)))
    for(const asset of preview.assets||[])$("risk").append(note(`独立资源：${asset.path} · ${asset.hash}`))
    for(const blocker of preview.blockers||[])$("risk").append(note(blocker))
    const acknowledgements=new Set(),required=[...new Set(["wholeFileOverwrite",...(preview.requiredConfirmations||[])])]
    const update=()=>{$("confirm").disabled=!usablePreview(preview)||!preview.writeTarget||Boolean(preview.blockers?.length)||required.some(k=>!acknowledgements.has(k))||operationBusy||Boolean(operation)}
    for(const key of required)$("risk").append(check(labels[key]||`我确认服务端风险项：${key}`,false,v=>{if(v)acknowledgements.add(key);else acknowledgements.delete(key);update()}))
    $("confirm").onclick=()=>publish(acknowledgements);update();openDialog("review")
  }catch(e){error(e)}finally{previewBusy=false;renderFooter()}
}
function clearStoredOperation(id){try{const old=JSON.parse(localStorage.getItem(operationStorageKey)||"null");if(old?.operationId===id)localStorage.removeItem(operationStorageKey)}catch{}}
function handleOperation(result,id){
  if(operation?.operationId!==id)return
  if(result?.operationId!==id){banner("返回编号不匹配；发布结果仍未确认",[["查询状态",queryOperation]]);return}
  if(result.state!=="applied"){operation=result;banner(result.state==="conflict"?"目标发生冲突；不覆盖、不自动重试，请保留恢复编号并核对目标。":"发布结果待确认；不会自动重试",[["查询状态",queryOperation]])}
  else{operation=null;clearStoredOperation(id);$("reload").hidden=false;banner("完整配置已写入 · 待手动重载。独立资源与运行态另行确认。")}
  renderFooter()
}
async function queryOperation(){if(!operation)return;const id=operation.operationId;try{const r=await call("GET",`/workbench/operations/${id}`);handleOperation(r.operation,id)}catch{if(operation?.operationId===id)banner("结果仍未确认；保留恢复编号，不会自动重试发布",[["查询状态",queryOperation]])}}
async function publish(acknowledgements){
  if($("confirm").disabled||!usablePreview(preview)||operation||operationBusy)return
  const body={operationId:crypto.randomUUID(),previewId:preview.previewId,revision:preview.revision,diffDigest:preview.diffDigest,targetId:preview.writeTarget.targetId,confirmations:[...acknowledgements]}
  try{localStorage.setItem(operationStorageKey,JSON.stringify({operationId:body.operationId}))}catch{banner("无法保留发布恢复编号，未发送请求。");return}
  operation={operationId:body.operationId,state:"pending"};operationBusy=true;$("review").close();renderFooter()
  try{const r=await call("POST","/workbench/operations",body);handleOperation(r.operation,body.operationId)}catch(e){if(operation?.operationId!==body.operationId)return;if(e.disposition?.operationStarted===false){operation=null;clearStoredOperation(body.operationId);preview=null;banner("本次未提交发布；本页原文仍保留，请重新预览。")}else banner("发布结果未知；不会自动重试",[["查询状态",queryOperation]])}finally{operationBusy=false;renderFooter()}
}
const catalogLabels={waiting:"等待模型目录",live:"CLI 目录 · 运行时未验证",available:"CLI 目录 · 运行时未验证",stale:"缓存目录 · 可能过期",ambiguous:"目录来源不明确",forbidden:"目录未授权",unbound:"尚未关联目录",unavailable:"目录暂不可用"}
function renderOptions(){
  $("cache-status").textContent=catalogLabels[catalog.status]||"目录未验证";$("options").replaceChildren()
  const query=($("search").value||"").toLowerCase()
  for(const m of catalog.models||[]){const id=modelId(m);if(!id.toLowerCase().includes(query))continue;$("options").append(button(id,()=>showData("模型目录参考 · 请在原文中填写",JSON.stringify({model:id,variants:m.variants||[]},null,2))))}
  $("refresh").disabled=refreshing
}
async function refreshCatalog(refresh=false){
  const directory=contextDirectory??null,generation=contextEpoch,epoch=++catalogEpoch;refreshing=true;renderOptions()
  const current=()=>epoch===catalogEpoch&&generation===contextEpoch&&directory===(contextDirectory??null)
  try{const next=await call("GET",catalogPath(directory,refresh));if(current())catalog=next.catalogContext?.requestedDirectory===directory?next:{models:[],status:"unbound"}}catch{if(current())catalog={models:[],status:"unavailable"}}finally{if(current()){refreshing=false;renderOptions()}}
}
async function selectContext(directory){
  directory=typeof directory==="string"&&directory?directory:null;if(directory===(contextDirectory??null))return
  contextDirectory=directory;const epoch=++contextEpoch,requestEpoch=++catalogEpoch;catalog={models:[],status:directory?"waiting":"unbound"};renderOptions()
  if(!directory)return
  const current=()=>epoch===contextEpoch&&requestEpoch===catalogEpoch&&directory===contextDirectory
  try{const next=await call("POST","/workbench/context",{directory});if(current()){catalog=next.catalogContext?.requestedDirectory===directory?next:{models:[],status:"unbound"};renderOptions()}}catch{if(current()){catalog={models:[],status:"unavailable"};renderOptions()}}
}
$("tab-roles").onclick=()=>{tab="roles";render()};$("tab-settings").onclick=()=>{tab="settings";render()}
$("role-search").oninput=renderList;$("search").oninput=renderOptions;$("refresh").onclick=()=>refreshCatalog(true)
$("picker-close").onclick=()=>$("picker").close();$("cancel").onclick=()=>$("review").close();$("data-close").onclick=()=>$("data-dialog").close();$("import-close").onclick=()=>$("import-dialog").close()
$("import-confirm").onclick=()=>{
  const text=$("import-text").value
  try{parseNative(text)}catch(e){$("import-error").textContent=e.message;return}
  showData("导入完整原生原文","只替换本页私有草稿原文，保留独立设置，不发布。旧版工作台格式不会转换。",()=>{if(busy()){banner("当前操作尚未完成，请稍后重新确认导入。");return}queue.editText(text);$("import-dialog").close();render()})
}
$("retry").onclick=async()=>{await queue.retry();render()};$("publish").onclick=openPreview
window.addEventListener("beforeunload",event=>{if(queue?.dirty()){event.preventDefault();event.returnValue=""}})
try{
  host=connectHost();host.onReady?.(context=>{applyHostReady(context,document.documentElement);selectContext(context.directory)});host.onDirectory?.(selectContext)
  snapshot=await call("GET","/workbench");queue=createDraftQueue(snapshot,body=>call("PATCH","/workbench/draft",body),stateChanged)
  try{const old=JSON.parse(localStorage.getItem(operationStorageKey)||"null");if(old&&/^[a-zA-Z0-9_-]+$/.test(old.operationId)){operation=old;banner("上次发布结果待查询",[["查询状态",queryOperation]])}}catch{}
  render();refreshCatalog();setInterval(()=>refreshCatalog(),15000)
}catch(e){error(e);$("status").textContent="未连接"}
