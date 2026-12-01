import test from 'node:test'
import assert from 'node:assert/strict'
import { harness, byClass, content, setValue } from './panel-harness.mjs'
import { parseNative } from '../openchamber/panel/model.js'
import { agentState, setAgentEnabled } from '../openchamber/panel/agent-state.js'
import { hasNativeAliasPrototypeCollision } from '../openchamber/panel/native-agent-name.js'

const acpLiteral = '"acpAgents": {"claude": {"command":" claude ","args":[" acp", "--flag", "--flag", ""],"env":{"MODEL":"model / literal", "EXTRA":" x "},"wrapperModel":"provider/wrapper","permissionMode":"ask","timeoutMs":1234,"custom":{"keep":true}},"antigravity":{"command":"agy","args":["acp"],"wrapperModel":"provider/agy"}}'
const original = (disabled = undefined) => `// retain this comment\n{"agents":{"explorer":{"model":"p/explorer"},"designer":{"model":"p/designer"},"observer":{"model":"p/observer"}},${acpLiteral}${disabled === undefined ? '' : ',"disabled_agents":'+JSON.stringify(disabled)},"unknown":{"x":" keep "}}`
function select(a, kind, name) {
  a.$('tab-roles').click()
  setValue(a.$('mobile-scope-select'), JSON.stringify([kind === 'acp' ? 'acpAgents' : 'agents', name]), { change: true })
}
const toggle = a => a.$('agent-enabled-toggle')
const latest = a => parseNative(a.patchBodies().at(-1).text)
const nav = (a, kind, name) => byClass(a.$(kind === 'acp' ? 'rail-acp' : 'rail-agents'), 'oc-rail-item').find(node => node.attributes['data-key'] === JSON.stringify([kind === 'acp' ? 'acpAgents' : 'agents', name]))
const publishes = a => a.calls.filter(c => c.method === 'POST' && c.path === '/workbench/operations')

test('native alias prototype compatibility covers Object.prototype exact names and leaves safe case variants alone', () => {
  for (const name of Object.getOwnPropertyNames(Object.prototype)) assert.equal(hasNativeAliasPrototypeCollision(name),true,name)
  for (const name of ['research-helper','ToString','hasownProperty','ValueOf','IsPrototypeOf','TolocaleString','PropertyIsEnumerable']) assert.equal(hasNativeAliasPrototypeCollision(name),false,name)
})

for (const name of ['toString','hasOwnProperty','valueOf','isPrototypeOf','toLocaleString','propertyIsEnumerable']) {
  for (const present of [false,true]) test(`unsupported native name ${name}, token ${present?'present':'absent'}: helper and actual controls never claim effective disabling`, async () => {
    const tokens=present?['keep',name,'keep',name,'observer']:['keep','keep','observer']
    for (const kind of ['agent','acp']) {
      const key=kind==='agent'?'agents':'acpAgents'
      const doc={ [key]: { [name]: kind==='acp'?{command:' agent ',args:[' x ','x'],env:{X:' y '},wrapperModel:'p/a'}:{model:'p/a'} }, disabled_agents:tokens }
      const original=JSON.stringify(doc)
      const state=agentState(doc,name,kind)
      assert.equal(state.disabled,false)
      assert.match(state.error,/3\.0\.8 不支持此角色名称/)
      assert.throws(()=>setAgentEnabled(doc,name,false,kind),/不能通过 disabled_agents 停用/)
      assert.throws(()=>setAgentEnabled(doc,name,true,kind),/不能通过 disabled_agents 停用/)
      assert.equal(JSON.stringify(doc),original)
      const a=await harness({text:original})
      select(a,kind,name)
      assert.equal(toggle(a).disabled,true)
      assert.match(content(toggle(a)),/3\.0\.8 不支持此角色名称/)
      assert.match(content(nav(a,kind,name)),/状态待核对/)
      assert.doesNotMatch(content(nav(a,kind,name)),/草稿已关闭|草稿启用/)
      toggle(a).click(); await a.save()
      assert.equal(a.patchBodies().length,0)
      a.$('open-raw-btn').click()
      assert.equal(a.$('raw-jsonc-textarea').value,original)
      assert.equal(publishes(a).length,0)
    }
  })
}

test('ACP default off preserves observer; re-enable changes only its disabled token and keeps all literal configuration', async () => {
  const a = await harness({ text: original() })
  select(a, 'acp', 'claude')
  assert.equal(toggle(a).getAttribute('aria-checked'), 'true')
  assert.match(content(toggle(a)), /发布并手动重载后生效，当前进程不受影响/)
  await a.save()
  assert.equal(a.patchBodies().length, 0, 'viewing does not materialize default disabled_agents')
  toggle(a).click(); await a.save()
  assert.deepEqual(latest(a).disabled_agents, ['observer', 'claude'])
  assert.equal(toggle(a).getAttribute('aria-checked'), 'false')
  assert.match(content(nav(a, 'acp', 'claude')), /草稿已关闭/)
  assert.ok(a.patchBodies().at(-1).text.includes(acpLiteral), 'entire ACP source subtree is byte-identical')
  assert.ok(a.patchBodies().at(-1).text.startsWith('// retain this comment\n'))
  toggle(a).click(); await a.save()
  assert.deepEqual(latest(a).disabled_agents, ['observer'])
  assert.equal(toggle(a).getAttribute('aria-checked'), 'true')
  assert.match(content(nav(a, 'acp', 'claude')), /ACP · 草稿启用/)
  assert.ok(a.patchBodies().at(-1).text.includes(acpLiteral))
  assert.deepEqual(latest(a).acpAgents, parseNative(original()).acpAgents)
  assert.equal(publishes(a).length, 0)
})

test('explicit empty disabled_agents stays explicit with no default observer added', async () => {
  const a = await harness({ text: original([]) })
  select(a, 'acp', 'antigravity')
  toggle(a).click(); await a.save()
  assert.deepEqual(latest(a).disabled_agents, ['antigravity'])
  toggle(a).click(); await a.save()
  assert.deepEqual(latest(a).disabled_agents, [])
  assert.equal(publishes(a).length, 0)
})

test('enabling ACP removes its duplicate tokens only, preserving unknown tokens, whitespace, case and order', async () => {
  const a = await harness({ text: original(['unknown','claude','CLAUDE',' claude ','unknown','claude','observer']) })
  select(a, 'acp', 'claude')
  assert.equal(toggle(a).getAttribute('aria-checked'), 'false')
  toggle(a).click(); await a.save()
  assert.deepEqual(latest(a).disabled_agents, ['unknown','CLAUDE',' claude ','unknown','observer'])
  assert.ok(a.patchBodies().at(-1).text.includes(acpLiteral))
})

test('ordinary alias display and enable use the same canonical disabled state without disturbing unrelated tokens', async () => {
  const a = await harness({ text: original(['x','librarian','explore','explorer','x','frontend-ui-ux-engineer','Observer']) })
  select(a, 'agent', 'explorer')
  assert.equal(toggle(a).getAttribute('aria-checked'), 'false')
  assert.match(content(nav(a, 'agent', 'explorer')), /草稿已关闭/)
  toggle(a).click(); await a.save()
  assert.deepEqual(latest(a).disabled_agents, ['x','x','frontend-ui-ux-engineer','Observer'])
  select(a, 'agent', 'designer')
  assert.equal(toggle(a).getAttribute('aria-checked'), 'false')
  toggle(a).click(); await a.save()
  assert.deepEqual(latest(a).disabled_agents, ['x','x','Observer'])
  assert.equal(publishes(a).length, 0)
})

test('ordinary role toggle preserves native default and observer renders disabled without a save', async () => {
  const a = await harness({ text: original() })
  select(a, 'agent', 'observer')
  assert.equal(toggle(a).getAttribute('aria-checked'), 'false')
  assert.equal(a.patchBodies().length, 0)
  select(a, 'agent', 'designer'); toggle(a).click(); await a.save()
  assert.deepEqual(latest(a).disabled_agents, ['observer', 'designer'])
})

for (const bad of [null, {}, 'claude', ['claude', 1]]) test(`malformed disabled_agents ${JSON.stringify(bad)} is never silently repaired`, async () => {
  const a = await harness({ text: original(bad) })
  for (const [kind,name] of [['acp','claude'],['agent','designer']]) {
    select(a, kind, name)
    assert.equal(toggle(a).disabled, true)
    assert.match(content(toggle(a)), /必须是字符串数组/)
    assert.match(content(nav(a, kind, name)), /状态待核对/)
    toggle(a).click(); await a.save()
    assert.equal(a.patchBodies().length, 0)
  }
  a.$('open-raw-btn').click()
  assert.equal(a.$('raw-jsonc-textarea').value, original(bad))
  assert.equal(publishes(a).length, 0)
})

test('ordinary alias keys canonicalize, while ACP names trim and preserve case', async () => {
  const a = await harness({ text: JSON.stringify({ agents: { librarian: { model: 'p/a' } }, acpAgents: { ' Claude ': { command: 'claude' } }, disabled_agents: ['explore', 'Claude', 'claude', 'keep'] }) })
  select(a, 'agent', 'librarian')
  assert.equal(toggle(a).getAttribute('aria-checked'), 'false')
  toggle(a).click(); await a.save()
  assert.deepEqual(latest(a).disabled_agents, ['Claude', 'claude', 'keep'])
  select(a, 'acp', ' Claude ')
  assert.equal(toggle(a).getAttribute('aria-checked'), 'false')
  toggle(a).click(); await a.save()
  assert.deepEqual(latest(a).disabled_agents, ['claude', 'keep'])
  toggle(a).click(); await a.save()
  assert.deepEqual(latest(a).disabled_agents, ['claude', 'keep', 'Claude'])
  assert.deepEqual(latest(a).acpAgents, { ' Claude ': { command: 'claude' } })
})

test('native protected names and ACP alias names do not pretend a disable can take effect', async () => {
  const a = await harness({ text: JSON.stringify({ agents: { orchestrator: { model: 'p/a' } }, acpAgents: { explore: { command: 'agent' } }, disabled_agents: ['orchestrator', 'explore'] }) })
  select(a, 'agent', 'orchestrator')
  assert.equal(toggle(a).getAttribute('aria-checked'), 'true')
  assert.equal(toggle(a).disabled, true)
  assert.match(content(toggle(a)), /受原生运行时保护/)
  select(a, 'acp', 'explore')
  assert.equal(toggle(a).getAttribute('aria-checked'), 'true', 'runtime does not canonicalize an ACP name')
  assert.equal(toggle(a).disabled, true)
  assert.match(content(toggle(a)), /无法通过原生禁用列表关闭/)
  await a.save()
  assert.equal(a.patchBodies().length, 0)
})
