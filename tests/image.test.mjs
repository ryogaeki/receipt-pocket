import test from 'node:test';
import assert from 'node:assert/strict';
import { isHeicFile, prepareImage } from '../src/image.js';

function file(name, type, brands = []) {
  const bytes = new Uint8Array(16 + brands.slice(1).length * 4);
  new DataView(bytes.buffer).setUint32(0, bytes.length);
  bytes.set(new TextEncoder().encode('ftyp'), 4);
  bytes.set(new TextEncoder().encode(brands[0] || 'jpeg'), 8);
  brands.slice(1).forEach((brand, i) => bytes.set(new TextEncoder().encode(brand), 16 + i * 4));
  return new File([bytes], name, { type });
}
test('HEIC and HEIF extensions are recognized regardless of case or MIME', async () => {
  for (const name of ['IMG_1234.HEIC', 'photo.heif', 'Photo.HeIc']) assert.equal(await isHeicFile(file(name, '')), true);
  for (const type of ['image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence']) assert.equal(await isHeicFile(file('upload', type)), true);
});
test('HEIC headers are recognized even if MIME and extension are missing', async () => {
  for (const brands of [['heic'], ['heix'], ['mif1', 'heic'], ['mif1'], ['msf1']]) assert.equal(await isHeicFile(file('upload', 'application/octet-stream', brands)), true);
});
test('AVIF and ordinary pictures are not routed through the HEIC converter', async () => {
  assert.equal(await isHeicFile(file('photo.avif', 'image/avif', ['mif1', 'avif'])), false);
  assert.equal(await isHeicFile(file('photo.avif', 'image/avif', ['avif', 'mif1'])), false);
  assert.equal(await isHeicFile(new File(['ordinary image'], 'photo.jpg', { type: 'image/jpeg' })), false);
  assert.equal(await isHeicFile(new File(['short'], 'upload')), false);
  assert.equal(await isHeicFile(null), false);
});
test('missing files, non-images, and oversized HEIC files fail before decoding', async () => {
  await assert.rejects(prepareImage(null), /写真ファイル/);
  await assert.rejects(prepareImage(new File(['not an image'], 'notes.txt', { type: 'text/plain' })), /写真ファイル/);
  await assert.rejects(prepareImage({ name: 'large.HEIC', type: '', size: 30 * 1024 * 1024 + 1 }), /30MB/);
});
