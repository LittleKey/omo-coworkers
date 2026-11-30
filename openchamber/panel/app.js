import { connectHost } from "./vendor/host.js"
import { applyHostReady } from "./vendor/theme.js"
import { request, clone, parseNative, modelId, createDraftQueue, usablePreview, catalogPath } from "./model.js"
import { createDiagnostics } from "./diagnostics.js"
import { fieldValue, editField, typedValue } from "./fields.js"
const $=id=>document.getElementById(id)
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
const button=(text,fn,cls)=>{const b=el("button",text,cls);b.type="button";b.onclick=fn;return b}
const note=text=>el("small",text)
const check=(text,value,fn)=>{const l=el("label",undefined,"check"),i=el("input");i.type="checkbox";i.checked=value;i.onchange=()=>fn(i.checked);l.append(i,document.createTextNode(text));return l}
const trace=createDiagnostics()
let host,snapshot,queue,tab="roles",selected=null,preview=null,previewText="",operation=null,operationBusy=false,previewBusy=false,actionBusy=false,logs=false,logTimer
let catalog={models:[],status:"waiting"},catalogEpoch=0,contextEpoch=0,contextDirectory,refreshing=false
const operationStorageKey="omo-workbench-pending-operation-v5"
const fieldDrafts=new Map()
const suggestionLists=[]
let detailSession=null
let fieldSequence=0
const memory=()=>queue.state.memory
const call=(method,path,body)=>request({serviceRequest:input=>logs?trace.serviceRequest(host,input):host.serviceRequest(input)},method,path,body)
function banner(text,actions=[]){const b=$("banner");b.replaceChildren();b.hidden=!text;if(text)b.append(document.createTextNode(text));for(const [label,fn]of actions)b.append(button(label,fn))}
// Server codes only: neither raw parser errors nor draft values enter diagnostics or error banners.
function error(e){const messages={UNSUPPORTED_PRESET_IMPORT:"当前预设含 marketplace 激活，暂不能转换为平铺草稿；现有草稿未更改。",EMPTY_AGENT_PRESET:"没有可发布的角色，请添加至少一个角色后重新预览；私有草稿已保留。",SOURCE_PRESET_UNSUPPORTED:"维护源包含 preset / presets；请在高级原文中整理为独立配置后重新预览。不会自动转换。",ROOT_AGENT_OVERRIDES:"全局根 agents 与受管 preset 存在冲突，根配置保持原样；请人工核对后重新预览。",INVALID_NATIVE_TARGET:"目标或合成后的配置无效；请人工核对目标配置，未执行自动修复。",STALE_PREVIEW:"预览已过期或发布格式已更新；请重新预览。旧操作只能查询结果。"};banner(`未完成 · ${/^[A-Z_]+$/.test(e?.code||"")?e.code:"REQUEST_FAILED"}。${messages[e?.code]||""}本页输入已保留。`)}
function openDialog(id){const d=$(id);d.returnFocus=document.activeElement;d.showModal()}
for(const id of ["picker","review","data-dialog","import-dialog"])$(id).addEventListener("close",()=>{$(id).returnFocus?.focus();renderFooter()})
function showData(title,text,confirm){$("data-title").textContent=title;$("data-text").textContent=text;$("data-confirm").hidden=!confirm;$("data-confirm").onclick=()=>{$("data-dialog").close();return confirm?.()};openDialog("data-dialog")}
function exportText(){showData("原生草稿原文 · 可复制保存",memory().text)}
const busy=()=>operationBusy||Boolean(operation)||previewBusy||actionBusy
function stateChanged(){
  renderFooter();renderList()
  if(["conflict","failed"].includes(queue.state.phase))banner(queue.state.phase==="conflict"?"草稿已被其他页面更新；本页输入仍保留。请先导出，再明确选择读取最新。":queue.state.error?.code==="UNSUPPORTED_PRESET_IMPORT"?"未完成 · UNSUPPORTED_PRESET_IMPORT。当前预设含 marketplace 激活，暂不能转换为平铺草稿；现有草稿未更改。":"保存未完成；本页输入仍保留。可重试同一请求；如需放弃此请求，请先导出再读取最新草稿。",[["导出本页原文",exportText],["放弃本页并读取最新",()=>showData("读取最新草稿","替换本页原文，不覆盖服务器。未完成的字段输入仍保留，可在设置中逐项取消；导出原文不包含这些未完成字段。",async()=>{try{const next=await call("GET","/workbench");queue.acceptLatest(next);snapshot=next;banner("");render()}catch(e){error(e)}})]])
}
function parsed(){try{return parseNative(memory().text)}catch{return null}}
function roleEntries(){
  const doc=parsed();if(!doc)return []
  const roles=["agents","acpAgents"].flatMap(root=>doc[root]&&typeof doc[root]==="object"&&!Array.isArray(doc[root])?Object.entries(doc[root]).filter(([,r])=>r&&typeof r==="object"&&!Array.isArray(r)).map(([id,r])=>({id,root,r,path:[root,id],key:JSON.stringify([root,id])})):[])
  if(doc.council&&typeof doc.council==="object")roles.push({id:"Council",root:"council",r:doc.council,path:["council"],key:'["council"]'})
  return roles
}
function fieldRows(parent,value,path){
  const row=el("div",undefined,"field-row"),key=JSON.stringify(path),name=String(path.at(-1)),label=el("label",name);parent.append(row);row.append(label)
  // Every live row shares the last text committed by this detail. Local scalar
  // edits advance it without rebuilding controls; raw replacements and detached
  // callbacks cannot advance it, even when the old path still happens to exist.
  const session=detailSession
  const assertCurrent=()=>{if(session!==detailSession||session.text!==memory().text)throw Error("原字段已改变或控件已过期；请重新打开角色后操作")}
  const commit=text=>{session.text=text;queue.editText(text)}
  const id=`field-${++fieldSequence}`;label.setAttribute("for",id)
  if(value!==null&&typeof value==="object"){
    const nested=el("div",undefined,"field-nested");row.append(nested)
    for(const [k,v]of Object.entries(value))fieldRows(nested,v,[...path,Array.isArray(value)?Number(k):k])
    if(!Object.keys(value).length)row.append(note(Array.isArray(value)?"空列表 []":"空对象 {}"))
    const nameInput=el("input");nameInput.placeholder="新字段名";nameInput.setAttribute("aria-label",`${name} 新字段名`)
    const type=el("select");type.setAttribute("aria-label",`${name} 新字段类型`);for(const t of ["string","number","boolean","object","array"]){const option=el("option",t);option.value=t;type.append(option)}type.value="string"
    if(!Array.isArray(value))row.append(nameInput);row.append(type,button(Array.isArray(value)?"添加项目":"添加字段",()=>{
      try{assertCurrent()}catch(e){banner(e.message);return}
      const k=Array.isArray(value)?fieldValue(parsed(),path)?.length:nameInput.value
      if(k===""||k===undefined||(!Array.isArray(value)&&Object.hasOwn(fieldValue(parsed(),path)||{},k)))return
      if(path[0]==="acpAgents"&&path.length===2&&k==="requestedVariant"){banner("ACP 不支持 requestedVariant；请使用外部代理自己的设置。");return}
      try{commit(editField(memory().text,[...path,k],({string:"",number:0,boolean:false,object:{},array:[]})[type.value]));renderDetail()}catch(e){banner(e.message)}
    }))
  }else{
    const type=typeof value,control=el(type==="string"&&(value.length>100||/prompt|routing/i.test(name))?"textarea":"input");control.id=id;control.dataset.path=key
    const pending=fieldDrafts.get(key);let renderedBase=JSON.stringify(value);control.type=type==="boolean"?"checkbox":"text";if(type==="number")control.inputMode="decimal"
    control.value=pending?.raw??(value===null?"null":String(value));control.checked=Boolean(value)
    if(value===null){control.readOnly=true;row.append(note("null · 如需改变类型，可移除后添加"))}
    if(path[0]==="acpAgents"&&path.length===3&&name==="requestedVariant"){control.readOnly=true;row.append(note("此字段不受 ACP 支持；保留原值，不生成新值"))}
    const hint=note(pending?.error||"");hint.setAttribute("role","status");control.setAttribute("aria-invalid",String(Boolean(pending)))
    const apply=()=>{
      const raw=type==="boolean"?control.checked:control.value,old=fieldDrafts.get(key),base=old?old.base:renderedBase
      try{
        assertCurrent()
        if(base!==JSON.stringify(fieldValue(parsed(),path)))throw Error("原字段已改变；请取消此输入后重新编辑")
        const next=type==="boolean"?raw:typedValue(raw,type)
        const text=editField(memory().text,path,next);fieldDrafts.delete(key);renderedBase=JSON.stringify(next);hint.textContent="";control.setAttribute("aria-invalid","false");commit(text);refreshSuggestions()
      }catch(e){fieldDrafts.set(key,{raw,base,error:e.message});hint.textContent=e.message;control.setAttribute("aria-invalid","true");renderFooter()}
    }
    if(type==="boolean")control.onchange=apply;else if(!control.readOnly)control.oninput=apply
    row.append(control,hint,button("取消未完成输入",()=>{if(session!==detailSession)return;fieldDrafts.delete(key);renderDetail();renderFooter()}))
    if(["model","wrapperModel","variant"].includes(name)){
      const list=el("datalist");list.id=`${id}-suggestions`;list.dataset.suggestions=name;list.dataset.parent=JSON.stringify(path.slice(0,-1));control.setAttribute("list",list.id);row.append(list)
      suggestionLists.push({list,name,path:path.slice(0,-1)});fillSuggestions(list,name,path.slice(0,-1))
    }
  }
  if(path.length>1)row.append(button("移除字段",()=>{
    if(fieldDrafts.size){banner("请先修正或取消未完成的字段输入。");return}
    try{assertCurrent();commit(editField(memory().text,path,null,{remove:true}));renderDetail()}catch(e){banner(e.message)}
  }))
}
function fillSuggestions(list,name,path){
  list.replaceChildren();const role=fieldValue(parsed(),path),model=role?.model??role?.wrapperModel
  const values=name==="variant"?(catalog.models||[]).find(m=>modelId(m)===model)?.variants||[]:(catalog.models||[]).map(modelId)
  for(const value of values){if(typeof value!=="string")continue;const option=el("option");option.value=value;list.append(option)}
}
function refreshSuggestions(){for(const {list,name,path}of suggestionLists)fillSuggestions(list,name,path)}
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
  detailSession={text:memory().text}
  suggestionLists.length=0
  const box=$("detail");box.replaceChildren();box.append(button("‹ 角色",()=>{$("app").dataset.open="false";$("role-search").focus()},"back"))
  const item=roleEntries().find(x=>x.key===selected),title=el("h1",item?.id||"原生角色配置");title.id="role-title";title.tabIndex=-1;box.append(title)
  box.append(note("按字段编辑私有草稿。模型与 variant 可自由手填，目录仅提供补全；移除字段与空值不同。新增或移除字段会格式化所在对象，其他原文保持不变。"))
  if(item){box.append(note(`原生路径：${JSON.stringify(item.path)}`));fieldRows(box,item.r,item.path)
    if(item.root==="acpAgents")box.append(note("ACP 内部模型由外部代理决定；requestedVariant 不作为原生配置生成。"))}
  box.append(button("编辑完整原生配置",editNative),button("查看模型目录",()=>{$("search").value="";renderOptions();openDialog("picker")}))
  if(!item)box.append(note("原文尚未完成或没有角色；请进入高级原文修正，现有输入不会清空。"))
}
function group(title){const g=el("section");g.append(el("h2",title));$("settings-view").append(g);return g}
function confirmReplace(route,title){
  if(busy()||["failed","conflict"].includes(queue.state.phase))return
  showData(title,"将替换插件私有草稿原文；写入开关与守卫设置保留，不发布。未完成的字段输入仍留在本页，可在设置中逐项取消；导出原文不包含这些字段。已开始的保存会先完成，确认之后的新编辑仍保留。",async()=>{
    if(busy())return
    actionBusy=true;renderFooter()
    try{await queue.replace(body=>call("POST",route,body),()=>call("GET","/workbench"));render()}catch(e){error(e)}finally{actionBusy=false;renderFooter()}
  })
}
function renderSettings(){
  if(!queue)return
  $("settings-view").replaceChildren()
  let g=group("高级原文 · JSON / JSONC")
  if(fieldDrafts.size){g.append(note("未完成字段仅保留在本页，发布已暂停；修正或明确取消后继续。"));for(const [path,draft]of fieldDrafts){g.append(note(`${path}：${draft.raw}`),button(`取消 ${path}`,()=>{fieldDrafts.delete(path);render()}))}}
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
  g.append(check("允许写入全局配置",memory().settings.allowGlobalWrites,v=>queue.editSetting("allowGlobalWrites",v)),check("claudeGuard · 独立守卫设置",memory().settings.claudeGuardEnabled,v=>queue.editSetting("claudeGuardEnabled",v)),note("发布将角色配置写入受管 preset，并切换全局 preset 指向；增量更新所列字段，保留其他全局配置。请核对预览。"),note("守卫等资源另行写入，不与原生文件构成原子整体。写入后待手动重载；SDK 无公开重载接口，运行实例是否采用此目录未确认。"))
  g=group("诊断")
  g.append(check("本页诊断元数据 · 30 分钟",logs,v=>{logs=v;clearTimeout(logTimer);if(v)logTimer=setTimeout(()=>{logs=false;renderSettings()},1800000)}),note("默认关闭，仅内存；不记录配置文本、差异值、凭据或原始错误。"),button("导出诊断",()=>showData("诊断元数据",trace.export())))
}
function renderFooter(){
  if(!queue)return
  const s=queue.state;$("status").textContent=fieldDrafts.size?"字段输入未完成 · 本页保留":operationBusy?"发布中…":({waiting:"等待自动保存…",saving:"正在保存…",invalid:"输入未完成 · 已保留",failed:"保存失败 · 可重试",conflict:"草稿冲突 · 已保留"})[s.phase]||"已自动保存"
  $("retry").hidden=s.phase!=="failed"
  $("publish").disabled=fieldDrafts.size>0||queue.dirty()||s.phase!=="saved"||busy()||!snapshot.capabilities.publish
}
function render(){const roles=tab==="roles";$("roles-view").hidden=!roles;$("settings-view").hidden=roles;$("tab-roles").setAttribute("aria-current",roles?"page":"false");$("tab-settings").setAttribute("aria-current",roles?"false":"page");renderList();renderDetail();renderSettings();renderFooter()}
const labels={nativeCandidateRoot:"我确认显示的默认配置目录是本次写入目标",defaultManagedHost:"我确认修改的是扩展服务所在主机的文件",workPaused:"我已暂停其他配置修改",overwriteAuthority:"我授权更新受管 preset 与预览所列字段",userConsent:"我同意本次写入，不将写入视为运行态已生效",guardEnable:"我确认启用全局 claudeGuard 守卫"}
labels.guardChange="我确认独立 claudeGuard 守卫的启用或关闭变更"
labels.managedPresetWrite="我确认更新受管 preset 并切换全局 preset 指向，保留其他全局配置"
async function openPreview(){
  if($("publish").disabled)return
  previewBusy=true;renderFooter();const pinned=queue.state.saved.text
  try{
    preview=await call("POST","/workbench/preview",{revision:queue.state.revision,mode:"publish"});previewText=pinned
    $("diffs").replaceChildren();$("risk").replaceChildren()
    for(const c of preview.changes){const row=el("div",undefined,"diff");row.append(el("strong",`${({added:"新增",changed:"修改",deleted:"删除"})[c.kind]||"变更"} · ${JSON.stringify(c.keys)}`),el("pre",JSON.stringify(c.before),"before"),el("pre","→ "+JSON.stringify(c.after),"after"));$("diffs").append(row)}
    if(!preview.changes.length)$("diffs").append(note("受管配置无差异。"))
    $("risk").append(note(`写入目标：${preview.writeTarget?.path||"不可用"}`),note(`编译候选哈希：${preview.candidateHash}`),button("查看本次固定原文",()=>showData("本次固定草稿原文 · 发布时编译为受管 preset",previewText)))
    for(const asset of preview.assets||[])$("risk").append(note(`独立资源：${asset.path} · ${asset.hash}`))
    for(const blocker of preview.blockers||[])$("risk").append(note(blocker))
    const acknowledgements=new Set(),required=[...new Set(preview.requiredConfirmations||[])]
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
  else{operation=null;clearStoredOperation(id);$("reload").hidden=false;banner("所列配置变更已写入 · 待手动重载。独立资源与运行态另行确认。")}
  renderFooter()
}
async function queryOperation(){if(!operation)return;const id=operation.operationId;try{const r=await call("GET",`/workbench/operations/${id}`);handleOperation(r.operation,id)}catch{if(operation?.operationId===id)banner("结果仍未确认；保留恢复编号，不会自动重试发布",[["查询状态",queryOperation]])}}
async function publish(acknowledgements){
  if(fieldDrafts.size||$("confirm").disabled||!usablePreview(preview)||operation||operationBusy)return
  const body={operationId:crypto.randomUUID(),previewId:preview.previewId,revision:preview.revision,diffDigest:preview.diffDigest,targetId:preview.writeTarget.targetId,confirmations:[...acknowledgements]}
  try{localStorage.setItem(operationStorageKey,JSON.stringify({operationId:body.operationId}))}catch{banner("无法保留发布恢复编号，未发送请求。");return}
  operation={operationId:body.operationId,state:"pending"};operationBusy=true;$("review").close();renderFooter()
  try{const r=await call("POST","/workbench/operations",body);handleOperation(r.operation,body.operationId)}catch(e){if(operation?.operationId!==body.operationId)return;if(e.disposition?.operationStarted===false){operation=null;clearStoredOperation(body.operationId);preview=null;banner("本次未提交发布；本页原文仍保留，请重新预览。")}else banner("发布结果未知；不会自动重试",[["查询状态",queryOperation]])}finally{operationBusy=false;renderFooter()}
}
const catalogLabels={waiting:"等待模型目录",live:"CLI 目录 · 运行时未验证",available:"CLI 目录 · 运行时未验证",stale:"缓存目录 · 可能过期",ambiguous:"目录来源不明确",forbidden:"目录未授权",unbound:"尚未关联目录",unavailable:"目录暂不可用"}
function renderOptions(){
  if(queue)refreshSuggestions()
  $("cache-status").textContent=catalogLabels[catalog.status]||"目录未验证";$("options").replaceChildren()
  const query=($("search").value||"").toLowerCase()
  for(const m of catalog.models||[]){const id=modelId(m);if(!id.toLowerCase().includes(query))continue;$("options").append(button(id,()=>showData("模型目录参考 · 可在角色字段中手填",JSON.stringify({model:id,variants:m.variants||[]},null,2))))}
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
  showData("导入完整原生原文","只替换本页私有草稿原文，保留独立设置，不发布。未完成字段仍留在本页，可在设置中逐项取消。旧版工作台格式不会转换。",()=>{if(busy()){banner("当前操作尚未完成，请稍后重新确认导入。");return}queue.editText(text);$("import-dialog").close();render()})
}
$("retry").onclick=async()=>{await queue.retry();render()};$("publish").onclick=openPreview
window.addEventListener("beforeunload",event=>{if(queue?.dirty()||fieldDrafts.size){event.preventDefault();event.returnValue=""}})
try{
  host=connectHost();host.onReady?.(context=>{applyHostReady(context,document.documentElement);selectContext(context.directory)});host.onDirectory?.(selectContext)
  snapshot=await call("GET","/workbench");queue=createDraftQueue(snapshot,body=>call("PATCH","/workbench/draft",body),stateChanged)
  try{const old=JSON.parse(localStorage.getItem(operationStorageKey)||"null");if(old&&/^[a-zA-Z0-9_-]+$/.test(old.operationId)){operation=old;banner("上次发布结果待查询",[["查询状态",queryOperation]])}}catch{}
  render();refreshCatalog();setInterval(()=>refreshCatalog(),15000)
}catch(e){error(e);$("status").textContent="未连接"}
