import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const client = new Client({ name: 'test', version: '1' });
const name = 'biorxiv_info';
before(async () => {
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: ['--import', './fixtures/api.js', 'build/index.js'],
  }));
  assert.deepEqual((await client.listTools()).tools.map(tool => tool.name), [name]);
});
after(() => client.close());

async function call(method, args = {}) {
  const result = await client.callTool({ name, arguments: { method, ...args } });
  const text = result.content[0].text;
  if (result.isError) throw new Error(text);
  return JSON.parse(text);
}

test('checks the actual category and advances by the returned page length', async () => {
  const result = await call('search_preprints', { query: 'example', category: 'cell-biology' });
  assert.equal(result.count, 1);
  assert.equal(result.preprints[0].category, 'Cell Biology');
  assert.equal(result.truncated, false);
});

test('empty Europe PMC results stay empty and filters are validated', async () => {
  const result = await call('search_preprints', { query: 'one OR two' });
  assert.equal(result.source, 'Europe PMC');
  assert.equal(result.count, 0);
  await assert.rejects(call('search_preprints', { query: 'x', date_to: '2025-02-30' }), /date_to/);
  await assert.rejects(call('search_preprints', { query: 'x', limit: 0 }), /limit/);
});

test('uses the DOI details endpoint and recognises statistics envelopes', async () => {
  const result = await call('get_preprint_details', { doi: 'https://doi.org/10.1101/123' });
  assert.equal(result.version_count, 1);
  const usage = await call('get_usage_statistics');
  assert.equal(usage.count, 1);
  await assert.rejects(call('get_content_statistics'), /Invalid bioRxiv/);
});

test('reports limited results on both sources and accepts an explicit empty page', async () => {
  const native = await call('search_preprints', { query: 'example', category: 'history', limit: 1 });
  const europe = await call('search_preprints', { query: 'many', limit: 1 });
  assert.equal(native.truncated, true);
  assert.equal(europe.truncated, true);
  const funder = await call('search_by_funder', { funder_ror_id: '021nxhr62' });
  assert.equal(funder.count, 0);
});

test('does not fall back to a narrower search for an incomplete page', async () => {
  await assert.rejects(call('search_preprints', { query: 'incomplete' }), /Invalid Europe PMC response/);
});
