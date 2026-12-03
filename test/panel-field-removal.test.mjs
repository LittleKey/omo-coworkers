import test from 'node:test'
import assert from 'node:assert/strict'
import { editField } from '../openchamber/panel/fields.js'
import { parseNative } from '../openchamber/panel/model.js'
import { harness, byClass, byTag, button, absentNode } from './panel-harness.mjs'

const path=['council','presets','review']
const prefix='{"agents":{"explorer":{}},"council":{"default_preset":"review","presets":{"review":'
const suffix='}}}'
const orders=[['1','3','2'],['z','2','a','1'],['z','a','m'],['only']]
const member=key=>({model:`p/${key}`,options:{a:1,b:2},prompt:'comma, braces{} and quote"'})
for(const keys of orders)for(const trailing of [false,true])for(const comments of [false,true])for(const removed of keys){
  test(`span deletion ${JSON.stringify(keys)} remove=${removed} trailing=${trailing} comments/CRLF=${comments}`,()=>{
    const pieces=keys.map((key,index)=>({
      before:comments?`\r\n /* before ${key} */ `:'',
      field:JSON.stringify(key)+':'+JSON.stringify(member(key)),
      after:comments?` /* after ${key} */ `:'',
      comma:index<keys.length-1||trailing?',':'',
      tail:comments?` // tail ${key}\r\n`:'',
    }))
    const join=parts=>prefix+'{'+parts.map(p=>p.before+p.field+p.after+p.comma+p.tail).join('')+'}'+suffix
    const source=join(pieces), index=keys.indexOf(removed)
    const expected=structuredClone(pieces);expected[index].field=''
    if(expected[index].comma)expected[index].comma=''
    else if(index>0)expected[index-1].comma=''
    const result=editField(source,[...path,removed],undefined,{remove:true})
    assert.equal(result,join(expected),'only the property span and its source-adjacent separator change')
    assert.deepEqual(parseNative(result).council.presets.review,Object.fromEntries(keys.filter(k=>k!==removed).map(k=>[k,member(k)])))
    let empty=source
    for(const key of keys.toReversed())empty=editField(empty,[...path,key],undefined,{remove:true})
    assert.deepEqual(parseNative(empty).council.presets.review,{})
  })
}

test('actual Council numeric member removal sends a valid PATCH and removes the intended member',async()=>{
  const text='{"agents":{"explorer":{}},"council":{"default_preset":"review","presets":{"review":{"1":{"model":"p/one"},"3":{"model":"p/three"},"2":{"model":"p/two"}}}}}'
  const a=await harness({text})
  byClass(a.$('rail-council'),'oc-rail-item').find(n=>n.attributes['data-key']===JSON.stringify(path)).click()
  const card=byClass(a.pane(),'oc-card').find(n=>byTag(n,'h3').some(title=>title.textContent==='2'))
  assert.ok(card,'numeric member card visible')
  button(card,'从花名册移除').click();await a.save()
  assert.equal(a.patchBodies().length,1)
  assert.deepEqual(parseNative(a.patchBodies()[0].text).council.presets.review,{'1':{model:'p/one'},'3':{model:'p/three'}})
  absentNode(a.$('council-model-2'))
  assert.match(a.$('draft-status-badge').textContent,/已保存/)
})
