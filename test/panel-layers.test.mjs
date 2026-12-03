import test from 'node:test'
import assert from 'node:assert/strict'
import { reviewLayers, valueEqual, fieldLayerRecords } from '../openchamber/panel/layers.js'
import { createDraftQueue } from '../openchamber/panel/model.js'
import { harness, byClass, button, content, descendants } from './panel-harness.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { NativeWorkbench } from '../openchamber/native-config/native-workbench.mjs'
import { readBehaviorSettings, updateBehaviorSettings } from '../openchamber/service/behavior-settings.mjs'
const behavior={claudeGuardEnabled:false,vibeguardEnabled:false,staleReasoningEnabled:false}
const base={agents:{designer:{model:'p/default',variant:'medium',skills:['*'],enabled:true}}}
const global={agents:{designer:{model:'p/global',skills:['*'],enabled:false}}}
const lower={agents:{designer:{...base.agents.designer,...global.agents.designer}}}
const initial=()=>({apiVersion:5,revision:1,draft:{text:JSON.stringify({...lower,agents:{designer:{...lower.agents.designer,model:'p/draft'}}}),hash:'hash'},settings:{...behavior,allowGlobalWrites:true},defaults:{text:JSON.stringify(base)},layers:{version:1,mode:'layered',revision:'layer-1',global:{available:true,config:structuredClone(global),behavior},lowerText:JSON.stringify(lower),draft:{nativeOverrides:[],behaviorOverrides:{}}},writeTarget:{path:'/fake/config.json',targetId:'fake'}})
const review=s=>reviewLayers({layers:s.layers,defaults:s.defaults,text:s.draft.text,settings:s.settings})
function realQueueFixture(t, drift) {
  const cache=path.join(os.homedir(),'.cache/omo-coworkers-tests/panel-layer-queue')
  fs.mkdirSync(cache,{recursive:true})
  const owned=fs.mkdtempSync(path.join(cache,'isolated-')),root=path.join(owned,'global'),directory=path.join(owned,'private')
  fs.mkdirSync(root);fs.mkdirSync(directory)
  t.after(()=>fs.rmSync(owned,{recursive:true,force:true}))
  const file=path.join(root,'oh-my-opencode-slim.jsonc')
  fs.writeFileSync(file,JSON.stringify({preset:'fixture',presets:{fixture:{agents:{oracle:{model:'fixture/model',temperature:0.9}}}},agents:{oracle:{temperature:0.8}}}))
  updateBehaviorSettings({root,revision:readBehaviorSettings({root}).revision,claudeGuardEnabled:false,vibeguardEnabled:false,staleReasoningEnabled:false})
  const wb=new NativeWorkbench({root,directory}),snapshot=wb.snapshot(),commit=wb.commit.bind(wb)
  let once=true
  wb.commit=(...args)=>{
    const result=commit(...args)
    if(once){once=false;if(drift==='native')fs.writeFileSync(file,JSON.stringify({agents:{oracle:{model:'fixture/model',temperature:0.2}}}));else updateBehaviorSettings({root,revision:readBehaviorSettings({root}).revision,claudeGuardEnabled:false,vibeguardEnabled:true,staleReasoningEnabled:false})}
    return result
  }
  return {wb,snapshot}
}
for(const drift of ['native','behavior']) {
  for(const method of ['importNative','resetDefaults']) test(`real queue ${method} receipt stays on validated baseline across ${drift} commit drift`,async t=>{
    const {wb,snapshot}=realQueueFixture(t,drift)
    const q=createDraftQueue(snapshot,async body=>wb.save(body),()=>{},()=>{},()=>{})
    await q.replace(body=>wb[method](body),()=>wb.snapshot())
    assert.equal(q.state.phase,'saved');assert.equal(q.dirty(),false)
    assert.equal(q.state.layers.revision,snapshot.layers.revision)
    assert.equal(q.state.memory.settings.vibeguardEnabled,false)
    if(method==='importNative')assert.equal(JSON.parse(q.state.memory.text).agents.oracle.temperature,0.9)
    const intent=JSON.stringify(wb.readState().meta.provenance)
    q.editSetting('allowGlobalWrites',true);await q.flush()
    assert.equal(q.state.phase,'conflict');assert.equal(q.state.error.code,'LAYER_REVISION_STALE')
    assert.equal(JSON.stringify(wb.readState().meta.provenance),intent)
  })
  test(`real queue gate-only save pins validated baseline across ${drift} commit-window drift`,async t=>{
    const {wb,snapshot}=realQueueFixture(t,drift),calls=[]
    const q=createDraftQueue(snapshot,async body=>{calls.push(structuredClone(body));return wb.save(body)},()=>{},()=>{},()=>{})
    q.editSetting('allowGlobalWrites',true);await q.flush();await q.flush()
    assert.equal(q.state.phase,'saved');assert.equal(q.dirty(),false);assert.equal(calls.length,1)
    assert.equal(q.state.layers.revision,snapshot.layers.revision,'receipt must not advance the inherited baseline')
    assert.equal(q.state.saved.text,snapshot.draft.text);assert.equal(q.state.saved.settings.vibeguardEnabled,false)
    assert.deepEqual(wb.readState().meta.provenance.nativeOverrides,[])
    assert.deepEqual(Object.keys(wb.readState().meta.provenance.behaviorOverrides),[])
    q.editSetting('allowGlobalWrites',false);await q.flush()
    assert.equal(q.state.phase,'conflict');assert.equal(q.state.error.code,'LAYER_REVISION_STALE')
    assert.deepEqual(wb.readState().meta.provenance.nativeOverrides,[])
    assert.deepEqual(Object.keys(wb.readState().meta.provenance.behaviorOverrides),[])
  })
  for(const response of ['delivered','lost']) test(`real queue preserves in-flight local edit across ${drift} drift with ${response} receipt`,async t=>{
    const {wb,snapshot}=realQueueFixture(t,drift),calls=[]
    let release,started;const began=new Promise(resolve=>{started=resolve}),gate=new Promise(resolve=>{release=resolve})
    const q=createDraftQueue(snapshot,async body=>{
      calls.push(structuredClone(body));const receipt=wb.save(body)
      if(calls.length===1){started();await gate;if(response==='lost')throw Error('fixture response lost after commit')}
      return receipt
    },()=>{},()=>{},()=>{})
    q.editSetting('allowGlobalWrites',true);const saving=q.flush();await began
    const local=JSON.parse(q.state.memory.text);local.agents.oracle.model='fixture/local-edit';q.editText(JSON.stringify(local))
    release();await saving
    if(response==='lost') {assert.equal(q.state.phase,'failed');await q.retry();assert.deepEqual(calls[0],calls[1],'retry replays exactly the committed request')}
    assert.equal(q.state.layers.revision,snapshot.layers.revision)
    assert.equal(JSON.parse(q.state.memory.text).agents.oracle.model,'fixture/local-edit')
    assert.equal(q.state.saved.text,snapshot.draft.text);assert.equal(q.dirty(),true)
    await q.flush();assert.equal(q.state.phase,'conflict');assert.equal(q.state.error.code,'LAYER_REVISION_STALE')
    assert.equal(JSON.parse(q.state.memory.text).agents.oracle.temperature,0.9)
    assert.deepEqual(wb.readState().meta.provenance.nativeOverrides,[])
    assert.deepEqual(Object.keys(wb.readState().meta.provenance.behaviorOverrides),[])
  })
}
test('presence, supported scope and draft snapshots are distinct; arrays preserve order and duplicates',()=>{
  const s=initial(),r=review(s)
  assert.deepEqual(r.pending.map(x=>[x.path.at(-1),x.status]),[['model','draft'],['variant','fill']])
  s.draft.text=JSON.stringify(lower);assert.deepEqual(review(s).pending.map(x=>x.status),['fill'])
  for(const value of [null,false,[], '']) {s.layers.global.config.agents.designer.model=value;s.draft.text=JSON.stringify({agents:{designer:{...lower.agents.designer,model:value}}});assert.equal(review(s).records.find(r=>r.path.at(-1)==='model').status,'global')}
  assert.equal(valueEqual(['a','a','b'],['a','b','a']),false)
  assert.equal(valueEqual({b:1,a:2},{a:2,b:1}),true)
  s.draft.text=JSON.stringify({...lower,unrelated:{secret:'never'},agents:{designer:{...lower.agents.designer,unknown:'never'}}})
  assert.ok(!review(s).records.some(r=>r.path.includes('unknown')||r.path.includes('unrelated')))
  s.draft.text='{';assert.equal(review(s).available,false)
})
test('layer token freezes on retry, updates on receipt/replacement/latest, stale token conflicts',async()=>{
  const calls=[],s=initial();let failed=true
  const q=createDraftQueue(s,async body=>{calls.push(structuredClone(body));if(failed){failed=false;throw Error('lost')}return {...s,revision:2,draft:{text:body.text,hash:'2'},settings:body.settings,layers:{...s.layers,revision:'layer-2'}}},()=>{},()=>{},()=>{})
  q.editText(s.draft.text+' ');await q.flush();q.editText(s.draft.text+'  ');await q.retry()
  assert.deepEqual(calls[0],calls[1]);assert.equal(calls[0].layerRevision,'layer-1');assert.equal(q.state.layers.revision,'layer-2')
  await q.flush();assert.equal(calls.at(-1).layerRevision,'layer-2')
  let replacement;await q.replace(async b=>{replacement=b;return {...s,layers:{...s.layers,revision:'layer-3'}}},()=>{})
  assert.equal(replacement.layerRevision,'layer-2');assert.equal(q.state.layers.revision,'layer-3')
  q.acceptLatest({...s,layers:{...s.layers,revision:'layer-4'}});assert.equal(q.state.layers.revision,'layer-4')
  const conflict=createDraftQueue(s,async()=>{throw Object.assign(Error(),{code:'LAYER_REVISION_STALE'})},()=>{},()=>{},()=>{})
  conflict.editText('{}');await conflict.flush();assert.equal(conflict.state.phase,'conflict');assert.equal(conflict.state.memory.text,'{}')
})
test('unavailable and legacy sources never invent pending changes; behavior effective false is present',()=>{
  const s=initial();s.layers.global.available=false;assert.deepEqual(review(s),{available:false,records:[]})
  s.layers.global.available=true;s.layers.mode='legacy-unresolved';assert.deepEqual(review(s),{available:false,records:[]})
  s.layers.mode='layered';s.settings.allowGlobalWrites=false
  assert.ok(review(s).records.filter(r=>r.scope==='behavior').every(r=>r.status==='global'))
  assert.ok(!review(s).records.some(r=>r.path.includes('allowGlobalWrites')))
})
test('permission wildcard order is meaningful at root and nested maps only',()=>{
  for(const [before,after] of [
    [{'tool:*':'ask','tool:safe*':'allow'},{'tool:safe*':'allow','tool:*':'ask'}],
    [{bash:{'*':'ask','git *':'allow'}},{bash:{'git *':'allow','*':'ask'}}]
  ]) {
    const s=initial(),g={agents:{designer:{permission:before,ordinary:before}}},current={agents:{designer:{permission:after,ordinary:after}}}
    s.defaults.text=JSON.stringify(g);s.layers.global.config=g;s.layers.lowerText=JSON.stringify(g);s.draft.text=JSON.stringify(current)
    const r=review(s)
    assert.deepEqual(r.pending.map(x=>x.path),[['agents','designer','permission']])
    assert.equal(valueEqual(before,after),true)
    assert.equal(fieldLayerRecords(r.records,['agents','designer','permission'])[0].status,'draft')
    const roster={council:{presets:{default:{one:{model:'p/a',permission:before}}}}}
    const changed=structuredClone(roster);changed.council.presets.default.one.permission=after
    s.defaults.text=JSON.stringify(roster);s.layers.global.config=roster;s.layers.lowerText=JSON.stringify(roster);s.draft.text=JSON.stringify(changed)
    assert.deepEqual(review(s).pending.map(x=>x.path),[['council','presets','default']])
    assert.equal(fieldLayerRecords(review(s).records,['council','presets','default','one','permission'])[0].status,'draft')
  }
})
test('real panel renders quiet unchanged fields, restores lower and preserves default fill',async()=>{
  const s=initial(),a=await harness({initial:s,receipt:b=>({...s,ok:true,revision:2,draft:{text:b.text,hash:'2'},settings:b.settings})})
  assert.equal(a.$('layer-count').textContent,'2 项待发布')
  assert.equal(byClass(a.$('editor-pane'),'oc-layer-draft').length,1)
  assert.equal(byClass(a.$('editor-pane'),'oc-layer-fill').length,1)
  assert.equal(byClass(a.$('view-settings'),'oc-layer-draft').length,0)
  const comparison=byClass(a.$('editor-pane'),'oc-layer-compare')[0]
  button(comparison,'恢复全局').click();await a.save()
  assert.equal(a.patchBodies().at(-1).layerRevision,'layer-1')
  assert.equal(JSON.parse(a.patchBodies().at(-1).text).agents.designer.model,'p/global')
  assert.equal(a.$('layer-count').textContent,'1 项待发布')
  let field=a.$('model-input-designer');while(!field.hasAttribute('data-layer-path'))field=field.parentNode
  a.$('layer-pending').click();assert.equal(field.hidden,true)
  a.$('layer-all').click();assert.equal(field.hidden,false)
  assert.match(content(a.$('layer-publish-summary')),/默认待补齐/)
})
test('atomic Council roster keeps changed member visible and count singular in pending filter',async()=>{
  const s=initial(),g={council:{presets:{default:{one:{model:'p/base',variant:'medium'},two:{model:'p/other'}}}}}
  const current=structuredClone(g);current.council.presets.default.one.model='p/changed'
  s.defaults.text=JSON.stringify(g);s.layers.global.config=g;s.layers.lowerText=JSON.stringify(g);s.draft.text=JSON.stringify(current)
  const a=await harness({initial:s,receipt:b=>({...s,revision:2,draft:{text:b.text},settings:b.settings})})
  byClass(a.$('rail-council'),'oc-rail-item')[0].click()
  a.$('layer-pending').click()
  const field=path=>descendants(a.$('editor-pane')).find(n=>n.getAttribute?.('data-layer-path')===JSON.stringify(path))
  const model=field(['council','presets','default','one','model'])
  assert.equal(model.hidden,false);assert.ok(model.classList.contains('oc-layer-draft'))
  assert.equal(field(['council','presets','default','one','variant']).hidden,true)
  assert.equal(a.$('layer-count').textContent,'1 项待发布')
  button(model,'恢复全局').click();await a.save()
  assert.equal(a.$('layer-count').textContent,'0 项待发布')
  assert.deepEqual(JSON.parse(a.patchBodies().at(-1).text),g)
})
test('generic nested controls stay visible; object-path projection aggregates without duplicate counts',async()=>{
  const s=initial(),g={agents:{designer:{model:'p/base',supportedObject:{first:'old',second:'old',keep:'same'}}}}
  const current=structuredClone(g);current.agents.designer.supportedObject.first='new';current.agents.designer.supportedObject.second='newer'
  s.defaults.text=JSON.stringify(g);s.layers.global.config=g;s.layers.lowerText=JSON.stringify(g);s.draft.text=JSON.stringify(current)
  const a=await harness({initial:s,receipt:b=>({...s,revision:2,draft:{text:b.text},settings:b.settings})})
  a.$('layer-pending').click()
  const aggregate=fieldLayerRecords(review(s).records,['agents','designer','supportedObject'])
  assert.equal(aggregate.filter(r=>r.status==='draft').length,2)
  const object=descendants(a.$('editor-pane')).find(n=>n.getAttribute?.('data-layer-path')===JSON.stringify(['agents','designer','supportedObject','first']))
  assert.ok(object);assert.equal(object.hidden,false);assert.ok(object.classList.contains('oc-layer-draft'))
  assert.equal(byClass(object,'oc-layer-compare').length,1)
  assert.equal(a.$('layer-count').textContent,'2 项待发布')
  button(byClass(object,'oc-layer-compare')[0],'恢复全局').click();await a.save()
  const saved=JSON.parse(a.patchBodies().at(-1).text).agents.designer.supportedObject
  assert.deepEqual(saved,{first:'old',second:'newer',keep:'same'})
  assert.equal(a.$('layer-count').textContent,'1 项待发布')
})
