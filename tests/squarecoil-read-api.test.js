const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../Code.js'), 'utf8');
const api = 'https://app.squarecoil.com/api';
const project = '/projects/project-a/design-orders';
const old = { id: 'old', displayId: '251785-D2' };
const current = { id: 'current', displayId: '251785-D11' };
const route = project + '/current/documents';
const production = { id: 'production', name: 'shop.pdf', mimeType: 'application/pdf', designType: 'artwork', scopeId: null, createdAt: '2026-11-29' };

function loadApi(routes, access = 'read', properties = { SQUARECOIL_API_KEY: 'test-key' }) {
  const calls = [];
  const cache = new Map();
  const context = vm.createContext({
    console: { warn() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => properties[key] || null }) },
    CacheService: { getScriptCache: () => cache },
    Utilities: { base64Encode: bytes => Buffer.from(bytes).toString('base64') },
    UrlFetchApp: { fetch(url, options) {
      calls.push({ url, method: options.method, authorization: options.headers?.Authorization });
      const body = url === api + '/api-key' ? { key: { access } } : routes[url];
      assert.notEqual(body, undefined, url);
      return {
        getResponseCode: () => body.status || 200,
        getContentText: () => JSON.stringify(body),
        getBlob: () => ({ getBytes: () => Buffer.from(body.pdf) }),
      };
    } },
  });
  vm.runInContext(source, context);
  context.getCachedSquarecoilFile_ = () => null;
  context.saveSquarecoilApiCache_ = () => {};
  cache.put = (key, value) => cache.set(key, value);
  return { context, calls, cache };
}

const lookupUrl = api + '/projects?q=261446';

test('Assembly can look up an exact SquareCoil job and resolve timer selections using only the read API', () => {
  const name = 'Western Pine Development - Forge Wellness & Recovery';
  const { context, calls, cache } = loadApi({
    [lookupUrl]: { projects: [{ displayId: '2614460', name: 'Wrong project' }, { id: 'project-a', displayId: 261446, name }] },
  });
  cache.set('squarecoil_job_261446', JSON.stringify({ success: true, found: false }));
  context.resolveActor = () => ({ department: 'Assembly' });
  context.json = value => value;
  const result = context.routeGet({ parameter: { action: 'lookupSquarecoilJob', jobNum: '261446', token: 'session' } });
  assert.equal(result.success, true);
  assert.equal(result.job.jobNum, '261446');
  assert.equal(result.job.name, name);
  for (const source of ['other', 'saved']) {
    assert.equal(context.resolveJobTimeSelection_({ department: 'Assembly' }, { jobNum: '261446', source }).jobName, name);
  }
  assert.deepEqual(calls.map(call => call.url), [api + '/api-key', lookupUrl]);
});

test('job lookup distinguishes a missing project, access issues, and temporary failures', () => {
  const upstream = { [lookupUrl]: { status: 401 } };
  const { context, calls } = loadApi(upstream);
  const lookup = () => context.lookupSquarecoilJob_('261446');
  assert.match(lookup().error, /contact an admin/i);
  upstream[lookupUrl] = { status: 503 };
  assert.match(lookup().error, /temporarily unavailable/i);
  upstream[lookupUrl] = { projects: [{ id: 'project-a', displayId: '261446' }] };
  assert.equal(lookup().success, false);
  upstream[lookupUrl] = { projects: [] };
  const missing = lookup();
  assert.equal(missing.success, true);
  assert.equal(missing.found, false);
  assert.match(missing.error, /no Squarecoil job/i);
  assert.ok(calls.every(call => call.url.startsWith(api)));
});

function routes(documents = [production]) {
  return {
    [api + '/projects?q=251785']: { projects: [{ id: 'wrong', displayId: '2517850' }, { id: 'project-a', displayId: '251785' }] },
    [api + project]: { designOrders: [old, current] },
    [api + route]: { documents },
    [api + route + '/production/download']: { url: 'https://files.example.test/signed' },
    'https://files.example.test/signed': { pdf: '%PDF-production' },
  };
}

test('write-capable keys stop before any project or file request', () => {
  const { context, calls } = loadApi({}, 'write');
  const result = context.getSquarecoilProductionFile('251785', { revalidate: true });
  assert.equal(result.error, 'squarecoil_access');
  assert.deepEqual(calls.map(call => call.url), [api + '/api-key']);
});

test('the exact job and newest design supply the production PDF through read requests only', () => {
  const { context, calls } = loadApi(routes([
    { ...production, id: 'mockup', designType: 'mockup', createdAt: '2026-11-30' },
    production,
  ]));
  const result = context.getSquarecoilProductionFile('251785', { revalidate: true });
  assert.equal(result.available, true);
  assert.equal(result.name, 'shop.pdf');
  assert.equal(Buffer.from(result.base64, 'base64').toString(), '%PDF-production');
  assert.ok(calls.every(call => call.method === 'get'));
  assert.ok(calls.slice(0, -1).every(call => call.authorization === 'Bearer test-key'));
  assert.equal(calls.at(-1).authorization, undefined);
});

test('revalidation tells the browser when its copy is current without downloading the PDF', () => {
  const { context, calls } = loadApi(routes());
  const first = context.getSquarecoilProductionFile('251785', { revalidate: true });
  calls.length = 0;
  assert.ok(first.version);
  const result = context.getSquarecoilProductionFile('251785', { revalidate: true, version: first.version });
  assert.equal(result.unchanged, true);
  assert.equal(result.base64, undefined);
  assert.equal(calls.at(-1).url, api + route);
});

test('a confirmed missing PDF never returns an older cached drawing', () => {
  const { context } = loadApi(routes([{ ...production, designType: 'mockup' }]));
  context.getCachedSquarecoilFile_ = () => ({ fileId: 'api:old', driveFileId: 'cached-drawing' });
  const result = context.getSquarecoilProductionFile('251785', { revalidate: true });
  assert.equal(result.available, false);
  assert.equal(result.stale, undefined);
});

test('a temporary API error reports the last verified copy while access failures deny it', () => {
  const upstream = routes();
  const { context } = loadApi(upstream);
  const first = context.getSquarecoilProductionFile('251785', { revalidate: true });
  context.getCachedSquarecoilFile_ = () => ({
    fileId: first.version,
    driveFileId: 'cached-drawing',
    checkedAt: first.checkedAt,
  });
  const recheck = () => context.getSquarecoilProductionFile('251785', { revalidate: true, version: first.version });
  upstream[api + route] = { status: 503 };
  const fallback = recheck();
  assert.equal(fallback.unchanged, true);
  assert.equal(fallback.stale, true);
  assert.equal(fallback.checkedAt, first.checkedAt);
  upstream[api + route] = { status: 403 };
  assert.equal(recheck().error, 'squarecoil_access');
});

test('only an admin can save a validated read key and the response never echoes it', () => {
  const secret = 'test-read-credential';
  for (const [department, access, expected] of [
    ['Assembly', 'read', 'forbidden'],
    ['Admin', 'write', 'squarecoil_access'],
    ['Admin', 'read', null],
  ]) {
    const { context, calls } = loadApi({}, access);
    const saved = [];
    context.resolveActor = () => ({ department });
    context.json = value => value;
    context.PropertiesService.getScriptProperties = () => ({
      setProperty: (name, value) => saved.push([name, value]),
    });
    const result = context.routePost({
      postData: { contents: JSON.stringify({ action: 'saveSquarecoilApiKey', token: 'session', key: secret }) },
    });
    assert.equal(result.error || null, expected);
    assert.equal(JSON.stringify(result).includes(secret), false);
    assert.deepEqual(saved, expected ? [] : [['SQUARECOIL_API_KEY', secret]]);
    assert.deepEqual(calls.map(call => call.url), department === 'Admin' ? [api + '/api-key'] : []);
  }
});
