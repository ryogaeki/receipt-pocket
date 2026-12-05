let dbPromise;
function database() {
  if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open('receipt-pocket', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('receipts', { keyPath: 'id' });
      request.result.createObjectStore('images', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { dbPromise = null; reject(new Error('端末の保存領域を開けません。ブラウザの設定を確認してください。')); };
  });
  return dbPromise;
}
async function transaction(stores, mode, callback) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result;
    try { result = callback(tx); } catch (error) { tx.abort(); reject(error); return; }
    tx.oncomplete = () => resolve(typeof result === 'function' ? result() : result);
    tx.onerror = tx.onabort = () => reject(new Error('保存できませんでした。空き容量を確認し、もう一度お試しください。'));
  });
}
export const getReceipts = () => transaction(['receipts'], 'readonly', tx => {
  const req = tx.objectStore('receipts').getAll(); return () => req.result;
});
export const saveReceipt = (receipt, image) => transaction(['receipts', 'images'], 'readwrite', tx => {
  tx.objectStore('receipts').put(receipt);
  if (image && receipt.imageId) tx.objectStore('images').put({ id: receipt.imageId, data: image });
});
export const deleteReceipt = receipt => transaction(['receipts', 'images'], 'readwrite', tx => {
  tx.objectStore('receipts').delete(receipt.id);
  if (receipt.imageId) tx.objectStore('images').delete(receipt.imageId);
});
export const getImage = id => transaction(['images'], 'readonly', tx => {
  const req = tx.objectStore('images').get(id); return () => req.result?.data ?? null;
});
export const restoreReceipts = receipts => transaction(['receipts'], 'readwrite', tx => {
  const store = tx.objectStore('receipts');
  for (const receipt of receipts) {
    const req = store.get(receipt.id);
    req.onsuccess = () => { if (!req.result) store.put({ ...receipt, imageId: null }); };
  }
});
