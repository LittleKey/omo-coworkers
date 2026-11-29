import { execFile } from 'node:child_process';
import path from 'node:path';

const TTL = 60_000, TIMEOUT = 18_000, MAX_BYTES = 1024 * 1024;
const failure = code => Object.assign(new Error(code), { catalogCode: code });
const component = value => typeof value === 'string' && value.length > 0
  && value.length <= 1024 && !/[\s\u0000-\u001f\u007f]/u.test(value);
const modelId = value => component(value) && /^[^/]+\/.+$/u.test(value);

function runDefault(args, { context, signal }) {
  return new Promise((resolve, reject) => {
    execFile('opencode', args, {
      cwd: context, signal, shell: false, timeout: TIMEOUT,
      maxBuffer: MAX_BYTES, encoding: 'utf8', killSignal: 'SIGKILL',
    }, (error, stdout) => {
      if (error) reject(failure(error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
        ? 'output-limit' : error.killed || error.name === 'AbortError' ? 'timeout' : 'cli-failed'));
      else resolve(stdout);
    });
  });
}

export function createModelCatalog({ runCli = runDefault, now = Date.now } = {}) {
  const caches = new Map(), flights = new Map(), controllers = new Set();
  let disposed = false;
  function empty(directory, status = 'unbound') {
    return {
      ok: true, models: [], status, source: 'host-cli', provenance: 'unverified',
      fetchedAt: null, receivedAt: null, diagnostics: [],
      context: { kind: 'host-cli', verified: false },
      binding: { state: 'unbound', transport: 'host-cli', location: 'unverified', nativeTarget: 'unverified' },
      catalogContext: { requestedDirectory: directory, selectionSource: 'panel-claim',
        transport: 'host-cli', locationMatch: false, publisherIdentity: 'unattested' },
      runtimeBinding: { configRoot: 'unverified', applied: 'unverified' },
      refresh: { kind: 'cli', upstreamForced: false },
      cache: { hit: false, ttlMs: TTL }, error: null,
    };
  }
  async function load(directory) {
    const controller = new AbortController();
    controllers.add(controller);
    let timer, rejectDeadline;
    const deadline = new Promise((_, reject) => { rejectDeadline = reject; });
    const abort = () => rejectDeadline(failure('timeout'));
    controller.signal.addEventListener('abort', abort, { once: true });
    timer = setTimeout(() => controller.abort(), TIMEOUT);
    async function command(args) {
      const output = await Promise.race([
        Promise.resolve().then(() => {
          if (controller.signal.aborted) throw failure('timeout');
          return runCli(args, { context: directory, timeoutMs: TIMEOUT,
            maxBytes: MAX_BYTES, signal: controller.signal });
        }), deadline,
      ]);
      if (typeof output !== 'string') throw failure('malformed-output');
      if (Buffer.byteLength(output) > MAX_BYTES) throw failure('output-limit');
      return output;
    }
    const value = empty(directory, 'unavailable');
    const diagnostic = (phase, error) => `${phase}:${[
      'timeout', 'output-limit', 'malformed-output', 'location-mismatch',
    ].includes(error?.catalogCode) ? error.catalogCode : 'cli-failed'}`;
    try {
      const [models, variants] = await Promise.allSettled([
        command(['models']), command(['api', 'GET',
          `/api/model?${new URLSearchParams({ 'location[directory]': directory })}`]),
      ]);
      let ids = [];
      try {
        if (models.status === 'rejected') throw models.reason;
        ids = [...new Set(models.value.split(/\r?\n/u).map(s => s.trim())
          .filter(s => !s.startsWith('#') && modelId(s)))];
        if (!ids.length) throw failure('malformed-output');
      } catch (error) { value.diagnostics.push(diagnostic('models', error)); }
      const byId = new Map(ids.map(id => {
        const slash = id.indexOf('/');
        return [id, { providerID: id.slice(0, slash), id: id.slice(slash + 1), variants: [] }];
      }));
      try {
        if (variants.status === 'rejected') throw variants.reason;
        let parsed;
        try { parsed = JSON.parse(variants.value); }
        catch { throw failure('malformed-output'); }
        if (!Array.isArray(parsed?.data)) throw failure('malformed-output');
        // Lexical Linux path equality only: no filesystem/realpath authority.
        const location = parsed?.location?.directory;
        if (typeof location !== 'string' || location.length > 4096
          || !path.isAbsolute(location) || /[\u0000-\u001f\u007f]/u.test(location)
          || path.normalize(location) !== path.normalize(directory))
          throw failure('location-mismatch');
        for (const entry of parsed.data) {
          const id = entry?.id ?? entry?.modelID;
          if (!component(entry?.providerID) || entry.providerID.includes('/')
            || !component(id) || !Array.isArray(entry.variants)) continue;
          const model = byId.get(`${entry.providerID}/${id}`);
          if (model) model.variants = [...new Set([...model.variants,
            ...entry.variants.map(v => v?.id).filter(component)])];
        }
      } catch (error) { value.diagnostics.push(diagnostic('variants', error)); }
      value.models = [...byId.values()];
      value.status = ids.length ? 'available' : 'unavailable';
      value.fetchedAt = value.receivedAt = now();
      if (value.diagnostics.length) value.error = { code: 'CATALOG_INCOMPLETE' };
      if (!disposed && !value.diagnostics.length) {
        caches.delete(directory); caches.set(directory, { value, at: now() });
        while (caches.size > 16) caches.delete(caches.keys().next().value);
      } else caches.delete(directory);
      return value;
    } finally {
      clearTimeout(timer); controller.signal.removeEventListener('abort', abort);
      controllers.delete(controller);
    }
  }
  return {
    async get({ directory, refresh = false } = {}) {
      if (typeof directory !== 'string' || !directory.length || directory.length > 4096
        || !path.isAbsolute(directory) || /[\u0000-\u001f\u007f]/u.test(directory))
        return empty(null);
      if (disposed) return empty(directory);
      if (flights.has(directory)) return structuredClone(await flights.get(directory));
      const cached = caches.get(directory), age = cached ? now() - cached.at : Infinity;
      if (!refresh && cached && age >= 0 && age < TTL) {
        caches.delete(directory); caches.set(directory, cached);
        return { ...structuredClone(cached.value), cache: { hit: true, ttlMs: TTL } };
      }
      // Bound active directories independently of the completed-result LRU.
      // Existing flights remain coalescible; excess work is neither queued nor
      // allowed to evict/abort another panel's active request.
      if (flights.size >= 16) {
        const value = empty(directory, 'unavailable');
        value.diagnostics = ['catalog:busy'];
        value.error = { code: 'CATALOG_BUSY' };
        return value;
      }
      const pending = load(directory).finally(() => flights.delete(directory));
      flights.set(directory, pending);
      return structuredClone(await pending);
    },
    async dispose() {
      disposed = true; caches.clear();
      for (const controller of controllers) controller.abort();
      await Promise.allSettled([...flights.values()]);
    },
  };
}
