import { CATEGORIES, money, today, validDate, classify, normalizeReceipt, calculateReceipt, emptyReceipt, monthSummary, parseBackup, toCSV } from './domain.js';
import { getReceipts, saveReceipt, deleteReceipt, getImage, restoreReceipts } from './storage.js';
import { MODELS, analyzeReceipt } from './gemini.js';
import { prepareImage } from './image.js';
import { icon } from './icons.js';

const $ = selector => document.querySelector(selector);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const option = (value, label, current) => `<option value="${escape(value)}" ${value === current ? 'selected' : ''}>${escape(label)}</option>`;
const categoryOptions = current => CATEGORIES.map(c => option(c.id, c.label, current)).join('');
let model = MODELS[0].id;
try { const stored = localStorage.getItem('receipt-pocket-model'); if (MODELS.some(m => m.id === stored)) model = stored; } catch { /* Preferences are optional. */ }
const state = { view: 'home', month: today().slice(0, 7), receipts: [], draft: null, image: null, selectedImage: null, busy: false, busyText: '', key: '', model, category: '', query: '', error: '', acknowledged: false, demo: false, dirty: false, loading: true, storageError: '', rechecking: false, recheck: null };
let controller, toastTimer, activeLoad = 0;

function toast(message) {
  const el = $('#toast'); el.textContent = message; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 4200);
}
function navItem(view, label, name) {
  const active = state.view === view || view === 'home' && state.view === 'editor';
  return `<button data-action="nav" data-view="${view}" class="nav-item ${active ? 'active' : ''}" ${active ? 'aria-current="page"' : ''}>${icon(name)}<span>${label}</span></button>`;
}
function shell(content) {
  return `<aside class="sidebar"><a class="brand" href="./" aria-label="Receipt Pocket ホーム"><span class="brand-icon">${icon('receipt')}</span><span>Receipt<span class="brand-light">Pocket</span><small>レシート家計簿</small></span></a><nav aria-label="メインメニュー">${navItem('home', 'ホーム', 'grid')}${navItem('history', 'レシート一覧', 'receipt')}${navItem('categories', '分類ルール', 'basket')}</nav><div class="sidebar-bottom"><div class="storage-note">${icon('shield')}<div>自分の端末に保存<small>履歴はこのブラウザの中に</small></div></div><button class="nav-item" data-action="settings">${icon('settings')}設定・データ管理</button></div></aside>
    <div class="page"><header class="topbar"><a href="./" class="mobile-brand">${icon('receipt')} Receipt Pocket</a><span class="desktop-breadcrumb">マイ家計簿 <span>/</span> ${state.view === 'editor' ? 'レシートの確認' : state.view === 'history' ? 'レシート一覧' : state.view === 'categories' ? '分類ルール' : 'ホーム'}</span><button class="icon-button" data-action="settings" aria-label="設定">${icon('settings')}</button></header><main id="main">${content}</main><footer class="footer"><span>Receipt Pocket</span><a href="./THIRD_PARTY_NOTICES.txt" target="_blank" rel="noopener">オープンソースライセンス</a></footer></div>
    <nav class="mobile-nav" aria-label="モバイルメニュー">${navItem('home', 'ホーム', 'grid')}${navItem('history', '履歴', 'receipt')}<button class="nav-item scan-tab" data-action="camera">${icon('camera')}<span>撮影</span></button>${navItem('categories', 'ルール', 'basket')}<button class="nav-item" data-action="settings">${icon('settings')}<span>設定</span></button></nav>`;
}
function monthControl() {
  return `<div class="month-control"><button class="icon-button" data-action="prev-month" aria-label="前の月">${icon('left')}</button><label class="month-input">${icon('calendar')}<input aria-label="集計する月" type="month" id="month" value="${state.month}" min="2000-01" max="2100-12"></label><button class="icon-button" data-action="next-month" aria-label="次の月">${icon('chevron')}</button></div>`;
}
function scanPanel() {
  const preparing = state.busy && !controller;
  if (state.selectedImage || state.busy) return `<section class="scan-panel has-photo" aria-label="写真を読み取る"><div class="scan-photo">${state.selectedImage ? `<img src="${state.selectedImage}" alt="読み取り前のレシート写真">` : icon('image')}</div><div class="scan-content"><span class="eyebrow">NEW RECEIPT</span><h2>${state.busy ? escape(state.busyText) : '写真を確認して、読み取る'}</h2><p>文字がはっきり写っているか確認してください。</p>${state.error ? `<p class="error-text" role="alert">${escape(state.error)}</p>` : ''}<div class="button-row"><button class="button primary" data-action="analyze" ${state.busy ? 'disabled' : ''}>${state.busy ? '<span class="spinner"></span>' : icon('sparkle')}${state.busy ? preparing ? '写真を処理中…' : '読み取り中…' : 'この写真を読み取る'}</button><button class="button secondary" data-action="${state.busy ? 'cancel-analysis' : 'clear-photo'}" ${preparing ? 'disabled' : ''}>${state.busy ? 'キャンセル' : '写真を選び直す'}</button></div><small>写真は読み取りのためGoogleに送信されます。</small></div></section>`;
  return `<section class="scan-panel" id="drop-zone" aria-label="レシートを追加"><div class="scan-art" aria-hidden="true"><span class="art-circle"></span><svg viewBox="0 0 160 150"><g transform="rotate(-9 80 75)"><path d="M46 15h70v116l-9-6-9 6-9-6-9 6-9-6-9 6-8-6-8 6Z" fill="white" stroke="#bfd8ce" stroke-width="1.6"/><path d="M62 37h38M62 51h26M62 72h20m12 0h6M62 85h20m12 0h6M62 105h38" stroke="#aacbbd" stroke-width="4" stroke-linecap="round"/></g><circle cx="116" cy="105" r="23" fill="#287b69"/><path d="m106 104 7 7 12-14" fill="none" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></div><div class="scan-content"><span class="eyebrow">NEW RECEIPT</span><h2>買いものの記録は、写真から。</h2><p>レシートを撮ると、6つの分類に自動で仕分け。</p><div class="button-row"><button class="button primary" data-action="camera">${icon('camera')}レシートを撮る</button><button class="button secondary" data-action="photo">${icon('image')}写真を選ぶ</button></div><small>ここに写真をドロップすることもできます</small></div><button class="text-button manual-link" data-action="manual">${icon('edit')}手入力する</button></section>`;
}
function summaryCards(summary) {
  const count = summary.receipts.length;
  const positive = CATEGORIES.filter(c => summary.categories[c.id] > 0);
  const base = positive.reduce((sum, c) => sum + summary.categories[c.id], 0);
  return `<section class="overview-grid" aria-label="月の支出"><article class="total-card"><div class="section-kicker">${icon('basket')}この月の支出</div><div class="grand-total">${money(summary.total)}</div><div class="total-foot"><span>${count}枚のレシート</span><span>税込・値引き込み</span></div><div class="spending-bar" aria-hidden="true">${base ? positive.map(c => `<span style="width:${summary.categories[c.id] / base * 100}%;background:${c.color}"></span>`).join('') : '<span class="bar-empty"></span>'}</div></article><div class="category-grid">${CATEGORIES.map(c => `<button class="category-card" data-action="category-filter" data-category="${c.id}" style="--category-color:${c.color};--category-tint:${c.tint}"><span class="category-icon">${icon(c.icon)}</span><span class="category-label">${c.label}</span><strong>${money(summary.categories[c.id])}</strong></button>`).join('')}</div></section>`;
}
function receiptList(receipts, history = false) {
  const sorted = [...receipts].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  if (!sorted.length) return `<div class="empty-state"><span class="empty-icon">${icon('receipt')}</span><h3>${history && (state.query || state.category) ? '条件に合うレシートがありません' : 'この月のレシートは、まだありません'}</h3><p>最初の1枚を撮って、買いものを記録しましょう。</p><button class="text-button" data-action="demo">サンプルで使い方を見る ${icon('chevron')}</button></div>`;
  return `<div class="receipt-list">${sorted.map(r => {
    const calc = calculateReceipt(r); const date = r.date.split('-');
    const categories = CATEGORIES.filter(c => r.items.some(i => i.category === c.id));
    return `<button class="receipt-row" data-action="open-receipt" data-id="${escape(r.id)}"><span class="receipt-date"><strong>${Number(date[2])}</strong><small>${Number(date[1])}月</small></span><span class="receipt-information"><strong>${escape(r.store || '店名未入力')}</strong><span class="receipt-subline">${r.items.length}点 <span class="dot-separator">·</span> ${categories.map(c => `<span class="category-dot" style="background:${c.color}" title="${c.label}"></span>`).join('')}<span>${categories.map(c => c.label).slice(0, 2).join('・')}${categories.length > 2 ? ' ほか' : ''}</span></span></span><span class="receipt-price"><strong>${money(calc.total)}</strong><small class="${calc.issues.length ? 'needs-check' : 'checked'}">${calc.issues.length ? '要確認' : '確認済み'}</small></span>${icon('chevron')}</button>`;
  }).join('')}</div>`;
}
function home() {
  const summary = monthSummary(state.receipts, state.month);
  return `<div class="page-heading"><div><span class="eyebrow">YOUR DAILY POCKET</span><h1>毎日の買いもの</h1><p>レシートから、支出をひと目で。</p></div>${monthControl()}</div>${state.storageError ? `<div class="notice error-notice" role="alert">${escape(state.storageError)}</div>` : ''}${scanPanel()}${summaryCards(summary)}<section class="panel"><div class="section-heading"><div><h2>最近のレシート</h2><p>${state.month.replace('-', '年')}月の記録</p></div><button class="text-button" data-action="nav" data-view="history">すべて見る ${icon('chevron')}</button></div>${state.loading ? '<p class="loading-text">記録を読み込んでいます…</p>' : receiptList(summary.receipts.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5))}</section><div class="rule-reminder">${icon('info')}<span>あなたのルール：<strong>牛乳は日用品</strong>、<strong>菓子パン・調味料は食費</strong>、<strong>アイスはお菓子</strong>。</span><button class="text-button" data-action="nav" data-view="categories">確認する</button></div>`;
}
function history() {
  const summary = monthSummary(state.receipts, state.month);
  const q = state.query.trim().toLowerCase();
  const filtered = summary.receipts.filter(r => (!state.category || r.items.some(i => i.category === state.category)) && (!q || `${r.store} ${r.note} ${r.items.map(i => i.name).join(' ')}`.toLowerCase().includes(q)));
  return `<div class="page-heading"><div><span class="eyebrow">RECEIPTS</span><h1>レシート一覧</h1><p>店名や商品名で、買いものを振り返る。</p></div>${monthControl()}</div><div class="history-toolbar"><label class="search-field">${icon('search')}<input type="search" id="search" aria-label="店名・商品名を検索" placeholder="店名・商品名で検索" value="${escape(state.query)}"></label><select id="category-filter" aria-label="分類で絞り込む">${option('', 'すべての分類', state.category)}${categoryOptions(state.category)}</select><button class="button secondary" data-action="export-csv">${icon('download')}CSV出力</button></div><div class="list-meta"><span>${filtered.length}枚のレシート</span><strong>表示中の合計 ${money(filtered.reduce((sum, r) => sum + calculateReceipt(r).total, 0))}</strong></div><section class="panel">${receiptList(filtered, true)}</section><button class="button primary floating-add" data-action="photo">${icon('plus')}レシートを追加</button>`;
}
function rules() {
  const examples = [
    ['食材・お弁当・外食', '菓子パン、食パン、調味料もここに。'],
    ['おやつ・飲みもの', 'アイス、チョコ、スナック、ジュースなど。'],
    ['暮らしに使うもの', '牛乳はこの分類。その他、分類がはっきりしないものも日用品に。'],
    ['遊びの買いもの', 'おもちゃ、ゲームソフト、ゲーム用品など。'],
    ['身につけるもの', '衣類、靴、バッグ、アクセサリーなど。'],
    ['ポケモンカード', 'カード単品、拡張パック、ボックスなど。'],
  ];
  return `<div class="page-heading"><div><span class="eyebrow">YOUR OWN RULES</span><h1>わたしの分類ルール</h1><p>いつもの分け方を、レシートにも。</p></div></div><div class="rules-grid">${CATEGORIES.map((c, i) => `<article class="rule-card" style="--category-color:${c.color};--category-tint:${c.tint}"><span class="category-icon">${icon(c.icon)}</span><h2>${c.label}</h2><strong>${examples[i][0]}</strong><p>${examples[i][1]}</p></article>`).join('')}</div><div class="notice">${icon('info')}<div>読み取り後に、商品ごとの分類を変更できます。<p>税やレシート全体への値引きは、対象商品の金額に応じて各分類へ配分します。読み取れない商品は確認待ちになります。</p></div></div>`;
}
function lineEditor(item, index) {
  return `<div class="item-card" data-item="${index}"><div class="item-name"><label><span>商品名</span><input data-item-field="name" data-index="${index}" aria-label="商品名 ${index + 1}" value="${escape(item.name)}" placeholder="商品名"></label><button class="icon-button danger" data-action="remove-item" data-index="${index}" aria-label="商品 ${index + 1}を削除">${icon('trash')}</button></div><div class="item-fields"><label><span>分類</span><select data-item-field="category" data-index="${index}" aria-label="分類 ${index + 1}">${categoryOptions(item.category)}</select></label><label class="quantity-field"><span>数量</span><input data-item-field="quantity" data-index="${index}" type="number" min="1" max="10000" step="1" inputmode="numeric" aria-label="数量 ${index + 1}" value="${item.quantity}"></label><label class="amount-field"><span>行の合計（円）</span><input data-item-field="amount" data-index="${index}" type="number" min="-100000000" max="100000000" step="1" inputmode="numeric" aria-label="金額 ${index + 1}" value="${item.amount ?? ''}" placeholder="要確認"></label><label class="tax-field"><span>税率</span><select data-item-field="taxRate" data-index="${index}" aria-label="税率 ${index + 1}">${option('', '不明', item.taxRate == null ? '' : String(item.taxRate))}${[0, 8, 10].map(n => option(String(n), `${n}%`, String(item.taxRate))).join('')}</select></label></div>${item.note ? `<p class="item-note">${escape(item.note)}</p>` : ''}${item.needsReview ? `<label class="review-checkbox"><input type="checkbox" data-item-field="reviewed" data-index="${index}">この商品の内容を確認した</label>` : ''}</div>`;
}
function adjustmentEditor(a, index) {
  return `<div class="adjustment-row"><label><span>調整名</span><input data-adjustment-field="label" data-index="${index}" aria-label="調整名 ${index + 1}" value="${escape(a.label)}" placeholder="外税・クーポンなど"></label><label><span>種類</span><select data-adjustment-field="kind" data-index="${index}" aria-label="調整の種類 ${index + 1}">${option('tax', '外税', a.kind)}${option('discount', '値引き', a.kind)}${option('other', 'その他', a.kind)}</select></label><label><span>対象税率</span><select data-adjustment-field="taxRate" data-index="${index}" aria-label="調整の税率 ${index + 1}">${option('', '全体', a.taxRate == null ? '' : String(a.taxRate))}${[0, 8, 10].map(n => option(String(n), `${n}%`, String(a.taxRate))).join('')}</select></label><label><span>金額（円）</span><input data-adjustment-field="amount" data-index="${index}" type="number" step="1" inputmode="numeric" aria-label="調整金額 ${index + 1}" value="${a.amount ?? ''}"></label><button class="icon-button danger" data-action="remove-adjustment" data-index="${index}" aria-label="調整 ${index + 1}を削除">${icon('trash')}</button></div>`;
}
function editorSummary() {
  const r = state.draft, calc = calculateReceipt(r);
  const taxLabel = r.taxMode === 'inclusive' ? '明細は税込として計算' : r.taxMode === 'exclusive' ? '税抜の明細＋外税で計算' : '税込・税抜は未確認';
  return `<div class="editor-category-totals">${CATEGORIES.map(c => `<div style="--category-color:${c.color};--category-tint:${c.tint}"><span class="category-icon">${icon(c.icon)}</span><span>${c.label}</span><strong>${money(calc.categories[c.id])}</strong></div>`).join('')}</div><div class="reconciliation"><div><span>商品明細の合計</span><strong>${money(calc.itemTotal)}</strong></div><div><span>税・全体の値引き</span><strong>${money(calc.adjustmentsTotal)}</strong></div><div class="computed-total"><span>分類後の合計</span><strong>${money(calc.total)}</strong></div><div><span>読み取ったレシート総額</span><strong>${r.receiptTotal == null ? '未確認' : money(r.receiptTotal)}</strong></div><p class="field-help">${taxLabel}</p><div class="${calc.difference === 0 ? 'match' : 'mismatch'}">${icon(calc.difference === 0 ? 'check' : 'info')}<span>${differenceText(calc)}</span></div></div>${state.image ? `<div class="recheck-actions"><button class="button secondary" data-action="recheck" ${state.busy ? 'disabled' : ''}>${icon('search')}${state.rechecking ? '再照合中…' : '写真と再照合'}</button>${state.rechecking ? '<button class="text-button" data-action="cancel-recheck">キャンセル</button>' : ''}<p class="field-help">写真を再送信して、現在選択中のモデルでAPIを1回利用します。総額そのものも読み直します。</p></div>` : ''}${recheckPanel()}${calc.issues.length ? `<div class="review-notice"><strong>${icon('info')}確認すること</strong><ul>${calc.issues.map(i => `<li>${escape(i)}</li>`).join('')}</ul><label class="review-checkbox"><input type="checkbox" id="acknowledge" ${state.acknowledged ? 'checked' : ''}>確認事項を残したまま保存する</label></div>` : ''}<button class="button primary save-button" data-action="save" ${state.busy || calc.issues.length && !state.acknowledged ? 'disabled' : ''}>${icon('check')}${state.busy ? state.rechecking ? '再照合中…' : '保存中…' : 'レシートを保存'}</button><p class="save-note">この端末のブラウザに保存します。</p>`;
}
function differenceText(calc) {
  return calc.difference === 0 ? 'レシート総額と一致しています' : calc.difference == null ? 'レシート総額を入力すると照合できます' : `レシート総額に対して${money(Math.abs(calc.difference))}${calc.difference < 0 ? '不足しています' : '多くなっています'}`;
}
function recheckPanel() {
  if (!state.recheck) return '';
  const r = state.recheck, calc = calculateReceipt(r);
  return `<section class="recheck-result" aria-label="再照合の結果"><h3>再照合の結果</h3><p>現在の内訳はまだ変更していません。</p><dl><div><dt>店名</dt><dd>${escape(r.store || '未確認')}</dd></div><div><dt>購入日</dt><dd>${escape(r.date || '未確認')}</dd></div><div><dt>商品明細</dt><dd>${r.items.length}行</dd></div><div><dt>再照合した明細合計</dt><dd>${money(calc.total)}</dd></div><div><dt>再照合したレシート総額</dt><dd>${r.receiptTotal == null ? '未確認' : money(r.receiptTotal)}</dd></div></dl><p class="${calc.difference === 0 ? 'checked' : 'needs-check'}">${differenceText(calc)}</p><details><summary>再照合した内訳を確認</summary><ul>${r.items.map(i => `<li><span>${escape(i.name)} <small>×${i.quantity}・${CATEGORIES.find(c => c.id === i.category)?.label}</small></span><strong>${i.amount == null ? '未確認' : money(i.amount)}</strong></li>`).join('')}${r.adjustments.map(a => `<li><span>${escape(a.label)}</span><strong>${a.amount == null ? '未確認' : money(a.amount)}</strong></li>`).join('')}</ul>${calc.issues.length ? `<p>${calc.issues.map(escape).join('<br>')}</p>` : ''}${r.note ? `<p>${escape(r.note)}</p>` : ''}</details><p>適用すると店名・日付・内訳・分類を置き換えます。メモは保持します。保存は別途必要です。</p><div class="button-row"><button class="button primary" data-action="apply-recheck" ${state.busy || !r.items.length ? 'disabled' : ''}>結果を適用</button><button class="text-button" data-action="discard-recheck">結果を閉じる</button></div></section>`;
}
function editor() {
  const r = state.draft;
  return `<div class="page-heading editor-heading"><div><button class="text-button" data-action="close-editor">${icon('left')}一覧に戻る</button><h1>レシートを確認</h1><p>商品と分類を確かめて、保存しましょう。</p></div>${state.receipts.some(s => s.id === r.id) ? `<button class="button danger-outline" data-action="delete">${icon('trash')}削除</button>` : ''}</div>${state.demo ? '<div class="notice">これは架空のサンプルです。保存するとサンプルの記録として追加されます。</div>' : ''}${state.error ? `<div class="notice error-notice" role="alert">${escape(state.error)}</div>` : ''}<div class="editor-layout"><div class="editor-main"><section class="panel editor-section"><h2>買いものの情報</h2><div class="receipt-meta-fields"><label><span>店名</span><input id="store" value="${escape(r.store)}" placeholder="スーパー・コンビニなど" maxlength="150"></label><label><span>購入日</span><input id="receipt-date" type="date" value="${r.date}"></label><label><span>レシート総額（円）</span><input id="receipt-total" type="number" step="1" min="0" inputmode="numeric" value="${r.receiptTotal ?? ''}" placeholder="印字された合計"></label><label><span>明細の金額</span><select id="tax-mode">${option('inclusive', '税込', r.taxMode)}${option('exclusive', '税抜（外税を別途加算）', r.taxMode)}${option('unknown', '未確認', r.taxMode)}</select></label></div>${state.image ? `<details class="photo-details"><summary>${icon('image')}元のレシートを見る</summary><a href="${state.image}" target="_blank" rel="noopener" aria-label="元のレシートを拡大して開く"><img src="${state.image}" alt="元のレシート写真"></a></details>` : ''}</section><section class="panel editor-section"><div class="section-heading"><h2>商品の内訳 <span class="count-badge">${r.items.length}点</span></h2><button class="text-button" data-action="add-item">${icon('plus')}商品を追加</button></div><p class="field-help">金額は単価ではなく、その行の合計です。商品別の値引きは負の金額で入力できます。</p><div class="items-editor">${r.items.map(lineEditor).join('')}</div><button class="add-row" data-action="add-item">${icon('plus')}商品を追加</button></section><section class="panel editor-section"><div class="section-heading"><h2>税・全体の値引き</h2><button class="text-button" data-action="add-adjustment">${icon('plus')}追加</button></div><p class="field-help">外税や全体クーポンのみ。内税の参考税額は追加しません。値引きはマイナスで入力してください。</p>${r.adjustments.map(adjustmentEditor).join('')}${!r.adjustments.length ? '<p class="quiet">調整はありません</p>' : ''}</section><section class="panel editor-section"><label><span>メモ</span><textarea id="receipt-note" rows="3" maxlength="1500" placeholder="買いものについてのメモ">${escape(r.note)}</textarea></label>${r.warnings.length ? '<button class="text-button" data-action="clear-warnings">読み取り時の注意事項を確認済みにする</button>' : ''}</section></div><aside class="panel editor-summary"><h2>6つの分類の合計</h2><div id="editor-summary-content">${editorSummary()}</div></aside></div>`;
}
function render() {
  $('#app').innerHTML = shell(state.view === 'editor' && state.draft ? editor() : state.view === 'history' ? history() : state.view === 'categories' ? rules() : home());
  if (state.rechecking) document.querySelectorAll('#main input, #main select, #main textarea').forEach(el => { el.disabled = true; });
}
function refreshSummary() { const el = $('#editor-summary-content'); if (el) el.innerHTML = editorSummary(); }
function dirty() { state.dirty = true; state.acknowledged = false; state.recheck = null; refreshSummary(); }
function leaveDraft() {
  if (state.draft && state.dirty && !confirm('保存していない変更があります。破棄して戻りますか？')) return false;
  state.draft = null; state.image = null; state.dirty = false; state.error = ''; state.demo = false; state.acknowledged = false; state.recheck = null;
  return true;
}
function navigate(view) {
  if (state.busy) { toast('読み取りが終わるか、キャンセルしてから移動してください。'); return; }
  if (!leaveDraft()) return;
  state.view = view; render(); window.scrollTo({ top: 0 });
}
function startDraft(receipt, image = null, demo = false) {
  state.draft = structuredClone(receipt); state.image = image; state.selectedImage = null; state.view = 'editor'; state.demo = demo; state.dirty = !state.receipts.some(r => r.id === receipt.id); state.acknowledged = false; state.error = ''; state.recheck = null; render(); window.scrollTo({ top: 0 });
}
function showSettings() {
  if (state.busy) { toast('読み取り中は設定を変更できません。'); return; }
  const dialog = $('#settings-dialog');
  dialog.innerHTML = `<div class="dialog-heading"><div><span class="eyebrow">SETTINGS</span><h2 id="settings-title">設定・データ管理</h2></div><button class="icon-button" data-action="close-settings" aria-label="設定を閉じる">${icon('close')}</button></div><form id="settings-form"><label><span>Gemini APIキー</span><input id="api-key" type="password" autocomplete="off" spellcheck="false" placeholder="Google AI Studioで取得したキー" value="${escape(state.key)}"></label><p class="field-help">キーはページを開いている間だけ保持します。再読み込み後は再入力してください。</p><a class="external-link" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google AI Studioでキーを取得</a><label><span>読み取りモデル</span><select id="model">${MODELS.map(m => option(m.id, m.label, state.model)).join('')}</select></label><p class="field-help">無料枠の有無・上限はGoogleのアカウントとモデルにより異なります。自動的な課金設定は行いません。</p><div class="privacy-note">${icon('shield')}<p>読み取り時に写真をGoogleへ直接送信します。履歴はこのブラウザに保存されます。無料枠の送信内容は、Googleの規約によりサービス改善に使われる場合があります。</p></div><div class="button-row"><button class="button primary" type="submit">設定を適用</button><button class="button secondary" type="button" data-action="clear-key">キーを消去</button></div></form><div class="data-management"><h3>記録をバックアップ</h3><p>機種変更やブラウザのデータ削除に備え、保存しておけます。JSONは明細の復元用、CSVは表計算用です。写真とAPIキーは含みません。</p><div class="data-buttons"><button class="button secondary" data-action="backup">${icon('download')}JSON保存</button><button class="button secondary" data-action="restore">${icon('upload')}JSON復元</button><button class="button secondary" data-action="export-all-csv">CSV出力</button></div></div>`;
  if (!dialog.open) dialog.showModal();
}
function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function selectPhoto(file) {
  if (!file || state.busy) return;
  if (state.draft && !leaveDraft()) return;
  state.busy = true; state.busyText = '写真を準備しています…'; state.view = 'home'; state.error = ''; render();
  try { state.selectedImage = await prepareImage(file, { onProgress: text => { state.busyText = text; render(); } }); }
  catch (error) { toast(error.message); }
  finally { state.busy = false; render(); }
}
async function analyze() {
  if (state.busy || !state.selectedImage) return;
  if (!state.key) { showSettings(); return; }
  state.busy = true; state.busyText = 'レシートを読み取っています'; state.error = ''; controller = new AbortController(); render();
  try {
    const receipt = await analyzeReceipt({ key: state.key, model: state.model, image: state.selectedImage, signal: controller.signal });
    if (!receipt.items.length) throw new Error('商品明細を読み取れませんでした。レシート全体を撮り直すか、手入力してください。');
    receipt.imageId = crypto.randomUUID();
    startDraft(receipt, state.selectedImage);
  } catch (error) { state.error = error.message; }
  finally { state.busy = false; controller = null; render(); }
}
async function persistDraft() {
  if (state.busy || !state.draft) return;
  const invalid = document.querySelector('#main input:invalid');
  if (invalid) { invalid.reportValidity(); return; }
  const r = normalizeReceipt(state.draft);
  if (!r.store.trim() || !validDate(r.date)) { state.error = '店名と有効な購入日を入力してください。'; render(); return; }
  if (!r.items.length || r.items.some(i => !i.name.trim() || i.amount == null)) { state.error = '商品名と金額をすべて入力してください。'; render(); return; }
  const calc = calculateReceipt(r);
  if (calc.issues.length && !state.acknowledged) { toast('確認事項を確認してください。'); return; }
  const duplicate = state.receipts.find(s => s.id !== r.id && s.date === r.date && s.store === r.store && calculateReceipt(s).total === calc.total);
  if (duplicate && !confirm('同じ日付・店名・合計の記録があります。別のレシートとして保存しますか？')) return;
  state.busy = true; refreshSummary();
  try {
    await saveReceipt(r, state.image); state.receipts = [...state.receipts.filter(s => s.id !== r.id), r];
    state.month = r.date.slice(0, 7); state.draft = null; state.image = null; state.dirty = false; state.demo = false; state.view = 'home'; state.error = ''; toast('レシートを保存しました');
  } catch (error) { state.error = error.message; }
  finally { state.busy = false; render(); window.scrollTo({ top: 0 }); }
}
async function recheckDraft() {
  if (state.busy || !state.draft || !state.image) return;
  if (!state.key) { showSettings(); return; }
  const previous = normalizeReceipt(state.draft);
  state.busy = true; state.rechecking = true; state.recheck = null; state.error = '';
  controller = new AbortController(); render();
  try {
    state.recheck = await analyzeReceipt({ key: state.key, model: state.model, image: state.image, signal: controller.signal, previousReceipt: previous });
  } catch (error) { state.error = error.message; }
  finally { state.busy = false; state.rechecking = false; controller = null; render(); }
}
function sample() {
  startDraft(normalizeReceipt({ store: 'サンプルストア 中央店', date: today(), receiptTotal: 1642, taxMode: 'inclusive',
    items: [
      { name: 'メロンパン', category: 'food', amount: 198 }, { name: '北海道 牛乳 1L', category: 'food', amount: 248 },
      { name: 'ボックスティッシュ', category: 'daily', amount: 398 }, { name: 'バニラアイス', category: 'food', amount: 158 },
      { name: 'オレンジジュース', category: 'snacks', amount: 220 }, { name: '絹ごし豆腐 3個', category: 'food', amount: 420, quantity: 3 },
    ], adjustments: [], note: '使い方を確認するための架空のサンプルです。' }, { applyRules: true }), null, true);
}

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]'); if (!button || button.disabled) return;
  const action = button.dataset.action;
  try {
    if (action === 'settings') return showSettings();
    if (action === 'close-settings') return $('#settings-dialog').close();
    if (action === 'nav') return navigate(button.dataset.view);
    if (action === 'camera' || action === 'photo') {
      if (state.busy) return;
      return $(`#${action === 'camera' ? 'camera' : 'photo'}-input`).click();
    }
    if (action === 'manual') { if (leaveDraft()) startDraft(emptyReceipt()); return; }
    if (action === 'demo') { if (leaveDraft()) sample(); return; }
    if (action === 'close-editor') return navigate('history');
    if (action === 'category-filter') { state.category = button.dataset.category; return navigate('history'); }
    if (action === 'prev-month' || action === 'next-month') {
      let [y, m] = state.month.split('-').map(Number); m += action === 'next-month' ? 1 : -1;
      if (m === 0) { m = 12; y--; } if (m === 13) { m = 1; y++; }
      if (y >= 2000 && y <= 2100) state.month = `${y}-${String(m).padStart(2, '0')}`; render(); return;
    }
    if (action === 'analyze') return await analyze();
    if (action === 'cancel-analysis') return controller?.abort();
    if (action === 'recheck') return await recheckDraft();
    if (action === 'cancel-recheck') return controller?.abort();
    if (action === 'clear-photo') { state.selectedImage = null; state.error = ''; render(); return; }
    if (action === 'clear-key') { state.key = ''; $('#api-key').value = ''; toast('APIキーを消去しました'); return; }
    if (action === 'open-receipt') {
      const receipt = state.receipts.find(r => r.id === button.dataset.id); if (!receipt) return;
      const load = ++activeLoad;
      const image = receipt.imageId ? await getImage(receipt.imageId) : null;
      if (load === activeLoad) startDraft(receipt, image); return;
    }
    if (action === 'backup') return download(`receipt-pocket-${today()}.json`, JSON.stringify({ app: 'receipt-pocket', version: 1, exportedAt: new Date().toISOString(), receipts: state.receipts.map(r => ({ ...r, imageId: null })) }, null, 2), 'application/json');
    if (action === 'restore') return $('#restore-input').click();
    if (action === 'export-csv' || action === 'export-all-csv') {
      const receipts = action === 'export-all-csv' ? state.receipts : monthSummary(state.receipts, state.month).receipts.filter(r => (!state.category || r.items.some(i => i.category === state.category)) && (!state.query.trim() || `${r.store} ${r.note} ${r.items.map(i => i.name).join(' ')}`.toLowerCase().includes(state.query.trim().toLowerCase())));
      return download(`receipt-pocket-${action === 'export-all-csv' ? 'all' : state.month}.csv`, toCSV(receipts), 'text/csv;charset=utf-8');
    }
    if (!state.draft || state.busy) return;
    if (action === 'discard-recheck') { state.recheck = null; refreshSummary(); return; }
    if (action === 'apply-recheck' && state.recheck?.items.length) {
      const previous = state.draft;
      state.draft = { ...state.recheck, id: previous.id, imageId: previous.imageId, createdAt: previous.createdAt, note: previous.note };
      dirty(); state.error = ''; render(); toast('再照合の結果を適用しました。内容を確認して保存してください。'); return;
    }
    if (action === 'add-item') { state.draft.items.push({ id: crypto.randomUUID(), name: '', category: 'daily', quantity: 1, amount: null, taxRate: null, needsReview: false, note: '' }); dirty(); render(); return; }
    if (action === 'remove-item') { state.draft.items.splice(Number(button.dataset.index), 1); dirty(); render(); return; }
    if (action === 'add-adjustment') { state.draft.adjustments.push({ id: crypto.randomUUID(), label: '', amount: 0, kind: 'discount', taxRate: null }); dirty(); render(); return; }
    if (action === 'remove-adjustment') { state.draft.adjustments.splice(Number(button.dataset.index), 1); dirty(); render(); return; }
    if (action === 'clear-warnings') { state.draft.warnings = []; dirty(); render(); return; }
    if (action === 'save') return await persistDraft();
    if (action === 'delete') {
      if (!confirm('このレシートを削除しますか？')) return;
      const r = state.draft; await deleteReceipt(r); state.receipts = state.receipts.filter(s => s.id !== r.id); state.dirty = false; navigate('history'); toast('レシートを削除しました');
    }
  } catch (error) { toast(error.message || '操作を完了できませんでした。'); }
});
document.addEventListener('submit', event => {
  if (event.target.id !== 'settings-form') return;
  event.preventDefault(); state.key = $('#api-key').value.trim(); state.model = $('#model').value;
  try { localStorage.setItem('receipt-pocket-model', state.model); } catch { /* Optional. */ }
  $('#settings-dialog').close(); toast(state.key ? 'Geminiの設定を適用しました' : 'モデルの設定を保存しました');
});
document.addEventListener('change', async event => {
  const el = event.target;
  if (el.id === 'camera-input' || el.id === 'photo-input') { const file = el.files?.[0]; el.value = ''; await selectPhoto(file); return; }
  if (el.id === 'restore-input') {
    const file = el.files?.[0]; el.value = ''; if (!file) return;
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('バックアップは20MB以下にしてください。');
      const receipts = parseBackup(await file.text());
      const count = receipts.filter(r => !state.receipts.some(s => s.id === r.id)).length;
      if (!confirm(`${count}枚を追加します。同じIDの既存レシートは変更しません。復元しますか？`)) return;
      await restoreReceipts(receipts); state.receipts = await getReceipts(); render(); toast(`${count}枚のレシートを復元しました`);
    } catch (error) { toast(error.message); }
    return;
  }
  if (el.id === 'month') { if (/^\d{4}-\d{2}$/.test(el.value)) { state.month = el.value; render(); } return; }
  if (el.id === 'category-filter') { state.category = el.value; render(); return; }
  if (!state.draft || state.busy) return;
  if (el.id === 'acknowledge') { state.acknowledged = el.checked; refreshSummary(); return; }
  const itemField = el.dataset.itemField, adjustmentField = el.dataset.adjustmentField;
  if (itemField) {
    const item = state.draft.items[Number(el.dataset.index)];
    if (itemField === 'reviewed') item.needsReview = !el.checked;
    else if (['amount', 'taxRate'].includes(itemField)) item[itemField] = el.value === '' ? null : Number(el.value);
    else if (itemField === 'quantity') item.quantity = Number(el.value);
    else { item[itemField] = el.value; if (itemField === 'name') item.category = classify(item.name, item.category); }
    dirty();
    if (itemField === 'name') {
      const category = document.querySelector(`[data-item-field="category"][data-index="${Number(el.dataset.index)}"]`);
      if (category) category.value = item.category;
    }
    return;
  }
  if (adjustmentField) {
    const a = state.draft.adjustments[Number(el.dataset.index)];
    a[adjustmentField] = ['amount', 'taxRate'].includes(adjustmentField) ? el.value === '' ? null : Number(el.value) : el.value;
    dirty(); return;
  }
  if (el.id === 'store') state.draft.store = el.value;
  else if (el.id === 'receipt-date') state.draft.date = el.value;
  else if (el.id === 'receipt-total') state.draft.receiptTotal = el.value === '' ? null : Number(el.value);
  else if (el.id === 'tax-mode') state.draft.taxMode = el.value;
  else if (el.id === 'receipt-note') state.draft.note = el.value;
  else return;
  dirty();
});
document.addEventListener('input', event => {
  if (event.target.id !== 'search') return;
  const input = event.target, position = input.selectionStart; state.query = input.value; render(); $('#search').focus();
  try { $('#search').setSelectionRange(position, position); } catch { /* Search selection differs by browser. */ }
});
document.addEventListener('dragover', event => { if ($('#drop-zone') && event.dataTransfer?.types.includes('Files')) { event.preventDefault(); $('#drop-zone').classList.add('drag-active'); } });
document.addEventListener('dragleave', event => { if (!event.relatedTarget) $('#drop-zone')?.classList.remove('drag-active'); });
document.addEventListener('drop', event => { if (!$('#drop-zone')) return; event.preventDefault(); $('#drop-zone').classList.remove('drag-active'); void selectPhoto(event.dataTransfer?.files?.[0]); });
window.addEventListener('beforeunload', event => { if (state.dirty || state.busy) { event.preventDefault(); event.returnValue = ''; } });
$('#settings-dialog').addEventListener('click', event => { if (event.target === $('#settings-dialog')) $('#settings-dialog').close(); });
render();
try { state.receipts = (await getReceipts()).map(r => normalizeReceipt(r)); }
catch (error) { state.storageError = error.message; }
state.loading = false; render();
