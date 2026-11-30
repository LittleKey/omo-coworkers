import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as model from '../openchamber/panel/model.js'
import * as fields from '../openchamber/panel/fields.js'
import {createDiagnostics} from '../openchamber/panel/diagnostics.js'
const native='// keep comment\n{"agents":{"designer":{"model":"p/a/b","skills":[]}},"custom":{"x":1},}'
const snapshot=()=>({apiVersion:5,revision:1,draft:{text:native,hash:'draft'},settings:{allowGlobalWrites:true,claudeGuardEnabled:false},defaults:{text:'{}',hash:'default'},capabilities:{publish:true},legacyAvailable:true})
const receipt=(body,revision=2)=>({ok:true,revision,draft:{text:body.text,hash:'saved'},settings:body.settings})
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}}
const queue=(send)=>{const timers=[];return {q:model.createDraftQueue(snapshot(),send,()=>{},fn=>{timers.push(fn)},()=>{}),timers}}
test('JSONC reference parsing preserves strings, rejects incomplete/legacy/unsafe/oversize input',()=>{
  assert.equal(model.parseNative(native).agents.designer.model,'p/a/b')
  assert.equal(model.parseNative('{"x":"https://a/*b*/,]",/* comment */}').x,'https://a/*b*/,]')
  for(const text of ['{','[]','{"format":"omo-workbench"}','{"roles":{},"settings":{}}','{"__proto__":{}}','{"a":"'+ '中'.repeat(17000)+'"}'])assert.throws(()=>model.parseNative(text))
})
test('300ms raw-text saves retain comments/unknown fields and later edits; replay uses sent text',async()=>{
  const pending=deferred(),calls=[];const {q}=queue(b=>{calls.push(b);return calls.length===1?pending.promise:Promise.resolve(receipt(b,3))})
  const first=native+'\n';q.editText(first);const save=q.flush();await Promise.resolve();q.editText('{"later":true}')
  pending.resolve({ok:true,revision:2,replayed:true});await save
  assert.equal(q.state.saved.text,first);assert.equal(q.state.memory.text,'{"later":true}')
  await q.flush();assert.equal(calls[1].expectedRevision,2);assert.notEqual(calls[0].mutationId,calls[1].mutationId)
  assert.equal(q.dirty(),false)
  const delays=[];model.createDraftQueue(snapshot(),()=>{},()=>{},(fn,ms)=>delays.push(ms),()=>{}).editText('{}');assert.deepEqual(delays,[300])
})
test('save failure retries identical mutation; stale conflict never silently replaces local text',async()=>{
  const calls=[];const {q}=queue(async b=>{calls.push(b);if(calls.length===1)throw Error('lost');return receipt(b)})
  q.editText('{}');await q.flush();q.editText('{"late":1}');await q.retry()
  assert.deepEqual(calls[0],calls[1]);assert.equal(q.state.memory.text,'{"late":1}')
  const c=queue(async()=>{throw Object.assign(Error(),{code:'STALE_REVISION'})}).q;c.editText('{}');await c.flush();await c.retry();assert.equal(c.state.phase,'conflict');assert.equal(c.state.memory.text,'{}')
})
test('reset/import serialize behind saves, retain late edits/settings and retry same external mutation',async()=>{
  const save=deferred(),replace=deferred(),calls=[];const {q}=queue(()=>save.promise)
  q.editText('{}');const saving=q.flush();await Promise.resolve()
  const replacing=q.replace(b=>{calls.push(b);return replace.promise},()=>{});save.resolve(receipt({text:'{}',settings:snapshot().settings}));await saving
  await Promise.resolve();await Promise.resolve();q.editText('{"late":true}');replace.resolve(receipt({text:'{"reset":true}',settings:snapshot().settings},3));await replacing
  assert.equal(calls[0].expectedRevision,2);assert.equal(q.state.saved.text,'{"reset":true}');assert.equal(q.state.memory.text,'{"late":true}');assert.equal(q.state.memory.settings.allowGlobalWrites,true)
  const r=queue(async b=>receipt(b)).q;const ids=[];await r.replace(async b=>{ids.push(b.mutationId);if(ids.length===1)throw Error();return receipt({text:'{}',settings:snapshot().settings})},()=>{});assert.equal(r.state.phase,'failed');await r.retry();assert.equal(ids[0],ids[1]);assert.equal(r.state.memory.text,'{}')
})
class Element{
  constructor(tag='div'){this.tagName=tag;this.children=[];this.dataset={};this.attributes={};this.listeners={};this.value='';this.hidden=false;this.disabled=false}
  append(...x){this.children.push(...x)} replaceChildren(...x){this.children=x} setAttribute(k,v){this.attributes[k]=v} addEventListener(k,fn){this.listeners[k]=fn} focus(){this.focused=true} showModal(){this.open=true} close(){this.open=false;this.listeners.close?.()}
}
const descendants=n=>[n,...n.children.flatMap(c=>typeof c==='object'?descendants(c):[])]
const content=n=>descendants(n).flatMap(x=>[x.textContent,...x.children.filter(c=>typeof c==='string')]).filter(Boolean).join('\n')
async function harness(options={}){
  const html=await readFile(new URL('../openchamber/panel/index.html',import.meta.url),'utf8'),elements=Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],new Element()]))
  const document={documentElement:new Element(),activeElement:new Element(),createElement:t=>new Element(t),createTextNode:t=>t,getElementById:id=>elements[id]||Object.values(elements).flatMap(descendants).find(n=>n.id===id)}
  const calls=[],timers=[],events={},storage=options.storage??new Map();let directoryListener
  const host={onReady:fn=>fn({directory:'/fixture/project'}),onDirectory:fn=>directoryListener=fn,serviceRequest:async input=>{
    calls.push(input);const body=input.body?JSON.parse(input.body):undefined;let data
    if(input.path==='/workbench')data={ok:true,...(options.initial??snapshot())}
    else if(input.path==='/workbench/draft')data=options.patchReply?await options.patchReply(body):receipt(body)
    else if(input.path==='/workbench/reset-defaults'||input.path==='/workbench/import-native')data=input.path==='/workbench/import-native'&&options.importReply?await options.importReply(body):receipt({text:'{}',settings:snapshot().settings})
    else if(input.path==='/workbench/preview')data=options.previewReply??{ok:true,previewId:'preview',revision:1,diffDigest:'digest',candidateHash:'draft',expiresAt:Date.now()+60000,changes:[{keys:['custom','x'],kind:'deleted',before:1,after:null}],requiredConfirmations:['wholeFileOverwrite','nativeCandidateRoot','guardChange'],writeTarget:{targetId:'target',path:'/fixture/omo.json'},assets:[{path:'guard.json',hash:'guard'}],blockers:[]}
    else if(input.path==='/workbench/operations'){if(!options.operationReply)throw Error('lost');data=options.operationReply(body)}
    else if(input.path.startsWith('/workbench/operations/'))data=options.queryReply?options.queryReply(input):{ok:true,operation:{operationId:input.path.split('/').at(-1),state:'applied'}}
    else {const directory=body?.directory??new URLSearchParams(input.path.split('?')[1]).get('directory');data=options.catalogReply?await options.catalogReply(input,directory):{ok:true,status:'live',models:[{providerID:'p',id:'a/b'}],catalogContext:{requestedDirectory:directory}}}
    return {status:data.ok===false?409:200,body:JSON.stringify(data)}
  }}
  const deps={...model,createDraftQueue:(s,send,onChange)=>model.createDraftQueue(s,send,onChange,fn=>{timers.push(fn)},()=>{}),connectHost:()=>host,applyHostReady:()=>{},createDiagnostics,document,window:{addEventListener:(n,fn)=>events[n]=fn},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},setInterval:()=>{},setTimeout:fn=>timers.push(fn),clearTimeout:()=>{}}
  Object.assign(deps,fields)
  const source=(await readFile(new URL('../openchamber/panel/app.js',import.meta.url),'utf8')).replace(/^import .*$/gm,'')
  await new (Object.getPrototypeOf(async function(){}).constructor)(...Object.keys(deps),source)(...Object.values(deps));await Promise.resolve()
  return {elements,document,calls,timers,events,storage,emitDirectory:d=>directoryListener(d),find:(root,label)=>descendants(elements[root]).find(n=>n.tagName==='button'&&n.textContent===label)}
}
test('actual handlers retain invalid raw input through navigation/export/unload with typed roles',async()=>{
  const a=await harness();assert.equal(descendants(a.elements.detail).find(n=>n.dataset.path==='["agents","designer","model"]').value,'p/a/b')
  a.elements['tab-settings'].onclick();let text=a.document.getElementById('native-text');text.value='{"secret":';text.oninput();a.elements['tab-roles'].onclick();a.elements['tab-settings'].onclick();assert.equal(a.document.getElementById('native-text').value,'{"secret":')
  let warned=false;a.events.beforeunload({preventDefault(){warned=true}});assert.equal(warned,true)
  a.find('settings-view','导出草稿原文').onclick();assert.equal(a.elements['data-text'].textContent,'{"secret":');assert.equal(a.calls.some(c=>c.method==='PATCH'),false)
  assert.doesNotMatch(content(a.elements['settings-view']),/默认有更新/)
})
test('actual native defaults expose both acpAgents typed fields with native paths',async()=>{
  const text=await readFile(new URL('../openchamber/native-config/defaults/oh-my-opencode-slim.json',import.meta.url),'utf8')
  const a=await harness({initial:{...snapshot(),draft:{text,hash:'actual-default'},defaults:{text,hash:'actual-default'}}})
  for(const id of ['claude','antigravity']){
    const entry=a.find('list',id);assert.ok(entry,`${id} appears in native role list`);entry.onclick()
    assert.ok(content(a.elements.detail).includes(JSON.stringify(['acpAgents',id])))
    assert.match(content(a.elements.detail),/ACP 内部模型/)
    assert.equal(descendants(a.elements.detail).some(n=>n.dataset.path?.startsWith('["acpAgents"')),true)
  }
  a.elements['tab-settings'].onclick();assert.equal(a.document.getElementById('native-text').value,text)
  assert.equal(a.calls.some(c=>c.method==='PATCH'),false)
})
test('actual raw editor autosaves text only and import rejects old facade; reset needs explicit confirmation',async()=>{
  const a=await harness();a.elements['tab-settings'].onclick();const text=a.document.getElementById('native-text');text.value=native+'\n';text.oninput();await a.timers.splice(0).at(-1)()
  const body=JSON.parse(a.calls.find(c=>c.method==='PATCH').body);assert.equal(body.text,native+'\n');assert.equal(body.draft,undefined)
  a.elements['import-text'].value='{"format":"omo-workbench"}';a.elements['import-confirm'].onclick();assert.match(a.elements['import-error'].textContent,/旧版/)
  a.find('settings-view','重置为内置默认').onclick();assert.equal(a.calls.some(c=>c.path==='/workbench/reset-defaults'),false);await a.elements['data-confirm'].onclick();assert.equal(a.calls.filter(c=>c.path==='/workbench/reset-defaults').length,1)
})
test('full-file preview shows deletions/assets, pins text and requires overwrite consent; unknown outcome only queries',async()=>{
  const a=await harness();await a.elements.publish.onclick();assert.match(content(a.elements.diffs),/删除.*custom/);assert.match(content(a.elements.risk),/guard.json/)
  assert.equal(a.elements.confirm.disabled,true);assert.equal(a.calls.some(c=>c.path==='/workbench/operations'),false)
  a.elements['tab-settings'].onclick();const editor=a.document.getElementById('native-text');editor.value='{"new":1}';editor.oninput();a.find('risk','查看本次固定原文').onclick();assert.equal(a.elements['data-text'].textContent,native)
  for(const input of descendants(a.elements.risk).filter(n=>n.tagName==='input')){assert.equal(input.checked,false);input.checked=true;input.onchange()}
  await a.elements.confirm.onclick();assert.equal(a.storage.size,1);assert.equal(a.calls.filter(c=>c.path==='/workbench/operations').length,1)
  const second=await harness({storage:a.storage});await second.find('banner','查询状态').onclick();assert.equal(second.storage.size,0);assert.equal(second.calls.some(c=>c.path==='/workbench/operations'),false);assert.match(content(second.elements.banner),/待手动重载/)
})
test('only proven pre-WAL refusal clears recovery; unconfirmed query keeps handle',async()=>{
  const a=await harness({operationReply:()=>({ok:false,error:{code:'STALE_REVISION',disposition:{operationStarted:false}}})});await a.elements.publish.onclick();for(const i of descendants(a.elements.risk).filter(n=>n.tagName==='input')){i.checked=true;i.onchange()}await a.elements.confirm.onclick();assert.equal(a.storage.size,0)
  const storage=new Map([['omo-workbench-pending-operation-v5',JSON.stringify({operationId:'lost-id'})]]);const b=await harness({storage,queryReply:()=>({ok:false,error:{code:'NOT_FOUND'}})});await b.find('banner','查询状态').onclick();assert.equal(storage.size,1);assert.equal(b.elements.publish.disabled,true)
})
test('invalid JSON plus OFF persists together, survives restart and invalid preview never writes',async()=>{
  const a=await harness();a.elements['tab-settings'].onclick();const text=a.document.getElementById('native-text');text.value='{"unfinished":';text.oninput()
  const toggle=descendants(a.elements['settings-view']).find(n=>n.tagName==='label'&&n.children.includes('允许写入全局配置')).children[0];toggle.checked=false;toggle.onchange()
  await a.timers.splice(0).at(-1)();const wire=a.calls.find(c=>c.method==='PATCH');assert.equal(typeof wire.body,'string');const body=JSON.parse(wire.body);assert.equal(body.text,'{"unfinished":');assert.equal(body.settings.allowGlobalWrites,false)
  const b=await harness({initial:{...snapshot(),draft:{text:body.text,hash:'invalid'},settings:body.settings},previewReply:{ok:false,error:{code:'INVALID_CONFIG'}}});b.elements['tab-settings'].onclick();assert.equal(b.document.getElementById('native-text').value,body.text);assert.match(content(b.elements.list),/没有可直接展示/)
  await b.elements.publish.onclick();assert.equal(b.calls.some(c=>c.path==='/workbench/operations'),false);assert.equal(b.storage.size,0);assert.match(content(b.elements.banner),/INVALID_CONFIG/)
})
test('catalog refresh stays request-scoped and cannot change raw model references',async()=>{
  const pending=deferred();const a=await harness({catalogReply:async(input,d)=>d==='/A'?pending.promise:{ok:true,status:'live',models:[{providerID:'p',id:d}],catalogContext:{requestedDirectory:d}}})
  const first=a.emitDirectory('/A');await a.emitDirectory('/B');pending.resolve({ok:true,status:'live',models:[{providerID:'bad',id:'A'}],catalogContext:{requestedDirectory:'/A'}});await first
  assert.doesNotMatch(content(a.elements.options),/bad\/A/);await a.elements.refresh.onclick();assert.ok(a.calls.some(c=>c.path==='/models?directory=%2FB&refresh=true'));assert.equal(a.calls.some(c=>c.method==='PATCH'),false)
})
