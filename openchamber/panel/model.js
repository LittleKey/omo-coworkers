import { browserId } from './id.js'
export const VERSION = "9.4.0"
const routes=new Set(["GET /workbench","GET /models","POST /workbench/context","PATCH /workbench/draft","POST /workbench/import-native","POST /workbench/reset-defaults","POST /workbench/adopt-layers","POST /workbench/preview","POST /workbench/operations"])
function catalogRoute(method,path){
  if(method!=="GET"||!path.startsWith("/models?")||path.includes("#"))return false
  try{const raw=path.slice(8),p=new URLSearchParams(raw);for(const part of raw.split("&"))decodeURIComponent(part)
    if([...p.keys()].some(k=>!["directory","refresh"].includes(k))||p.getAll("directory").length>1||p.getAll("refresh").length>1)return false
    const d=p.get("directory");return (!p.has("refresh")||p.get("refresh")==="true")&&(!p.has("directory")||(d.startsWith("/")&&d.length<=4096&&!/[\u0000-\u001f\u007f]/u.test(d)))
  }catch{return false}
}
export const catalogPath=(directory,refresh=false)=>`/models${directory?`?directory=${encodeURIComponent(directory)}${refresh?"&refresh=true":""}`:refresh?"?refresh=true":""}`
export async function request(host,method,path,body){
  if(!routes.has(`${method} ${path}`)&&!catalogRoute(method,path)&&!(method==="GET"&&/^\/workbench\/operations\/[a-zA-Z0-9_-]+$/.test(path)))throw new Error("INVALID_ROUTE")
  const serializedBody=body===undefined?undefined:JSON.stringify(body)
  if(serializedBody!==undefined&&new TextEncoder().encode(serializedBody).length>63000)throw new Error("请求过大")
  const result=await host.serviceRequest({method,path,...(serializedBody===undefined?{}:{body:serializedBody})})
  let data;try{data=typeof result.body==="string"?JSON.parse(result.body):result.body}catch{}
  if(result.status<200||result.status>=300||!data?.ok){
    const error=new Error(data?.error?.reason||"无法读取本地服务")
    Object.assign(error,{code:data?.error?.code||"SERVICE_UNAVAILABLE",nextAction:data?.error?.nextAction||"请检查扩展服务授权后重试。"})
    for(const key of ["field","resource"])if(typeof data?.error?.[key]==="string")error[key]=data.error[key]
    if(method==="POST"&&path==="/workbench/operations"&&result.status>=400&&result.status<500&&data?.error?.disposition?.operationStarted===false)error.disposition={operationStarted:false}
    throw error
  }
  return data
}
export const clone=value=>structuredClone(value)
export const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
export const modelId=model=>`${model.providerID}/${model.id}`
export const usablePreview=p=>Boolean(p?.previewId&&Number(p.expiresAt)>Date.now())

// Syntax-only JSONC view. The original bytes are always saved/exported, never this parsed view.
export function parseNative(text){
  if(typeof text!=="string"||new TextEncoder().encode(text).length>50000)throw new Error("原生配置不得超过 50 KB")
  let clean="",string=false,escape=false
  for(let i=0;i<text.length;i++){
    const c=text[i],next=text[i+1]
    if(string){clean+=c;if(escape)escape=false;else if(c==="\\")escape=true;else if(c==='"')string=false;continue}
    if(c==='"'){string=true;clean+=c;continue}
    if(c==="/"&&next==="/"){while(i<text.length&&text[i]!=="\n")i++;clean+="\n";continue}
    if(c==="/"&&next==="*"){i+=2;while(i<text.length&&!(text[i]==="*"&&text[i+1]==="/"))i++;if(i>=text.length)throw new Error("JSONC 注释未结束");i++;clean+=" ";continue}
    clean+=c
  }
  let json="";string=false;escape=false
  for(let i=0;i<clean.length;i++){
    const c=clean[i]
    if(string){json+=c;if(escape)escape=false;else if(c==="\\")escape=true;else if(c==='"')string=false;continue}
    if(c==='"')string=true
    if(c===","){let j=i+1;while(/\s/.test(clean[j]||"x"))j++;if(clean[j]==="]"||clean[j]==="}")continue}
    json+=c
  }
  let value;try{value=JSON.parse(json)}catch{throw new Error("JSON / JSONC 语法未完成；可保存私有草稿，发布前需修正")}
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("原生配置必须是 JSON 对象")
  if(value.format==="omo-workbench"||Object.hasOwn(value,"roles")&&Object.hasOwn(value,"settings"))throw new Error("旧版工作台草稿不能作为原生配置导入；请使用 OMO 原生 JSON / JSONC")
  const unsafe=v=>v&&typeof v==="object"&&Object.entries(v).some(([k,x])=>["__proto__","prototype","constructor"].includes(k)||unsafe(x))
  if(unsafe(value))throw new Error("配置包含不安全的对象键")
  return value
}
const fromSnapshot=s=>({text:s.draft.text,settings:clone(s.settings)})
export function createDraftQueue(snapshot,send,onChange=()=>{},schedule=setTimeout,cancel=clearTimeout){
  if(snapshot.apiVersion!==5||typeof snapshot.draft?.text!=="string"||!snapshot.settings)throw new Error("需要原生工作台 API v5")
  const state={memory:fromSnapshot(snapshot),saved:fromSnapshot(snapshot),revision:snapshot.revision,hash:snapshot.draft.hash,layers:clone(snapshot.layers),phase:"saved",invalid:""}
  let timer,inflight=null,retry=null,external=null
  const dirty=()=>!equal(state.memory,state.saved)
  function validate(){try{parseNative(state.memory.text);state.invalid=""}catch(e){state.invalid=e.message}}
  const tooLarge=()=>new TextEncoder().encode(state.memory.text).length>50000
  function changed(){cancel(timer);validate();if(inflight||["failed","conflict"].includes(state.phase)){onChange();return}state.phase=tooLarge()?"invalid":dirty()?"waiting":"saved";if(state.phase==="waiting")timer=schedule(flush,300);onChange()}
  const layerToken=()=>state.layers?.revision?{layerRevision:state.layers.revision}:{}
  function receipt(result,sent){state.saved=clone(result.replayed?sent:{text:result.draft.text,settings:result.settings});state.revision=result.revision;state.hash=result.draft?.hash??null;if(result.layers)state.layers=clone(result.layers)}
  function failure(e){state.error=e;state.phase=["STALE_REVISION","LAYER_REVISION_STALE"].includes(e.code)?"conflict":"failed"}
  function flush(){
    if(inflight)return inflight
    if(external||(tooLarge()&&!retry)||["failed","conflict"].includes(state.phase)||(!retry&&!dirty()))return Promise.resolve()
    cancel(timer)
    const body=retry??{expectedRevision:state.revision,mutationId:browserId(),...layerToken(),...clone(state.memory)}
    state.phase="saving"
    inflight=Promise.resolve().then(()=>send(body)).then(result=>{receipt(result,{text:body.text,settings:body.settings});retry=null;state.phase="saved"},e=>{retry=body;failure(e)}).finally(()=>{inflight=null;onChange();if(state.phase==="saved")changed()})
    onChange();return inflight
  }
  async function replace(sendReplace,readLatest){
    if(external||["failed","conflict"].includes(state.phase))throw new Error("请先处理草稿保存状态")
    const before=clone(state.memory)
    if(inflight)await inflight
    if(["failed","conflict"].includes(state.phase))throw new Error("请先处理草稿保存状态")
    // Flush the accepted text/settings first; edits made while awaiting stay in memory.
    if(!tooLarge()&&dirty())await flush()
    if(["failed","conflict"].includes(state.phase))throw new Error("请先处理草稿保存状态")
    cancel(timer)
    external={body:{expectedRevision:state.revision,mutationId:browserId(),confirm:true,...layerToken()},before,sendReplace,readLatest}
    return runReplace()
  }
  function runReplace(){
    const work=external;state.phase="saving"
    inflight=Promise.resolve().then(()=>work.sendReplace(work.body)).then(async result=>{
      if(result.replayed){const latest=await work.readLatest();if(latest.revision!==result.revision)throw Object.assign(new Error("草稿已更新"),{code:"STALE_REVISION"});result=latest}
      if(state.memory.text===work.before.text)state.memory.text=result.draft.text
      for(const key of ["allowGlobalWrites","claudeGuardEnabled","vibeguardEnabled","staleReasoningEnabled"])if(state.memory.settings[key]===work.before.settings[key])state.memory.settings[key]=result.settings[key]
      receipt(result);external=null;state.phase="saved"
    }).catch(failure).finally(()=>{inflight=null;onChange();if(state.phase==="saved")changed()})
    onChange();return inflight
  }
  validate()
  return {state,dirty,changed,flush,replace,
    editText(text){state.memory.text=text;changed()},editSetting(key,value){if(!["allowGlobalWrites","claudeGuardEnabled","vibeguardEnabled","staleReasoningEnabled"].includes(key))throw new Error("INVALID_SETTING");state.memory.settings[key]=value;changed()},
    retry(){if(state.phase!=="failed")return Promise.resolve();if(external)return runReplace();state.phase="waiting";return flush()},
     acceptLatest(next){if(inflight)throw new Error("正在保存");cancel(timer);retry=null;external=null;state.memory=fromSnapshot(next);state.saved=fromSnapshot(next);state.revision=next.revision;state.hash=next.draft.hash;state.layers=clone(next.layers);state.phase="saved";changed()}}
}
