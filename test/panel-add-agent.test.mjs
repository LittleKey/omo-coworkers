import test from 'node:test'
import assert from 'node:assert/strict'
import { harness, setValue, makeEvent, content } from './panel-harness.mjs'
import { parseNative } from '../openchamber/panel/model.js'
import { validateNewAgent } from '../openchamber/panel/add-agent.js'

const text = '// { root comment\n{ /* preserve header */ "agents": { /* roles */ "designer": {"model":"p/old", "temperature":0.5, "extra":[1,1]}, }, "acpAgents":{"claude":{"command":" claude ","args":[" x ","x"],"env":{"X":"y"}}}, "unknown": {"s":"} \\\" literal"}, } // end'
const tick = () => new Promise(resolve => setImmediate(resolve))
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }
const last = a => parseNative(a.patchBodies().at(-1).text)
const getCount = a => a.calls.filter(c => c.method === 'GET' && c.path === '/workbench').length
async function start(options = {}) {
  let count = 0
  const a = await harness({ text, ...options, reply: async info => {
    if (info.method === 'GET' && info.route === '/workbench' && ++count > 1) return options.metadata ? options.metadata() : { ok: true, targetAgentNames: [] }
    return options.reply?.(info)
  } })
  a.$('add-agent-btn').click()
  return a
}
function fill(a, id = 'research-helper', model = 'p/new') {
  setValue(a.$('add-agent-id'), id)
  setValue(a.$('add-agent-model'), model)
}
async function submit(a) { a.$('add-agent-form').dispatchEvent(makeEvent('submit')); await tick() }
function noPublish(a) { assert.equal(a.calls.filter(c => c.method === 'POST' && c.path === '/workbench/operations').length, 0) }

test('model starts empty; explicit model/description preserve literal strings; saves, selects, and never publishes', async () => {
  const a = await start()
  assert.equal(a.$('add-agent-model').value, '')
  fill(a, '  Research-helper  ', ' p/custom-model ')
  setValue(a.$('add-agent-description'), '  Useful helper\n ')
  await submit(a); await a.save()
  assert.deepEqual(last(a).agents['Research-helper'], { model: ' p/custom-model ', description: '  Useful helper\n ' })
  assert.equal(a.$('add-agent-modal').open, false)
  assert.match(content(a.$('role-title')), /agents.Research-helper/)
  assert.equal(a.$('mobile-scope-select').value, JSON.stringify(['agents','Research-helper']))
  assert.match(content(a.$('global-toast-title')), /私有草稿.*待发布/)
  assert.equal(getCount(a), 2)
  noPublish(a)
})

for (const source of ['session','orchestrator']) test(`inherit ${source} writes only inheritModelFrom despite prior model entry`, async () => {
  const a = await start()
  fill(a)
  setValue(a.$('add-agent-mode'), 'inherit', { change:true })
  setValue(a.$('add-agent-inherit'), source, { change:true })
  assert.equal(a.patchBodies().length, 0)
  await submit(a); await a.save()
  assert.deepEqual(last(a).agents['research-helper'], { inheritModelFrom:source })
  const label=source==='session'?'继承当前会话模型':'继承 orchestrator 模型'
  assert.ok(content(a.$('rail-agents')).includes(label))
  assert.ok(content(a.$('mobile-scope-select')).includes(label))
  assert.ok(content(a.$('agent-inheritance-hint')).includes(label))
  assert.equal(a.$('agent-inheritance-hint').hidden,false)
  setValue(a.$('model-input-research-helper'),'p/explicit')
  assert.equal(a.$('agent-inheritance-hint').hidden,true,'live model editing immediately clears the inheritance hint')
  assert.ok(!content(a.$('rail-agents')).includes(label))
  assert.ok(!content(a.$('mobile-scope-select')).includes(label))
  noPublish(a)
})

for (const config of [{model:'p/explicit',inheritModelFrom:'session'},{model:'',inheritModelFrom:'orchestrator'},{inheritModelFrom:'unknown'}]) test('explicit model presence and unknown inheritance do not claim valid inheritance: '+JSON.stringify(config), async()=>{
  const a=await harness({text:JSON.stringify({agents:{custom:config}})})
  assert.ok(!content(a.$('rail-agents')).includes('继承'))
  assert.ok(!content(a.$('mobile-scope-select')).includes('继承'))
  assert.equal(a.$('agent-inheritance-hint').hidden,true)
  assert.equal(a.$('agent-inheritance-hint').textContent,'')
  if(config.model==='p/explicit') assert.ok(content(a.$('rail-agents')).includes('p/explicit'))
  assert.equal(a.patchBodies().length,0)
})

test('switching back to explicit model does not write a lingering inheritance value', async () => {
  const a = await start()
  fill(a)
  setValue(a.$('add-agent-mode'),'inherit',{change:true})
  setValue(a.$('add-agent-inherit'),'session',{change:true})
  setValue(a.$('add-agent-mode'),'model',{change:true})
  await submit(a); await a.save()
  assert.deepEqual(last(a).agents['research-helper'],{model:'p/new'})
})

test('empty/invalid/reserved/builtin/default/alias/ACP IDs and missing model are rejected inline with no mutation', async () => {
  const a = await start()
  for (const id of ['', '2bad', 'bad.name', 'bad name', '__proto__','prototype','constructor','orchestrator','explorer','oracle','designer','fixer','observer','council','councillor','councillor-any','explore','librarian','frontend-ui-ux-engineer','document-writer','lark-operator','claude']) {
    fill(a,id)
    await submit(a)
    assert.equal(a.$('add-agent-id-error').hidden,false,id)
    assert.equal(a.$('add-agent-modal').open,true)
  }
  fill(a,'research-helper','   '); await submit(a)
  assert.equal(a.$('add-agent-model-error').hidden,false)
  setValue(a.$('add-agent-mode'),'inherit',{change:true}); await submit(a)
  assert.equal(a.$('add-agent-inherit-error').hidden,false)
  setValue(a.$('add-agent-inherit'),'designer',{change:true}); await submit(a)
  assert.equal(a.$('add-agent-inherit-error').hidden,false)
  await a.save()
  assert.equal(getCount(a),1)
  assert.equal(a.patchBodies().length,0)
})

test('trimmed existing ordinary/ACP names collide; native-incompatible toString is rejected; research-helper remains valid', async () => {
  const a = await start({text:'{"agents":{" custom ":{}},"acpAgents":{" other ":{}}}'})
  for (const id of ['custom','other']) { fill(a,id); await submit(a); assert.equal(a.$('add-agent-id-error').hidden,false) }
  fill(a,'toString'); await submit(a)
  assert.match(a.$('add-agent-id-error').textContent,/3\.0\.8 不支持此角色名称/)
  assert.equal(a.patchBodies().length,0)
  fill(a,'research-helper'); await submit(a); await a.save()
  assert.deepEqual(last(a).agents['research-helper'],{model:'p/new'})
})

for (const name of ['toString','hasOwnProperty','valueOf','isPrototypeOf','toLocaleString','propertyIsEnumerable']) test(`native-incompatible ${name} is rejected by helper and actual form without saving or metadata lookup`, async () => {
  const input={id:` ${name} `,mode:'model',model:'p/a',description:''}
  assert.throws(()=>validateNewAgent('{}',input,[]),/3\.0\.8 不支持此角色名称/)
  const a=await start()
  fill(a,` ${name} `)
  await submit(a); await a.save()
  assert.match(a.$('add-agent-id-error').textContent,/3\.0\.8 不支持此角色名称/)
  assert.equal(a.$('add-agent-modal').open,true)
  assert.equal(a.$('add-agent-id').value,` ${name} `)
  assert.equal(a.patchBodies().length,0)
  assert.equal(getCount(a),1)
  noPublish(a)
})

for (const name of ['ToString','HasOwnProperty','ValueOf','IsPrototypeOf','ToLocaleString','PropertyIsEnumerable']) test(`safe case variant ${name} remains a valid custom name`, async () => {
  assert.equal(validateNewAgent('{}',{id:name,mode:'model',model:'p/a',description:''},[]).id,name)
  const a=await start()
  fill(a,name); await submit(a); await a.save()
  assert.deepEqual(last(a).agents[name],{model:'p/new'})
  assert.equal(a.$('add-agent-modal').open,false)
  noPublish(a)
})

test('fresh target metadata reserves role names, including trim collisions', async () => {
  const a = await start({metadata:()=>({ok:true,targetAgentNames:[' target-only ']})})
  fill(a,'target-only'); await submit(a); await a.save()
  assert.match(a.$('add-agent-id-error').textContent,/目标配置已使用/)
  assert.equal(a.patchBodies().length,0)
  assert.equal(a.$('add-agent-id').value,'target-only')
})

test('cancel causes zero mutation, including mode changes', async () => {
  const a = await start()
  fill(a)
  setValue(a.$('add-agent-mode'),'inherit',{change:true})
  a.$('add-agent-cancel').click(); await a.save()
  assert.equal(a.patchBodies().length,0); assert.equal(getCount(a),1)
  a.$('add-agent-btn').click()
  assert.equal(a.$('add-agent-model').value,'')
  assert.equal(a.$('add-agent-id').value,'')
})

test('existing model combobox suggestions fill the form without writing until confirmation', async () => {
  const a=await start()
  setValue(a.$('add-agent-id'),'catalog-helper')
  const model=a.$('add-agent-model')
  model.dispatchEvent(makeEvent('keydown',{key:'ArrowDown'}))
  model.dispatchEvent(makeEvent('keydown',{key:'Enter'}))
  const chosen=model.value
  assert.ok(chosen.trim())
  assert.equal(a.patchBodies().length,0)
  await submit(a); await a.save()
  assert.equal(last(a).agents['catalog-helper'].model,chosen)
})

test('inserting into agents preserves every previous byte, including comments, unknown keys and trailing commas', async () => {
  const a = await start()
  fill(a); await submit(a); await a.save()
  const inserted = '"research-helper": {"model":"p/new"},'
  assert.equal(a.patchBodies().at(-1).text.replace(inserted,''),text)
})

for (const initial of ['/* { */ {"acpAgents":{"other":{}},"unknown":[1,2,],} // tail', '{/* empty root */}']) test('absent agents is locally inserted without serializing the document: '+initial, async () => {
  const a = await start({text:initial})
  fill(a); await submit(a); await a.save()
  const inserted = '"agents": {"research-helper":{"model":"p/new"}}'+(Object.keys(parseNative(initial)).length?',':'')
  assert.equal(a.patchBodies().at(-1).text.replace(inserted,''),initial)
})

for (const key of ['agents','acpAgents']) for (const value of [null,[],1]) test(`${key}=${JSON.stringify(value)} is rejected without overwriting`, async () => {
  const a = await start({text:JSON.stringify({[key]:value})})
  fill(a); await submit(a); await a.save()
  assert.match(a.$('add-agent-form-error').textContent,/不是对象/)
  assert.equal(a.patchBodies().length,0)
})

for (const response of [{ok:true},{ok:true,targetAgentNames:null},{ok:true,targetAgentNames:[1]},{ok:false,error:{code:'UNAVAILABLE',reason:'metadata failed'}}]) test('unconfirmed metadata preserves all inputs and allows retry: '+JSON.stringify(response), async () => {
  let success=false
  const a = await start({metadata:()=>success?{ok:true,targetAgentNames:[]}:response})
  fill(a); setValue(a.$('add-agent-description'),' keep ')
  await submit(a); await a.save()
  assert.equal(a.patchBodies().length,0)
  assert.equal(a.$('add-agent-form-error').hidden,false)
  assert.equal(a.$('add-agent-id').value,'research-helper')
  assert.equal(a.$('add-agent-model').value,'p/new')
  assert.equal(a.$('add-agent-description').value,' keep ')
  assert.equal(a.$('add-agent-submit').disabled,false)
  success=true; await submit(a); await a.save()
  assert.equal(last(a).agents['research-helper'].description,' keep ')
})

test('metadata await uses newest local text/settings without accepting remote draft; duplicate submit is single flight', async () => {
  const gate=deferred()
  const a=await start({metadata:()=>gate.promise})
  fill(a)
  await submit(a); await submit(a)
  assert.equal(getCount(a),2)
  setValue(a.$('model-input-designer'),'p/edited-during-read')
  a.$('toggle-claude-guard').click()
  gate.resolve({ok:true,targetAgentNames:[],revision:999,draft:{text:'{}'},settings:{claudeGuardEnabled:false}})
  await tick(); await a.save()
  assert.equal(last(a).agents.designer.model,'p/edited-during-read')
  assert.equal(last(a).agents['research-helper'].model,'p/new')
  assert.equal(a.patchBodies().at(-1).settings.claudeGuardEnabled,true)
  assert.equal(Object.keys(last(a).agents).filter(k=>k==='research-helper').length,1)
  noPublish(a)
})

test('a duplicate introduced locally while metadata is pending is rechecked and never overwritten', async () => {
  const gate=deferred(), a=await start({metadata:()=>gate.promise})
  fill(a); await submit(a)
  a.$('open-raw-btn').click()
  setValue(a.$('raw-jsonc-textarea'),'{"agents":{"research-helper":{"model":"keep"}}}')
  a.$('raw-apply-btn').click()
  gate.resolve({ok:true,targetAgentNames:[]}); await tick(); await a.save()
  assert.equal(last(a).agents['research-helper'].model,'keep')
  assert.equal(a.$('add-agent-id-error').hidden,false)
  assert.equal(a.$('add-agent-modal').open,true)
})

test('cancel during metadata read prevents a late create', async () => {
  const gate=deferred(), a=await start({metadata:()=>gate.promise})
  fill(a); await submit(a); a.$('add-agent-cancel').click()
  gate.resolve({ok:true,targetAgentNames:[]}); await tick(); await a.save()
  assert.equal(a.patchBodies().length,0)
})

test('unfinished typed fields block creation before and after metadata await without discarding their text', async () => {
  const gate=deferred(), a=await start({metadata:()=>gate.promise})
  fill(a)
  const temperature=a.$('field-agents-designer-temperature')
  assert.ok(temperature)
  setValue(temperature,'-',{change:true})
  await submit(a)
  assert.match(a.$('add-agent-form-error').textContent,/未完成/)
  assert.equal(getCount(a),1)
  setValue(temperature,'0.7',{change:true})
  await submit(a)
  const latestTemp=a.$('field-agents-designer-temperature')
  setValue(latestTemp,'-',{change:true})
  gate.resolve({ok:true,targetAgentNames:[]}); await tick(); await a.save()
  assert.match(a.$('add-agent-form-error').textContent,/未完成/)
  assert.equal(last(a).agents['research-helper'],undefined)
  assert.equal(latestTemp.value,'-')
})

for (const failure of ['STALE_REVISION','SAVE_FAILED']) test(`${failure} arriving during metadata read blocks creation and keeps form`, async () => {
  const gate=deferred()
  const a=await start({metadata:()=>gate.promise,reply:({route})=>route==='/workbench/draft'?{ok:false,error:{code:failure,reason:'save failed'}}:null})
  fill(a); await submit(a)
  setValue(a.$('model-input-designer'),'p/newer')
  await a.save()
  gate.resolve({ok:true,targetAgentNames:[]}); await tick()
  assert.match(a.$('add-agent-form-error').textContent,/保存失败或冲突/)
  assert.equal(a.$('add-agent-modal').open,true)
  assert.equal(a.$('add-agent-id').value,'research-helper')
  assert.ok(a.patchBodies().every(body=>!Object.hasOwn(parseNative(body.text).agents,'research-helper')))
  const reads=getCount(a); await submit(a)
  assert.equal(getCount(a),reads,'blocked state is checked before another metadata read')
})

test('structure changed during metadata await is rejected without overwriting local malformed structure', async () => {
  const gate=deferred(), a=await start({metadata:()=>gate.promise})
  fill(a); await submit(a)
  a.$('open-raw-btn').click(); setValue(a.$('raw-jsonc-textarea'),'{"agents":null,"keep":1}'); a.$('raw-apply-btn').click()
  gate.resolve({ok:true,targetAgentNames:[]}); await tick(); await a.save()
  assert.deepEqual(last(a),{agents:null,keep:1})
  assert.match(a.$('add-agent-form-error').textContent,/不是对象/)
})
