import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeReceipt } from '../src/gemini.js';
import { normalizeReceipt, calculateReceipt } from '../src/domain.js';
const input = { key: 'FAKE_TEST_KEY_NOT_REAL', model: 'gemini-3.1-flash-lite', image: 'data:image/jpeg;base64,AA==' };
const raw = { store: 'テスト店', date: '2026-12-06', taxMode: 'inclusive', receiptTotal: 250, items: [{ name: '牛乳', category: 'food', amount: 250 }], adjustments: [] };
test('uses header authentication, structured JSON and inline images; enforces classification', async () => {
  let request;
  const result = await analyzeReceipt({ ...input, fetcher: async (url, options) => {
    request = { url, ...options };
    return { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(raw) }] } }] }) };
  } });
  assert.equal(result.items[0].category, 'daily');
  assert.ok(!request.url.includes(input.key));
  assert.equal(request.headers['x-goog-api-key'], input.key);
  const body = JSON.parse(request.body);
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.equal(body.contents[0].parts[1].inlineData.mimeType, 'image/jpeg');
});
test('quota and credential errors produce actionable messages without echoing secrets', async () => {
  for (const [status, expected] of [[429, '上限'], [403, 'キー'], [404, 'モデル']]) {
    await assert.rejects(analyzeReceipt({ ...input, fetcher: async () => ({ ok: false, status }) }), e => e.message.includes(expected) && !e.message.includes(input.key));
  }
});
test('truncated and malformed model outputs are rejected instead of being saved', async () => {
  for (const candidate of [{ finishReason: 'MAX_TOKENS' }, { finishReason: 'STOP', content: { parts: [{ text: 'not json' }] } }]) {
    await assert.rejects(analyzeReceipt({ ...input, fetcher: async () => ({ ok: true, json: async () => ({ candidates: [candidate] }) }) }));
  }
});
test('no key, unknown model and invalid images never send a request', async () => {
  let calls = 0;
  const fetcher = async () => { calls++; throw new Error('must not run'); };
  for (const override of [{ key: '' }, { model: 'arbitrary-model' }, { image: 'javascript:alert(1)' }]) {
    await assert.rejects(analyzeReceipt({ ...input, ...override, fetcher }));
  }
  assert.equal(calls, 0);
});
test('user cancellation is reported clearly', async () => {
  const abort = new AbortController(); abort.abort();
  await assert.rejects(analyzeReceipt({ ...input, signal: abort.signal, fetcher: async () => { throw new DOMException('aborted', 'AbortError'); } }), /キャンセル/);
});
test('cancellation forwards to the fetch signal without AbortSignal.any', async () => {
  const user = new AbortController();
  const request = analyzeReceipt({ ...input, signal: user.signal, fetcher: async (_url, { signal }) => {
    return new Promise((_resolve, reject) => { signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))); });
  } });
  user.abort();
  await assert.rejects(request, /キャンセル/);
});
test('explicit recheck sends the previous amounts and image in one request, without filling the difference', async () => {
  const previousReceipt = normalizeReceipt({ ...raw, receiptTotal: 4880, items: [{ name: '未検証の明細', category: 'daily', amount: 4239 }], adjustments: [{ label: '値引き', kind: 'discount', amount: -3 }] });
  const snapshot = structuredClone(previousReceipt);
  let calls = 0;
  const result = await analyzeReceipt({ ...input, previousReceipt, fetcher: async (_url, request) => {
    calls++;
    const body = JSON.parse(request.body);
    const prompt = body.contents[0].parts[0].text;
    assert.ok(prompt.includes('4236円')); assert.ok(prompt.includes('4880円')); assert.ok(prompt.includes('-644円'));
    assert.ok(prompt.includes('補完商品・差額調整は厳禁'));
    assert.equal(body.contents[0].parts[1].inlineData.data, 'AA==');
    return { ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(snapshot) }] } }] }) };
  } });
  assert.equal(calls, 1); assert.equal(calculateReceipt(result).difference, -644);
  assert.deepEqual(previousReceipt, snapshot);
  assert.equal(result.adjustments.length, 1);
});
