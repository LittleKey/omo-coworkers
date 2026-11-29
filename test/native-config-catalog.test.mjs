import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createModelCatalog } from '../openchamber/service/model-catalog.mjs';
import { createService } from '../openchamber/service/main.mjs';
import { modelId } from '../openchamber/panel/model.js';

const response = (directory) => JSON.stringify({ location: { directory }, data: [{ providerID: 'magpie', modelID: 'agy/model/name',
  variants: [{ id: 'high' }, { id: 'high' }, { id: 'opaque/slash' }] }] });
function fixture(options = {}) {
  const calls = [];
  const catalog = createModelCatalog({ ...options, runCli: options.runCli ?? (async (args, opts) => {
    calls.push({ args, ...opts });
    return args.length === 1 ? 'magpie/agy/model/name\nmagpie/agy/model/name\n# comment\n' : response(opts.context);
  }) });
  return { catalog, calls };
}
test('fixed legacy commands, opaque IDs, variants and unverified provenance', async () => {
  const { catalog, calls } = fixture();
  assert.equal((await catalog.get()).status, 'unbound');
  assert.equal(calls.length, 0);
  const result = await catalog.get({ directory: '/A' });
  assert.deepEqual(calls.map(c => c.args), [['models'], ['api', 'GET', '/api/model?location%5Bdirectory%5D=%2FA']]);
  assert.ok(calls.every(c => c.context === '/A' && c.timeoutMs === 18000 && c.maxBytes === 1048576));
  assert.equal(modelId(result.models[0]), 'magpie/agy/model/name');
  assert.deepEqual(result.models[0].variants, ['high', 'opaque/slash']);
  assert.equal(result.source, 'host-cli');
  assert.equal(result.context.verified, false);
  assert.equal(result.catalogContext.locationMatch, false);
  await catalog.dispose();
});
test('cold/warm, per-directory coalescing, forced refresh, expiry and LRU16', async () => {
  let time = 0;
  const { catalog, calls } = fixture({ now: () => time });
  await Promise.all([catalog.get({ directory: '/A' }), catalog.get({ directory: '/A', refresh: true })]);
  assert.equal(calls.length, 2);
  assert.equal((await catalog.get({ directory: '/A' })).cache.hit, true);
  await Promise.all([catalog.get({ directory: '/A', refresh: true }), catalog.get({ directory: '/A', refresh: true })]);
  assert.equal(calls.length, 4);
  time = 60000; await catalog.get({ directory: '/A' }); assert.equal(calls.length, 6);
  for (let i = 0; i < 16; i++) await catalog.get({ directory: `/d${i}` });
  await catalog.get({ directory: '/A' }); assert.equal(calls.length, 40);
  await catalog.dispose();
});
test('cross-directory concurrent results cannot cross panel contexts', async () => {
  const catalog = createModelCatalog({ runCli: async (args, { context }) =>
    args.length === 1 ? `p/${context.slice(1)}` : JSON.stringify({ location: { directory: context }, data: [] }) });
  const [a, b] = await Promise.all(['/A', '/B'].map(directory => catalog.get({ directory })));
  assert.equal(modelId(a.models[0]), 'p/A'); assert.equal(modelId(b.models[0]), 'p/B');
  assert.equal(a.catalogContext.requestedDirectory, '/A');
  assert.equal(b.catalogContext.requestedDirectory, '/B');
  await catalog.dispose();
});
test('at most sixteen active directories; excess fails busy without queue or eviction', async () => {
  const releases = [];
  let calls = 0;
  const { catalog } = fixture({ runCli: (args, { context }) => {
    calls++;
    return new Promise(resolve => releases.push(() =>
      resolve(args.length === 1 ? 'p/a' : JSON.stringify({ location: { directory: context }, data: [] }))));
  } });
  const pending = Array.from({ length: 16 }, (_, i) => catalog.get({ directory: `/d${i}` }));
  await Promise.resolve();
  assert.equal(calls, 32);
  const same = catalog.get({ directory: '/d0', refresh: true });
  for (let i = 0; i < 20; i++) {
    const busy = await catalog.get({ directory: `/excess${i}` });
    assert.deepEqual(busy.diagnostics, ['catalog:busy']);
    assert.equal(busy.error.code, 'CATALOG_BUSY');
    assert.equal(busy.catalogContext.requestedDirectory, `/excess${i}`);
  }
  assert.equal(calls, 32);
  releases.splice(0).forEach(release => release());
  const results = await Promise.all([...pending, same]);
  assert.ok(results.every(result => result.status === 'available'));
  const next = catalog.get({ directory: '/new' });
  await Promise.resolve();
  assert.equal(calls, 34);
  releases.splice(0).forEach(release => release());
  assert.equal((await next).status, 'available');
  await catalog.dispose();
});
test('official Model.Info id takes precedence over a different modelID alias', async () => {
  const { catalog } = fixture({ runCli: async (args, { context }) => args.length === 1
    ? 'magpie/agy/model/name\nmagpie/underlying/alias'
    : JSON.stringify({ location: { directory: context }, data: [{ providerID: 'magpie', id: 'agy/model/name',
      modelID: 'underlying/alias', variants: [{ id: 'high' }] }] }) });
  const result = await catalog.get({ directory: '/A' });
  assert.deepEqual(result.models.find(m => m.id === 'agy/model/name').variants, ['high']);
  assert.deepEqual(result.models.find(m => m.id === 'underlying/alias').variants, []);
  await catalog.dispose();
});
test('API query encodes special directory characters and A/B same model variants stay isolated', async () => {
  const directories = ['/A space/&?#中文+%', '/B space/&?#中文+%'];
  const { catalog } = fixture({ runCli: async (args, { context }) => {
    if (args.length === 1) return 'p/opaque/model';
    assert.equal(args[2], `/api/model?${new URLSearchParams({ 'location[directory]': context })}`);
    const query = new URL(args[2], 'http://fixture.invalid').searchParams;
    assert.deepEqual([...query], [['location[directory]', context]]);
    return JSON.stringify({ location: { directory: query.get('location[directory]') },
      data: [{ providerID: 'p', id: 'opaque/model', variants: [{ id: context === directories[0] ? 'A' : 'B' }] }] });
  } });
  const [a, b] = await Promise.all(directories.map(directory => catalog.get({ directory })));
  assert.deepEqual(a.models[0].variants, ['A']);
  assert.deepEqual(b.models[0].variants, ['B']);
  assert.deepEqual((await catalog.get({ directory: directories[0] })).models[0].variants, ['A']);
  await catalog.dispose();
});
test('missing/mismatched Location cannot merge or cache variants; failed refresh cannot pollute contexts', async () => {
  let location = { directory: '/A' }, calls = 0;
  const { catalog } = fixture({ runCli: async args => {
    calls++;
    return args.length === 1 ? 'p/shared' : JSON.stringify({ location,
      data: [{ providerID: 'p', id: 'shared', variants: [{ id: 'wrong-if-B' }] }] });
  } });
  assert.deepEqual((await catalog.get({ directory: '/A' })).models[0].variants, ['wrong-if-B']);
  for (const bad of [undefined, {}, { directory: '/B' }, { directory: 'A' }, { directory: '/A\n' }]) {
    location = bad;
    const result = await catalog.get({ directory: '/A', refresh: true });
    assert.deepEqual(result.models, [{ providerID: 'p', id: 'shared', variants: [] }]);
    assert.deepEqual(result.diagnostics, ['variants:location-mismatch']);
    const count = calls;
    assert.equal((await catalog.get({ directory: '/A' })).cache.hit, false);
    assert.equal(calls, count + 2);
  }
  location = { directory: '/A' };
  const b = await catalog.get({ directory: '/B' });
  assert.deepEqual(b.models[0].variants, []);
  assert.deepEqual(b.diagnostics, ['variants:location-mismatch']);
  const a = await catalog.get({ directory: '/A' });
  assert.deepEqual(a.diagnostics, []);
  assert.deepEqual(a.models[0].variants, ['wrong-if-B']);
  await catalog.dispose();
});
test('Linux lexical normalized equivalent location accepted and empty variants/data cache successfully', async () => {
  for (const data of [[], [{ providerID: 'p', id: 'a/b', variants: [] }]]) {
    const { catalog } = fixture({ runCli: async args => args.length === 1 ? 'p/a/b'
      : JSON.stringify({ location: { directory: '/root/project/' }, data }) });
    const result = await catalog.get({ directory: '/root/other/../project//' });
    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual(result.models[0].variants, []);
    assert.equal(result.catalogContext.requestedDirectory, '/root/other/../project//');
    assert.equal(result.catalogContext.locationMatch, false);
    assert.equal((await catalog.get({ directory: '/root/other/../project//' })).cache.hit, true);
    await catalog.dispose();
  }
});
test('malformed, oversized, failed commands are diagnosed and never cached', async () => {
  for (const bad of [null, 'x'.repeat(1048577), 'not-json', new Error('private-details')]) {
    let calls = 0;
    const catalog = createModelCatalog({ runCli: async args => {
      calls++; if (args.length === 1) return 'p/a';
      if (bad instanceof Error) throw bad; return bad;
    } });
    const result = await catalog.get({ directory: '/A' });
    assert.equal(result.models.length, 1); assert.equal(result.diagnostics.length, 1);
    assert.ok(!JSON.stringify(result).includes('private-details'));
    await catalog.get({ directory: '/A' }); assert.equal(calls, 4);
    await catalog.dispose();
  }
});
test('dispose aborts both commands and prevents new work', async () => {
  const signals = [];
  const catalog = createModelCatalog({ runCli: (_, { signal }) => {
    signals.push(signal); return new Promise(() => {});
  } });
  const pending = catalog.get({ directory: '/A' });
  await new Promise(resolve => setImmediate(resolve));
  await catalog.dispose(); await pending;
  assert.equal(signals.length, 2); assert.ok(signals.every(s => s.aborted));
  assert.equal((await catalog.get({ directory: '/A' })).status, 'unbound');
});
test('both concurrent commands share one 18 second deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { catalog } = fixture({ runCli: () => new Promise(() => {}) });
  const pending = catalog.get({ directory: '/A' });
  await Promise.resolve();
  t.mock.timers.tick(18000);
  const result = await pending;
  assert.deepEqual(result.diagnostics, ['models:timeout', 'variants:timeout']);
  await catalog.dispose();
});
test('failed models command cannot expose variants-only models', async () => {
  const { catalog } = fixture({ runCli: async args => {
    if (args.length === 1) throw Error('offline'); return response('/A');
  } });
  const result = await catalog.get({ directory: '/A' });
  assert.deepEqual(result.models, []);
  assert.deepEqual(result.diagnostics, ['models:cli-failed']);
  await catalog.dispose();
});
test('mocked CLI through real HTTP service to panel projection; no SSE or publisher', async () => {
  const { catalog } = fixture();
  const server = createService({ token: 'fixture-token-long-enough', workbench: {}, catalog });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const result = await (await fetch(`http://127.0.0.1:${server.address().port}/models?directory=%2FA`,
      { headers: { authorization: ['Bearer', 'fixture-token-long-enough'].join(' ') } })).json();
    assert.equal(modelId(result.models[0]), 'magpie/agy/model/name');
    assert.equal(result.catalogContext.requestedDirectory, '/A');
    const source = fs.readFileSync(new URL('../openchamber/service/model-catalog.mjs', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /api\/event|fetchImpl|catalog-.*json|setContext/u);
    const plugin = fs.readFileSync(new URL('../openchamber/plugin/index.mjs', import.meta.url), 'utf8');
    assert.doesNotMatch(plugin, /[Pp]ublisher/u);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
