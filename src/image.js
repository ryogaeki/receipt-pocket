const MAX_BYTES = 30 * 1024 * 1024;
const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs']);

// HEIC may have an empty MIME type or application/octet-stream. Also inspect
// the extension and ISO BMFF brands; AVIF is a different HEIF-based format.
export async function isHeicFile(file) {
  if (!file) return false;
  if (/^image\/hei[cf](?:-sequence)?$/i.test(file.type || '') || /\.hei[cf]$/i.test(file.name || '')) return true;
  if (typeof file.slice !== 'function') return false;
  const bytes = new Uint8Array(await file.slice(0, 256).arrayBuffer());
  const word = offset => String.fromCharCode(...bytes.slice(offset, offset + 4));
  if (word(4) !== 'ftyp' || bytes.length < 16) return false;
  const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  const end = Math.min(size, bytes.length);
  const brands = [word(8)];
  for (let offset = 16; offset + 4 <= end; offset += 4) brands.push(word(offset));
  return brands.some(b => HEIC_BRANDS.has(b)) || brands.some(b => ['mif1', 'msf1'].includes(b)) && !brands.some(b => ['avif', 'avis'].includes(b));
}

function loadImage(blob) {
  const url = URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ image, release: () => URL.revokeObjectURL(url) });
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('この写真を開けません。別の写真でお試しください。')); };
    image.src = url;
  });
}

async function convertHeic(file) {
  let converter;
  try { converter = await import('../vendor/heic-to.js'); }
  catch { throw new Error('HEIC変換機能を読み込めません。通信状態を確認して、ページを再読み込みしてください。'); }
  try {
    const jpeg = await converter.heicTo({ blob: file, type: 'image/jpeg', quality: 0.95 });
    if (!(jpeg instanceof Blob) || !jpeg.size) throw new Error('Empty converted image');
    return jpeg;
  } catch {
    throw new Error('HEIC写真を変換できませんでした。破損した写真や一部の特殊な形式は読み込めません。別の写真でお試しください。');
  }
}

export async function prepareImage(file, { onProgress = () => {} } = {}) {
  if (!file) throw new Error('写真ファイルを選んでください。');
  if (file.size > MAX_BYTES) throw new Error('写真は30MB以下にしてください。');
  const heic = await isHeicFile(file);
  if (!heic && !file.type?.startsWith('image/') && !/\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(file.name || '')) throw new Error('写真ファイルを選んでください。');
  let loaded;
  // Prefer the browser's decoder (or an OS-converted JPEG) when available.
  // Fallback conversion runs in a local Web Worker, not an upload service.
  try { loaded = await loadImage(file); }
  catch (error) {
    if (!heic) throw error;
    onProgress('HEIC写真を変換しています…');
    loaded = await loadImage(await convertHeic(file));
  }
  let canvas;
  try {
    const img = loaded.image;
    const ratio = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
    canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('写真の処理に失敗しました。');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.9);
  } finally {
    loaded.release();
    if (canvas) { canvas.width = 1; canvas.height = 1; }
  }
}
