import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, normalizeReceipt, calculateReceipt, allocate, parseBackup, toCSV, validDate, monthSummary } from '../src/domain.js';
const receipt = extra => normalizeReceipt({ store: 'テスト店', date: '2026-12-06', taxMode: 'inclusive', receiptTotal: 100, items: [{ name: '米', category: 'food', amount: 100, taxRate: 8 }], adjustments: [], ...extra });

test('user classification overrides AI for milk, bread, seasoning and ice cream', () => {
  for (const name of ['北海道 牛乳', '低脂肪乳', '成分無調整 1L']) assert.equal(classify(name, 'food'), 'daily');
  for (const name of ['菓子パン', 'メロンパン', '牛乳パン', 'チョコパン', '調味料', 'しょうゆ', '食パン', 'オリーブオイル']) assert.equal(classify(name, 'snacks'), 'food');
  for (const name of ['アイスクリーム', 'バニラアイス', '牛乳アイス', 'グミ', 'ジュース']) assert.equal(classify(name, 'food'), 'snacks');
  assert.equal(classify('ポケモンカード 拡張パック', 'toys'), 'pokemon');
  assert.equal(classify('分類不明', 'unknown'), 'daily');
  assert.equal(classify('Tシャツ', 'fashion'), 'fashion');
});
test('AI normalization applies the rules; saving manual category corrections preserves them', () => {
  const raw = { items: [{ name: '牛乳', category: 'food', amount: 250 }] };
  assert.equal(normalizeReceipt(raw, { applyRules: true }).items[0].category, 'daily');
  assert.equal(normalizeReceipt(raw).items[0].category, 'food');
});
test('line total is not multiplied again by quantity', () => {
  const r = receipt({ receiptTotal: 300, items: [{ name: 'パン3個', category: 'food', quantity: 3, amount: 300 }] });
  assert.equal(calculateReceipt(r).total, 300);
  assert.equal(calculateReceipt(r).difference, 0);
});
test('inclusive receipt does not automatically add tax', () => {
  const calc = calculateReceipt(receipt());
  assert.equal(calc.total, 100); assert.deepEqual(calc.issues, []);
});
test('reported 644-yen discrepancy is an extraction mismatch, not category addition', () => {
  const r = receipt({ receiptTotal: 4880, items: [
    { name: '食費をまとめた架空のテスト行', category: 'food', amount: 970 },
    { name: 'お菓子をまとめた架空のテスト行', category: 'snacks', amount: 1164 },
    { name: '日用品をまとめた架空のテスト行', category: 'daily', amount: 2105 },
  ], adjustments: [{ label: 'マジ値引', kind: 'discount', amount: -3 }] });
  const result = calculateReceipt(r);
  assert.equal(result.itemTotal, 4239); assert.equal(result.total, 4236); assert.equal(result.difference, -644);
  assert.equal(result.categories.food, 969); assert.equal(result.categories.snacks, 1163); assert.equal(result.categories.daily, 2104);
  assert.equal(Object.values(result.categories).reduce((a, b) => a + b), 4236);
});
test('external-tax mode without a tax line is flagged, never guessed into the total', () => {
  const result = calculateReceipt(receipt({ taxMode: 'exclusive' }));
  assert.equal(result.total, 100);
  assert.ok(result.issues.some(s => s.includes('加算する外税がありません')));
});
test('mixed 8% and 10% external tax allocated only to eligible products', () => {
  const r = receipt({ receiptTotal: 2180, taxMode: 'exclusive', items: [
    { name: '食材', category: 'food', amount: 1000, taxRate: 8 },
    { name: '洗剤', category: 'daily', amount: 1000, taxRate: 10 },
  ], adjustments: [{ label: '8%外税', amount: 80, kind: 'tax', taxRate: 8 }, { label: '10%外税', amount: 100, kind: 'tax', taxRate: 10 }] });
  const result = calculateReceipt(r);
  assert.equal(result.categories.food, 1080); assert.equal(result.categories.daily, 1100); assert.equal(result.total, 2180);
  assert.equal(result.difference, 0);
});
test('negative item discount stays in its category, global discount preserves exact yen', () => {
  const r = receipt({ receiptTotal: 240, items: [
    { name: '食品', category: 'food', amount: 200 }, { name: '食品値引', category: 'food', amount: -50 },
    { name: '牛乳', category: 'daily', amount: 100 },
  ], adjustments: [{ label: 'クーポン', kind: 'discount', amount: -10 }] });
  const calc = calculateReceipt(r);
  assert.equal(calc.total, 240);
  assert.equal(Object.values(calc.categories).reduce((a, b) => a + b), 240);
  assert.equal(calc.categories.food, 144); assert.equal(calc.categories.daily, 96);
});
test('largest remainder conserves signed money across many distributions', () => {
  for (let n = -200; n <= 200; n++) {
    for (const weights of [[1, 1, 1, 0, 0, 0], [3, 9, 7, 1, 2, 0], [0, 0, 0, 0, 0, 0]]) {
      const values = allocate(n, weights);
      assert.equal(values.reduce((a, b) => a + b, 0), n); assert.ok(values.every(Number.isInteger));
    }
  }
});
test('missing amounts and differences are surfaced, never filled with made-up adjustments', () => {
  const r = receipt({ receiptTotal: 500, items: [{ name: '読めない商品', category: 'daily', amount: null }] });
  const calc = calculateReceipt(r);
  assert.equal(calc.total, 0); assert.equal(calc.difference, -500); assert.equal(r.items[0].amount, null);
  assert.ok(calc.issues.some(s => s.includes('確認が必要')));
  assert.equal(r.adjustments.length, 0);
});
test('dates reject overflow, accept leap day and keep purchase month', () => {
  assert.equal(validDate('2026-02-30'), false); assert.equal(validDate('2024-02-29'), true); assert.equal(validDate('2026/12/06'), false);
  const summary = monthSummary([receipt(), receipt({ date: '2026-11-30' })], '2026-12');
  assert.equal(summary.receipts.length, 1); assert.equal(summary.total, 100);
});
test('backup validation rejects foreign files, duplicate IDs, unsafe amounts and oversized data', () => {
  const r = receipt();
  assert.equal(parseBackup(JSON.stringify({ app: 'receipt-pocket', version: 1, receipts: [r] }))[0].id, r.id);
  for (const data of [{ receipts: [r] }, { app: 'receipt-pocket', version: 1, receipts: [r, r] }]) assert.throws(() => parseBackup(JSON.stringify(data)));
  assert.throws(() => receipt({ receiptTotal: 1.2 }));
  assert.throws(() => receipt({ receiptTotal: 100_000_001 }));
  assert.throws(() => receipt({ items: [null] }));
  assert.throws(() => receipt({ items: [{ name: 'x', amount: '200' }] }));
});
test('CSV is BOM encoded, escapes quotes and prevents spreadsheet formula injection', () => {
  const csv = toCSV([receipt({ store: '=HYPERLINK("example")', items: [{ name: '値引き', category: 'food', amount: -10 }] })]);
  assert.ok(csv.startsWith('\uFEFF')); assert.ok(csv.includes("'=HYPERLINK")); assert.ok(csv.includes('"-10"'));
});
