// Generate a small PNG icon without image packages or external services.
import { deflateSync } from 'node:zlib';
import { writeFile } from 'node:fs/promises';
const size = 180, rows = Buffer.alloc((size * 3 + 1) * size);
for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
  let rgb = [36,116,101];
  const bottom = 139 + 7 * Math.abs(((x - 53) % 25) / 12.5 - 1);
  if (x >= 53 && x <= 127 && y >= 35 && y < bottom) rgb = [255,255,255];
  for (const [lineY, end] of [[61,109],[79,98],[97,109],[116,89]]) if (x >= 70 && x <= end && Math.abs(y - lineY) <= 3) rgb = [36,116,101];
  const offset = y * (size * 3 + 1) + 1 + x * 3;
  rows.set(rgb, offset);
}
const table = Array.from({length:256}, (_, n) => { for(let k=0;k<8;k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = buffer => { let n=0xffffffff; for(const byte of buffer) n=table[(n^byte)&255]^(n>>>8); return (n^0xffffffff)>>>0; };
function chunk(type, data) { const name=Buffer.from(type), n=Buffer.alloc(4), c=Buffer.alloc(4); n.writeUInt32BE(data.length); c.writeUInt32BE(crc(Buffer.concat([name,data]))); return Buffer.concat([n,name,data,c]); }
const header = Buffer.alloc(13); header.writeUInt32BE(size); header.writeUInt32BE(size,4); header[8]=8; header[9]=2;
await writeFile('apple-touch-icon.png', Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]));
console.log('Generated apple-touch-icon.png');
