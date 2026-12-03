import test from 'node:test'
import assert from 'node:assert/strict'
import { mergeNativeAgents } from '../openchamber/native-config/native-preset.mjs'
import { mergeRootAgents, effectiveConfig } from '../openchamber/panel/root-overlay.js'
import { reviewLayers } from '../openchamber/panel/layers.js'
import { editField } from '../openchamber/panel/fields.js'
import { parseNative } from '../openchamber/panel/model.js'
import { harness, descendants, byClass, content, makeEvent, button } from './panel-harness.mjs'

const cases = [
  [{designer:{model:'p/base',variant:'medium',options:{a:1,b:{x:1,y:2}},mcps:['a']}},{designer:{options:{b:{x:9}},mcps:[]}}],
  [{designer:{permission:{bash:{'*':'allow','rm *':'deny'},read:'allow'}}},{designer:{permission:{'*':'ask'}}}],
  [{designer:{model:'p/base',variant:'medium'}},{designer:{inheritModelFrom:'session'}}],
  [{explorer:{model:'p/base'}},{explore:{model:'p/alias'},explorer:{inheritModelFrom:'orchestrator'}}],
  [{designer:{skills:['a'],skills_add:['p']}},{designer:{skills:['r'],skills_remove:['a']}}],
  [{designer:{inheritModelFrom:'session'}},{designer:{model:'p/root'}}],
]
test('browser declaration merge matches native including permission key order and alias inheritance',()=>{
  for (const [base,upper] of cases) {
    const before=JSON.stringify([base,upper])
    assert.equal(JSON.stringify(mergeRootAgents(base,upper)),JSON.stringify(mergeNativeAgents(base,upper)))
    assert.equal(JSON.stringify([base,upper]),before)
  }
})
for(const reverse of [false,true]) test(`preset normalization precedes root overlay; canonical insertion reversed=${reverse}`,()=>{
  const declarations=[['explore',{model:'p/legacy'}],['explorer',{inheritModelFrom:'session'}]]
  const source={agents:Object.fromEntries(reverse?declarations.reverse():declarations)}
  const layers={mergeContractVersion:2,rootOverlay:{agents:{explorer:{temperature:0.4}}}}
  const original=JSON.stringify(source)
  assert.deepEqual(effectiveConfig(source,layers).agents.explorer,{inheritModelFrom:'session',temperature:0.4})
  assert.equal(JSON.stringify(source),original)
})
function fixture() {
  const base={agents:{designer:{model:'p/base',variant:'medium',skills:['a'],mcps:['m'],temperature:0.3,permission:{read:'allow',bash:{'*':'allow','rm *':'deny'}},options:{x:1,y:2}}}}
  const root={designer:{model:'p/root',mcps:[],permission:{'*':'ask'},skills_add:['root'],options:{x:9}},rootonly:{model:'p/only'}}
  const locks=[['designer','model'],['designer','inheritModelFrom'],['designer','mcps'],['designer','permission'],...['skills','skills_add','skills_remove','skills_include_local'].map(k=>['designer',k]),['designer','options','x'],['rootonly','model'],['rootonly','inheritModelFrom']]
  const layers={version:1,mergeContractVersion:2,mode:'layered',revision:'root-v2',presetBase:{config:structuredClone(base)},rootOverlay:{agents:root,readonly:locks.map(p=>({path:['agents',...p],sourcePaths:[['agents',...p]],reason:'root'})),resolution:'combined-declarations'},lowerText:JSON.stringify(base),global:{available:true,config:{agents:mergeRootAgents(base.agents,root)},behavior:{}},effective:{config:{agents:{designer:{model:'stale/snapshot'}}}}}
  return {apiVersion:5,revision:1,draft:{text:JSON.stringify(base),hash:'fixture'},settings:{allowGlobalWrites:true},defaults:{text:JSON.stringify(base)},layers,writeTarget:{path:'/fake/config.json',targetId:'fake'}}
}
test('root values are excluded from pending; live source edits recompute effective siblings',()=>{
  const s=fixture(),review=()=>reviewLayers({layers:s.layers,defaults:s.defaults,text:s.draft.text,settings:s.settings})
  assert.equal(review().pending.length,0)
  const source=JSON.parse(s.draft.text);source.agents.designer.variant='high';source.agents.designer.model='p/latent';s.draft.text=JSON.stringify(source)
  const now=review();assert.equal(now.pending.length,2)
  assert.equal(effectiveConfig(source,s.layers).agents.designer.variant,'high')
  assert.equal(effectiveConfig(source,s.layers).agents.designer.model,'p/root')
  assert.equal(now.records.find(r=>r.path.at(-1)==='model'&&r.path[1]==='designer').current.value,'p/latent')
})
test('valid JSON with invalid raw agent shapes stays inspectable',async()=>{
  const s=fixture();s.draft.text='{"agents":{"designer":null}}'
  assert.equal(effectiveConfig(JSON.parse(s.draft.text),s.layers).agents.designer,null)
  const a=await harness({initial:s})
  assert.match(content(a.$('editor-pane')),/角色字段不是对象/)
})
test('first root-only edit creates minimal ancestors and preserves surrounding JSONC',()=>{
  const text='{\n // retained sibling comment\n "agents": { /* keep existing spacing */ "designer" : {"model":"p/source"}, },\n "other": 42\n}'
  const next=editField(text,['agents','rootonly','options','temperature'],0.6)
  assert.deepEqual(parseNative(next).agents.rootonly,{options:{temperature:0.6}})
  assert.ok(next.includes('/* keep existing spacing */ "designer" : {"model":"p/source"},'))
  assert.ok(next.includes('// retained sibling comment'))
})
test('panel locks controls and mutation handlers while preserving live unshadowed edits and root-only navigation',async()=>{
  const s=fixture(), a=await harness({initial:s,receipt:b=>({...s,ok:true,revision:b.expectedRevision+1,draft:{text:b.text,hash:'saved'},settings:b.settings})})
  const field=path=>descendants(a.$('editor-pane')).find(n=>n.getAttribute?.('data-layer-path')===JSON.stringify(path))
  assert.equal(a.$('model-input-designer').value,'p/root')
  assert.equal(a.$('model-input-designer').disabled,true)
  assert.equal(a.$('variant-input-designer').disabled,false)
  assert.equal(a.$('layer-count').textContent,'0 项待发布')
  assert.ok(content(a.$('rail-agents')).includes('rootonly'))
  const model=a.$('model-input-designer');model.value='p/forbidden';model.dispatchEvent(makeEvent('input'))
  for(const key of ['mcps','skills','skills_add']) {
    const controls=descendants(field(['agents','designer',key])).filter(n=>['BUTTON','INPUT','TEXTAREA'].includes(n.tagName))
    assert.ok(controls.length);assert.ok(controls.every(n=>n.disabled))
  }
  assert.equal(a.$('field-agents-designer-options-x').disabled,true)
  assert.equal(a.$('field-agents-designer-options-y').disabled,false)
  assert.equal(a.$('field-agents-designer-permission-read').disabled,true)
  a.$('field-agents-designer-options-y').value='7';a.$('field-agents-designer-options-y').dispatchEvent(makeEvent('change'))
  await a.save()
  const saved=JSON.parse(a.patchBodies().at(-1).text)
  assert.equal(saved.agents.designer.options.y,7)
  assert.equal(saved.agents.designer.options.x,1)
  assert.equal(saved.agents.designer.model,'p/base')
  assert.deepEqual(saved.agents.designer.mcps,['m'])
  assert.equal(saved.agents.rootonly,undefined)
  assert.equal(a.$('reset-defaults-btn').disabled,false,'whole preset replacement remains available')
  a.$('layer-pending').click();assert.equal(field(['agents','designer','model']).hidden,false)
  byClass(a.$('rail-agents'),'oc-rail-item').find(n=>content(n).includes('rootonly')).click()
  assert.equal(a.$('model-input-rootonly').value,'p/only')
  assert.equal(a.$('model-input-rootonly').disabled,true)
  const temperature=a.$('field-agents-rootonly-temperature')
  temperature.value='0.6';temperature.dispatchEvent(makeEvent('change'))
  await a.save()
  assert.deepEqual(JSON.parse(a.patchBodies().at(-1).text).agents.rootonly,{temperature:0.6},content(a.$('global-toast')) + content(a.$('draft-status-badge')))
})

for(const mode of ['alias-only','alias-first','canonical-first']) test(`alias UI source edits, clear contributors, nested/list/restore preserve JSONC (${mode})`,async()=>{
  const alias={temperature:0.2,variant:'low',skills:['one'],options:{x:1,y:2}}
  const canonical={temperature:0.4,variant:'high',skills:['two'],options:{x:3}}
  const entries=mode==='alias-only'?[['explore',alias]]:mode==='alias-first'?[['explore',alias],['explorer',canonical]]:[['explorer',canonical],['explore',alias]]
  const baseline={agents:{explorer:{temperature:0.1,variant:'medium',skills:['baseline'],options:{x:0,y:2}}}}
  const s=fixture();s.draft.text=`{ /* keep raw comment */ "agents":{${entries.map(([k,v])=>JSON.stringify(k)+':'+JSON.stringify(v)).join(',')}}, "untouched": {"spaces" : true}}`
  s.defaults.text=JSON.stringify(baseline);s.layers.lowerText=JSON.stringify(baseline);s.layers.presetBase.config=baseline
  s.layers.rootOverlay={agents:{explorer:{model:'p/root'}},readonly:['model','inheritModelFrom'].map(k=>({path:['agents','explorer',k],sourcePaths:[['agents','explorer','model']],reason:'root'}))}
  const a=await harness({initial:s,receipt:b=>({...s,ok:true,revision:b.expectedRevision+1,draft:{text:b.text,hash:'saved'},settings:b.settings})})
  const field=key=>descendants(a.pane()).find(n=>n.getAttribute?.('data-layer-path')===JSON.stringify(['agents','explorer',...key.split('.')]))
  const source=()=>parseNative(a.patchBodies().at(-1).text)
  const effective=()=>effectiveConfig(source(),s.layers).agents.explorer
  assert.equal(a.$('field-agents-explorer-temperature').value,mode==='alias-only'?'0.2':'0.4')
  let input=a.$('field-agents-explorer-temperature');input.value='0.6';input.dispatchEvent(makeEvent('change'));await a.save()
  assert.equal(effective().temperature,0.6);assert.match(a.$('draft-status-badge').textContent,/已保存/)
  assert.equal(source().agents.explore.temperature,0.2,'unrelated alias intent retained on setting canonical leaf')
  button(field('variant'),'清除键').click();await a.save()
  assert.equal(effective().variant,undefined);assert.equal(source().agents.explore.variant,undefined);assert.equal(source().agents.explorer.variant,undefined)
  input=a.$('variant-input-explorer');input.value='manual';input.dispatchEvent(makeEvent('input'));await a.save();assert.equal(effective().variant,'manual')
  input=a.$('field-agents-explorer-options-x');input.value='8';input.dispatchEvent(makeEvent('change'));await a.save();assert.equal(effective().options.x,8)
  button(field('options.x'),'移除字段').click();await a.save();assert.equal(effective().options.x,undefined);assert.equal(effective().options.y,2)
  const add=descendants(field('skills')).find(n=>n.tagName==='INPUT'&&n.getAttribute('aria-label')?.startsWith('新增'))
  add.value='added';add.dispatchEvent(makeEvent('keydown',{key:'Enter'}));await a.save();assert.deepEqual(effective().skills,[mode==='alias-only'?'one':'two','added'])
  button(field('skills'),'移除字段').click();await a.save();assert.equal(effective().skills,undefined)
  button(field('temperature'),'恢复全局').click();await a.save();assert.equal(effective().temperature,0.1)
  assert.ok(a.patchBodies().at(-1).text.includes('/* keep raw comment */'));assert.ok(a.patchBodies().at(-1).text.includes('"untouched": {"spaces" : true}'))
  assert.equal(source().agents.explorer.model,undefined);assert.equal(a.$('model-input-explorer').disabled,true)
})
test('alias unfinished input retains its semantic base and refuses a genuine raw contributor change',async()=>{
  const s=fixture();s.draft.text='{"agents":{"frontend-ui-ux-engineer":{"temperature":0.2}}}'
  const a=await harness({initial:s,receipt:b=>({...s,ok:true,revision:b.expectedRevision+1,draft:{text:b.text,hash:'saved'},settings:b.settings})})
  let input=a.$('field-agents-designer-temperature');input.value='unfinished';input.dispatchEvent(makeEvent('change'))
  await a.save();assert.equal(a.patchBodies().length,0)
  a.$('open-raw-btn').click();a.$('raw-jsonc-textarea').value='{"agents":{"frontend-ui-ux-engineer":{"temperature":0.7}}}';a.$('raw-apply-btn').click();await a.save()
  input=a.$('field-agents-designer-temperature');assert.equal(input.value,'unfinished')
  input.value='0.8';input.dispatchEvent(makeEvent('change'));await a.save()
  assert.equal(parseNative(a.patchBodies().at(-1).text).agents['frontend-ui-ux-engineer'].temperature,0.7)
  assert.match(content(a.pane()),/原字段已改变；未完成输入不会覆盖当前值/)
  assert.equal(a.$('model-input-designer').disabled,true)
})
