import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as model from '../openchamber/panel/model.js'
import * as fields from '../openchamber/panel/fields.js'
import {createDiagnostics} from '../openchamber/panel/diagnostics.js'
const text='// keep header\n{"agents":{"designer":{"model":"custom/a","variant":"manual","temperature":0.5,"enabled":true,"skills":["*","!exclude"],"prompt":"long\\nprompt","unknown":{"keep":1}}},"acpAgents":{"claude":{"wrapperModel":"p/a","env":{"FOO":"bar"}}},"council":{"presets":{"default":{"members":{"neon":{"model":"p/neon","variant":"high"}}}}},"untouched":true}'
const snapshot=()=>({apiVersion:5,revision:1,draft:{text,hash:'draft'},settings:{allowGlobalWrites:true,claudeGuardEnabled:false},defaults:{text,hash:'draft'},capabilities:{publish:true}})
const receipt=(body,revision=2)=>({ok:true,revision,draft:{text:body.text,hash:'saved'},settings:body.settings})
const source=await readFile(new URL('./workbench-native-panel.test.mjs',import.meta.url),'utf8')
const harnessSource=source.slice(source.indexOf('class Element{'),source.indexOf("test('actual handlers")).replaceAll('import.meta.url',JSON.stringify(new URL('./workbench-native-panel.test.mjs',import.meta.url).href))
const {harness,descendants,content}=new Function('readFile','model','fields','createDiagnostics','snapshot','receipt',`${harnessSource};return {harness,descendants,content}`)(readFile,model,fields,createDiagnostics,snapshot,receipt)
const input=(a,path)=>descendants(a.elements.detail).find(n=>n.dataset.path===JSON.stringify(path))
const edit=(a,path,value)=>{const node=input(a,path);assert.ok(node,JSON.stringify(path));node.value=value;node.oninput();return node}
const saved=async a=>{await a.timers.splice(0).at(-1)?.();return JSON.parse(a.calls.filter(c=>c.method==='PATCH').at(-1).body)}
test('JSONC local replacement preserves comments, unknown siblings and literal arrays; omission differs from empty',()=>{
  const original='{/*header*/"agents":{"a":{"model":"old" /*tail*/, "skills":["*","!x"]}},"unknown":42}'
  const changed=fields.editField(original,['agents','a','model'],'manual/model')
  assert.equal(changed,original.replace('"old"','"manual/model"'));assert.deepEqual(model.parseNative(changed).agents.a.skills,['*','!x'])
  const empty=fields.editField(changed,['agents','a','skills'],[]);assert.deepEqual(model.parseNative(empty).agents.a.skills,[])
  assert.equal(Object.hasOwn(model.parseNative(fields.editField(empty,['agents','a','skills'],null,{remove:true})).agents.a,'skills'),false)
  assert.throws(()=>fields.typedValue('1e','number'));assert.throws(()=>fields.typedValue('Infinity','number'))
})
test('actual model/variant free typing works without catalogue, preserves focus node and unrelated data',async()=>{
  const a=await harness({catalogReply:()=>({ok:true,status:'unavailable',models:[],catalogContext:{requestedDirectory:'/fixture/project'}})})
  const path=['agents','designer','model'],node=edit(a,path,'new/manual/provider/model');assert.equal(input(a,path),node)
  edit(a,['agents','designer','variant'],'my-own-variant');const body=await saved(a),doc=model.parseNative(body.text)
  assert.equal(doc.agents.designer.model,'new/manual/provider/model');assert.equal(doc.agents.designer.variant,'my-own-variant');assert.equal(doc.untouched,true);assert.equal(doc.agents.designer.unknown.keep,1);assert.ok(body.text.startsWith('// keep header'))
  assert.equal(typeof a.calls.find(c=>c.method==='PATCH').body,'string');assert.equal(descendants(a.elements.detail).some(n=>n.tagName==='pre'),false)
})
test('invalid numeric field persists over navigation/catalog refresh, never coerces draft, blocks publish until cancellation',async()=>{
  const a=await harness();edit(a,['agents','designer','temperature'],'1e');assert.equal(a.elements.publish.disabled,true)
  await a.elements.refresh.onclick();a.find('list','claude').onclick();a.find('list','designer').onclick();assert.equal(input(a,['agents','designer','temperature']).value,'1e')
  assert.equal(a.calls.some(c=>c.method==='PATCH'),false);let warned=false;a.events.beforeunload({preventDefault(){warned=true}});assert.equal(warned,true)
  a.elements['tab-settings'].onclick();assert.equal(model.parseNative(a.document.getElementById('native-text').value).agents.designer.temperature,0.5)
  a.find('settings-view','取消 ["agents","designer","temperature"]').onclick();assert.equal(a.elements.publish.disabled,false)
})
test('typed boolean, arrays, ACP environment and Council member fields roundtrip without facade',async()=>{
  const a=await harness();const toggle=input(a,['agents','designer','enabled']);assert.equal(toggle.type,'checkbox');toggle.checked=false;toggle.onchange()
  edit(a,['agents','designer','skills',1],'!literal space');a.find('list','claude').onclick();edit(a,['acpAgents','claude','env','FOO'],'new env')
  a.find('list','Council').onclick();edit(a,['council','presets','default','members','neon','model'],'manual/neon');const doc=model.parseNative((await saved(a)).text)
  assert.equal(doc.agents.designer.enabled,false);assert.deepEqual(doc.agents.designer.skills,['*','!literal space']);assert.equal(doc.acpAgents.claude.env.FOO,'new env');assert.equal(doc.council.presets.default.members.neon.model,'manual/neon');assert.equal(doc.acpAgents.claude.requestedVariant,undefined)
})
test('catalog supplies actual variant ids only, manual values remain and refresh does not replace input',async()=>{
  const a=await harness({catalogReply:(request,directory)=>({ok:true,status:'live',models:[{providerID:'custom',id:'a',variants:['real-id',{id:'invented-object'}]}],catalogContext:{requestedDirectory:directory}})})
  a.find('list','designer').onclick();const list=descendants(a.elements.detail).find(n=>n.dataset.suggestions==='variant');assert.deepEqual(list.children.map(n=>n.value),['real-id'])
  const node=edit(a,['agents','designer','variant'],'manual-v');await a.elements.refresh.onclick();assert.equal(input(a,['agents','designer','variant']),node);assert.equal(node.value,'manual-v')
})
test('actual object/array addition and removal distinguish absence, empty list and literal entries',async()=>{
  const a=await harness()
  const skillsRow=descendants(a.elements.detail).find(n=>n.tagName==='div'&&n.children.some(c=>c?.tagName==='label'&&c.textContent==='skills'))
  skillsRow.children.find(n=>n.tagName==='button'&&n.textContent==='添加项目').onclick()
  edit(a,['agents','designer','skills',2],'!new')
  const itemRow=descendants(a.elements.detail).find(n=>n.tagName==='div'&&n.children.includes(input(a,['agents','designer','skills',0])))
  itemRow.children.find(n=>n.tagName==='button'&&n.textContent==='移除字段').onclick()
  let doc=model.parseNative((await saved(a)).text);assert.deepEqual(doc.agents.designer.skills,['!exclude','!new'])
  a.find('list','claude').onclick()
  const root=descendants(a.elements.detail).find(n=>n.tagName==='div'&&n.children.some(c=>c?.tagName==='label'&&c.textContent==='claude'))
  root.children.find(n=>n.tagName==='input').value='requestedVariant';root.children.find(n=>n.tagName==='button'&&n.textContent==='添加字段').onclick();assert.match(content(a.elements.banner),/不支持 requestedVariant/)
  assert.equal(input(a,['acpAgents','claude','requestedVariant']),undefined)
})
test('only server confirmation requirements appear; managed preset consent never forces whole file overwrite',async()=>{
  const preview={ok:true,previewId:'p',revision:1,diffDigest:'d',candidateHash:'h',expiresAt:Date.now()+60000,changes:[],requiredConfirmations:['managedPresetWrite','newRisk'],writeTarget:{targetId:'t',path:'/fixture/omo.json'},assets:[],blockers:[]}
  const a=await harness({previewReply:preview});await a.elements.publish.onclick();assert.doesNotMatch(content(a.elements.risk),/整体覆盖/);assert.match(content(a.elements.risk),/受管 preset/)
  const controls=descendants(a.elements.risk).filter(n=>n.tagName==='input');assert.equal(controls.length,2);for(const i of controls){assert.equal(i.checked,false);i.checked=true;i.onchange()}await a.elements.confirm.onclick()
  assert.deepEqual(JSON.parse(a.calls.find(c=>c.path==='/workbench/operations').body).confirmations,['managedPresetWrite','newRisk'])
  const b=await harness({previewReply:{...preview,requiredConfirmations:[]}});await b.elements.publish.onclick();assert.equal(b.elements.confirm.disabled,false)
})
test('stale detached control cannot overwrite newer raw field; invalid local input survives the conflict',async()=>{
  const a=await harness(),path=['agents','designer','temperature'],old=input(a,path)
  a.elements['tab-settings'].onclick();const raw=a.document.getElementById('native-text');raw.value=fields.editField(raw.value,path,0.9);raw.oninput()
  old.value='0.2';old.oninput();a.elements['tab-roles'].onclick();assert.equal(input(a,path).value,'0.2');assert.equal(a.elements.publish.disabled,true)
  assert.match(content(a.elements.detail),/原字段已改变/);a.elements['tab-settings'].onclick();assert.equal(model.parseNative(a.document.getElementById('native-text').value).agents.designer.temperature,0.9)
})
test('finite publication blockers explain manual recovery without operations or success claims',async()=>{
  for(const code of ['SOURCE_PRESET_UNSUPPORTED','ROOT_AGENT_OVERRIDES','INVALID_NATIVE_TARGET','STALE_PREVIEW','EMPTY_AGENT_PRESET']){
    const a=await harness({previewReply:{ok:false,error:{code}}});await a.elements.publish.onclick()
    assert.match(content(a.elements.banner),new RegExp(code));assert.match(content(a.elements.banner),/未完成/);assert.doesNotMatch(content(a.elements.banner),/已写入|已生效/);assert.equal(a.calls.some(c=>c.path==='/workbench/operations'),false)
    if(code==='EMPTY_AGENT_PRESET'){assert.match(content(a.elements.banner),/没有可发布的角色，请添加至少一个角色后重新预览；私有草稿已保留/);assert.equal(a.calls.some(c=>c.method==='PATCH'),false)}
  }
})
test('stale add/remove controls refuse changed container types or field values',async()=>{
  for(const action of ['添加字段','移除字段']){
    const a=await harness(),row=descendants(a.elements.detail).find(n=>n.tagName==='div'&&n.children.some(c=>c?.tagName==='label'&&c.textContent==='unknown'))
    const control=row.children.find(n=>n.tagName==='button'&&n.textContent===action)
    if(action==='添加字段')row.children.find(n=>n.tagName==='input').value='extra'
    a.elements['tab-settings'].onclick();const raw=a.document.getElementById('native-text');raw.value=fields.editField(raw.value,['agents','designer','unknown'],'replacement');raw.oninput();control.onclick()
    assert.equal(model.parseNative(a.document.getElementById('native-text').value).agents.designer.unknown,'replacement');assert.match(content(a.elements.banner),/已改变/)
  }
})
test('invalid field drafts remain explicit across confirmed reset, import and conflict read-latest',async()=>{
  for(const action of ['reset','import','latest']){
    const a=await harness(action==='latest'?{patchReply:()=>({ok:false,error:{code:'STALE_REVISION'}})}:{})
    edit(a,['agents','designer','temperature'],'1e')
    if(action==='latest'){
      edit(a,['agents','designer','model'],'late/model');await saved(a);a.find('banner','放弃本页并读取最新').onclick()
    }else{
      a.elements['tab-settings'].onclick()
      if(action==='reset')a.find('settings-view','重置为内置默认').onclick()
      else{a.elements['import-text'].value='{}';a.elements['import-confirm'].onclick()}
    }
    assert.match(a.elements['data-text'].textContent,/未完成/);await a.elements['data-confirm'].onclick();a.elements['tab-settings'].onclick()
    assert.match(content(a.elements['settings-view']),/1e/);assert.equal(a.elements.publish.disabled,true)
    assert.ok(a.find('settings-view','取消 ["agents","designer","temperature"]'))
  }
})
test('live array sibling edits keep both controls and accept consecutive values without reopening',async()=>{
  const a=await harness(),p=['agents','designer','skills'],first=input(a,[...p,0]),second=input(a,[...p,1])
  first.value='one';first.oninput();second.value='two';second.oninput()
  assert.equal(input(a,[...p,0]),first);assert.equal(input(a,[...p,1]),second)
  assert.deepEqual(model.parseNative((await saved(a)).text).agents.designer.skills,['one','two'])
  assert.equal(second.attributes['aria-invalid'],'false')
})
test('live scalar edit can immediately use its original remove button',async()=>{
  const a=await harness(),path=['agents','designer','variant'],node=input(a,path)
  const row=descendants(a.elements.detail).find(n=>n.children.includes(node)),remove=row.children.find(n=>n.textContent==='移除字段')
  node.value='changed';node.oninput();assert.equal(input(a,path),node);remove.onclick()
  assert.equal(Object.hasOwn(model.parseNative((await saved(a)).text).agents.designer,'variant'),false)
})
test('live child edit permits adding a sibling with existing object controls',async()=>{
  const a=await harness(),path=['agents','designer','unknown','keep'],node=input(a,path)
  const row=descendants(a.elements.detail).find(n=>n.tagName==='div'&&n.children.some(c=>c?.tagName==='label'&&c.textContent==='unknown'))
  const name=row.children.find(n=>n.tagName==='input'),add=row.children.find(n=>n.textContent==='添加字段')
  node.value='2';node.oninput();assert.equal(input(a,path),node);name.value='added';add.onclick()
  assert.deepEqual(model.parseNative((await saved(a)).text).agents.designer.unknown,{keep:2,added:''})
})
test('raw array reorder invalidates old index controls even when old index value is identical',async()=>{
  const a=await harness(),old=input(a,['agents','designer','skills',0])
  a.elements['tab-settings'].onclick();const raw=a.document.getElementById('native-text')
  raw.value=fields.editField(raw.value,['agents','designer','skills'],['*','new','!exclude']);raw.oninput()
  old.value='wrong';old.oninput();assert.equal(old.attributes['aria-invalid'],'true')
  assert.deepEqual(model.parseNative((await saved(a)).text).agents.designer.skills,['*','new','!exclude'])
  assert.equal(a.elements.publish.disabled,true)
})
test('unsupported preset import keeps private text and unfinished fields without writes or automatic retry',async()=>{
  const a=await harness({importReply:()=>({ok:false,error:{code:'UNSUPPORTED_PRESET_IMPORT'}})})
  edit(a,['agents','designer','temperature'],'1e')
  a.elements['tab-settings'].onclick();const before=a.document.getElementById('native-text').value
  a.find('settings-view','导入全局为草稿').onclick();assert.equal(a.calls.some(c=>c.path==='/workbench/import-native'),false)
  await a.elements['data-confirm'].onclick()
  assert.match(content(a.elements.banner),/当前预设含 marketplace 激活，暂不能转换为平铺草稿；现有草稿未更改/)
  assert.equal(a.document.getElementById('native-text').value,before);assert.match(content(a.elements['settings-view']),/1e/)
  a.elements['tab-roles'].onclick();assert.equal(input(a,['agents','designer','temperature']).value,'1e')
  await a.elements.refresh.onclick();for(const timer of a.timers.splice(0))await timer()
  assert.equal(a.calls.filter(c=>c.path==='/workbench/import-native').length,1)
  assert.equal(a.calls.some(c=>c.method==='PATCH'||c.path==='/workbench/operations'),false)
  assert.equal(a.elements.publish.disabled,true)
  assert.ok(a.find('banner','导出本页原文'));assert.ok(a.find('banner','放弃本页并读取最新'))
})
