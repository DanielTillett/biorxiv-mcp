import assert from 'node:assert/strict';
import { test } from 'node:test';
import axios, { AxiosError, CanceledError } from 'axios';
import { calls } from '../build/call-scope.js';
import { getFunderPage } from '../build/funder.js';

const url = '/funder/biorxiv/2025-04-10/2025-04-30/01cwqze88/100/json';

test('retries the exact funder page after a socket timeout', async t => {
  const send = t.mock.fn(async config => {
    if (config.httpsAgent !== false) throw new AxiosError('timeout', 'ECONNABORTED');
    return { config, data: { collection: [{ title: 'Example' }] } };
  });
  const page = await getFunderPage(axios.create({ adapter: send }), url);
  assert.equal(page.data.collection[0].title, 'Example');
  assert.deepEqual(send.mock.calls.map(c => c.arguments[0].url), [url, url]);
});

test('a stalled connection can retry but cannot exceed the call budget', async t => {
  const deadlines = new Map();
  t.mock.method(AbortSignal, 'timeout', ms => {
    const controller = new AbortController();
    deadlines.set(ms, controller);
    return controller.signal;
  });
  let count = 0;
  const api = axios.create({ adapter: async config => {
    deadlines.get(++count === 1 ? 30000 : 42000).abort();
    assert.equal(config.signal.aborted, true);
    throw new CanceledError();
  } });
  await assert.rejects(getFunderPage(api, url), { code: 'ERR_CANCELED' });
  assert.equal(count, 2);
});

for (const [status, headers] of [[400, {}], [429, {}], [503, { 'retry-after': '5' }]]) {
  test('respects non-retryable HTTP ' + status, async t => {
    const error = new AxiosError('failed', undefined, undefined, undefined, { status, headers });
    const send = t.mock.fn(async () => { throw error; });
    await assert.rejects(getFunderPage(axios.create({ adapter: send }), url), e => e === error);
    assert.equal(send.mock.callCount(), 1);
  });
}

test('a cancelled caller prevents retry', async t => {
  const caller = new AbortController();
  const send = t.mock.fn(async () => {
    caller.abort(new Error('Stop'));
    throw new AxiosError('reset', 'ECONNRESET');
  });
  await assert.rejects(calls.run(caller.signal, () =>
    getFunderPage(axios.create({ adapter: send }), url)), /Stop/);
  assert.equal(send.mock.callCount(), 1);
});
