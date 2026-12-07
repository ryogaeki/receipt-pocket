export const CATEGORIES = [
  { id: 'food', label: '食費', icon: 'utensils', color: '#287b69', tint: '#e9f3ee' },
  { id: 'snacks', label: 'お菓子・ジュース', icon: 'cup', color: '#d08737', tint: '#fff2df' },
  { id: 'daily', label: '日用品', icon: 'basket', color: '#5783b0', tint: '#edf3fa' },
  { id: 'toys', label: '玩具・ゲーム', icon: 'game', color: '#8a6bb3', tint: '#f2edfa' },
  { id: 'fashion', label: '服飾品', icon: 'shirt', color: '#bf7391', tint: '#faedf2' },
  { id: 'pokemon', label: 'ポケモンカード', icon: 'cards', color: '#bd9b31', tint: '#faf5dc' },
];
const ids = new Set(CATEGORIES.map(c => c.id));
export const money = n => new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY', maximumFractionDigits: 0 }).format(n);
export function today() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
export function classify(name, suggested = 'daily') {
  const n = String(name).normalize('NFKC').replace(/\s/g, '').toLowerCase();
  if (/(ポケモン|ポケカ|pokemon).*(カード|パック|box|ボックス)|ポケカ/.test(n)) return 'pokemon';
  if (/菓子パン|メロンパン|あんぱん|アンパン|クリームパン|牛乳パン|ミルクパン|チョコ(?:チップ)?パン|食パン|ロールパン|クロワッサン|調味料|しょうゆ|醤油|味噌|みそ|ソース|マヨネーズ|ケチャップ|ドレッシング|料理酒|みりん|食用油|サラダ油|オリーブオイル|塩こしょう|砂糖/.test(n)) return 'food';
  if (/アイス|氷菓|ソフトクリーム|ジェラート|チョコ|ポテトチップ|ポテチ|スナック|グミ|キャンディ|クッキー|ビスケット|ジュース|コーラ|サイダー/.test(n)) return 'snacks';
  if (/牛乳|成分無調整|低脂肪乳|加工乳/.test(n)) return 'daily';
  return ids.has(suggested) ? suggested : 'daily';
}
function yen(value, nullable = true) {
  if (value == null && nullable) return null;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || Math.abs(value) > 100_000_000) throw new Error('金額は1億円以内の整数で入力してください。');
  return value;
}
const short = (s, max = 500) => typeof s === 'string' ? s.slice(0, max) : '';
export function normalizeReceipt(raw, { applyRules = false } = {}) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items) || raw.items.length > 1000) throw new Error('レシートの明細を読み取れませんでした。写真を確認するか、手入力してください。');
  const items = raw.items.map(item => {
    if (!item || typeof item !== 'object') throw new Error('明細の形式が正しくありません。');
    const name = short(item.name, 150);
    const category = applyRules ? classify(name, item.category) : ids.has(item.category) ? item.category : 'daily';
    const amount = yen(item.amount);
    return {
      id: short(item.id, 80) || crypto.randomUUID(), name, category, amount,
      quantity: Number.isInteger(item.quantity) && item.quantity > 0 && item.quantity <= 10000 ? item.quantity : 1,
      taxRate: [0, 8, 10].includes(item.taxRate) ? item.taxRate : null,
      needsReview: !!item.needsReview || amount === null || !name.trim(),
      note: short(item.note),
    };
  });
  const adjustments = (Array.isArray(raw.adjustments) ? raw.adjustments : []).slice(0, 100).map(a => {
    if (!a || typeof a !== 'object') throw new Error('税・値引きの形式が正しくありません。');
    return { id: short(a.id, 80) || crypto.randomUUID(), label: short(a.label, 100), amount: yen(a.amount), kind: ['tax', 'discount', 'other'].includes(a.kind) ? a.kind : 'other', taxRate: [0, 8, 10].includes(a.taxRate) ? a.taxRate : null };
  });
  const date = validDate(raw.date) ? raw.date : '';
  return {
    id: short(raw.id, 80) || crypto.randomUUID(), store: short(raw.store, 150), date,
    receiptTotal: yen(raw.receiptTotal), taxMode: ['inclusive', 'exclusive'].includes(raw.taxMode) ? raw.taxMode : 'unknown',
    items, adjustments, note: short(raw.note, 1500),
    warnings: Array.isArray(raw.warnings) ? raw.warnings.filter(x => typeof x === 'string').slice(0, 30).map(x => short(x)) : [],
    createdAt: short(raw.createdAt, 40) || new Date().toISOString(), updatedAt: new Date().toISOString(),
    imageId: short(raw.imageId, 80) || null,
  };
}
// Largest remainder allocation preserves every yen, including negative discounts.
export function allocate(amount, weights) {
  const safeWeights = weights.map(w => Math.max(0, w));
  const sum = safeWeights.reduce((a, b) => a + b, 0);
  if (!sum) return weights.map((_, i) => i === 2 ? amount : 0);
  const magnitude = Math.abs(amount), sign = Math.sign(amount);
  const exact = safeWeights.map(w => magnitude * w / sum);
  const result = exact.map(Math.floor);
  const order = exact.map((v, i) => ({ i, remainder: v - result[i] })).sort((a, b) => b.remainder - a.remainder || a.i - b.i);
  let left = magnitude - result.reduce((a, b) => a + b, 0);
  for (let i = 0; i < left; i++) result[order[i % order.length].i]++;
  return result.map(v => v * sign);
}
export function calculateReceipt(receipt) {
  const totals = CATEGORIES.map(c => receipt.items.filter(i => i.category === c.id).reduce((s, i) => s + (i.amount ?? 0), 0));
  const itemTotal = totals.reduce((s, n) => s + n, 0);
  let adjustmentsTotal = 0;
  for (const a of receipt.adjustments) {
    const eligible = receipt.items.filter(i => a.taxRate == null || i.taxRate === a.taxRate);
    const weights = CATEGORIES.map(c => eligible.filter(i => i.category === c.id).reduce((s, i) => s + (i.amount ?? 0), 0));
    const fallbackWeights = weights.some(v => v > 0) ? weights : totals;
    allocate(a.amount ?? 0, fallbackWeights).forEach((n, i) => { totals[i] += n; });
    adjustmentsTotal += a.amount ?? 0;
  }
  const total = itemTotal + adjustmentsTotal;
  const issues = [...receipt.warnings];
  if (!receipt.store.trim()) issues.push('店名が未入力です。');
  if (!validDate(receipt.date)) issues.push('日付を確認してください。');
  if (!receipt.items.length) issues.push('明細を追加してください。');
  if (receipt.items.some(i => i.amount == null || !i.name.trim() || i.needsReview)) issues.push('確認が必要な商品があります。');
  if (receipt.adjustments.some(a => a.amount == null)) issues.push('税・値引きの金額を確認してください。');
  if (receipt.adjustments.some(a => a.kind === 'discount' && a.amount > 0)) issues.push('値引きが正の金額になっています。マイナスで入力してください。');
  if (receipt.taxMode === 'inclusive' && receipt.adjustments.some(a => a.kind === 'tax' && a.amount !== 0)) issues.push('税込明細に外税が追加されています。税の二重計上でないか確認してください。');
  if (receipt.adjustments.some(a => a.taxRate != null && !receipt.items.some(i => i.taxRate === a.taxRate))) issues.push('税・値引きの対象税率と商品明細の税率を確認してください。');
  if (receipt.receiptTotal == null) issues.push('レシートの総額が未入力です。');
  const difference = receipt.receiptTotal == null ? null : total - receipt.receiptTotal;
  if (difference !== null && difference !== 0) issues.push(`明細合計とレシート総額に${money(Math.abs(difference))}の差があります。`);
  if (receipt.taxMode === 'unknown') issues.push('税込・税抜の読み取りを確認してください。');
  if (receipt.taxMode === 'exclusive' && receipt.items.some(i => i.amount > 0 && i.taxRate !== 0) && !receipt.adjustments.some(a => a.kind === 'tax' && a.amount > 0)) issues.push('税抜の明細ですが、加算する外税がありません。レシートの税額を確認してください。');
  return { categories: Object.fromEntries(CATEGORIES.map((c, i) => [c.id, totals[i]])), itemTotal, adjustmentsTotal, total, difference, issues: [...new Set(issues)] };
}
export function emptyReceipt() {
  return normalizeReceipt({ date: today(), store: '', receiptTotal: null, taxMode: 'inclusive', items: [{ name: '', category: 'daily', amount: null }], adjustments: [] });
}
export function monthSummary(receipts, month) {
  const selected = receipts.filter(r => r.date.startsWith(month));
  const categories = Object.fromEntries(CATEGORIES.map(c => [c.id, 0]));
  let total = 0;
  for (const r of selected) {
    const result = calculateReceipt(r); total += result.total;
    for (const c of CATEGORIES) categories[c.id] += result.categories[c.id];
  }
  return { receipts: selected, total, categories };
}
export function parseBackup(text) {
  const data = JSON.parse(text);
  if (data.app !== 'receipt-pocket' || data.version !== 1 || !Array.isArray(data.receipts) || data.receipts.length > 5000) throw new Error('Receipt Pocketのバックアップファイルを選んでください。');
  const result = data.receipts.map(r => normalizeReceipt(r));
  if (new Set(result.map(r => r.id)).size !== result.length) throw new Error('同じIDのレシートが含まれています。');
  return result;
}
export function toCSV(receipts) {
  // Prevent spreadsheet formula execution without changing the displayed app data.
  const cell = value => {
    let s = String(value ?? '');
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replaceAll('"', '""')}"`;
  };
  const rows = [['日付', '店名', '区分', '商品名・調整名', '分類', '数量', '金額', 'レシート総額', 'メモ']];
  for (const r of receipts) {
    for (const i of r.items) rows.push([r.date, r.store, '商品', i.name, CATEGORIES.find(c => c.id === i.category)?.label, i.quantity, i.amount, r.receiptTotal, i.note]);
    for (const a of r.adjustments) rows.push([r.date, r.store, '税・値引き', a.label, '商品金額に応じて配分', '', a.amount, r.receiptTotal, '']);
  }
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n');
}
