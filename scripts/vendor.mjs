import { mkdir, cp } from 'node:fs/promises';

// Keep the unmodified decoder separate and replaceable. The CSP build works
// without unsafe-eval, an external CDN, or a WebAssembly permission change.
await mkdir('vendor', { recursive: true });
await cp('node_modules/heic-to/dist/csp/heic-to.js', 'vendor/heic-to.js');
await cp('node_modules/heic-to/LICENSE', 'vendor/heic-to-LICENSE.txt');
