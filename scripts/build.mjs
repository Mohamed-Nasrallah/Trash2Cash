import { cp, copyFile } from 'node:fs/promises';

const output = new URL('../frontend/dist/', import.meta.url);
await cp(new URL('../frontend/HTML-CSS-JavaScript/', import.meta.url), output, { recursive: true });
await copyFile(new URL('../shared/maps-link.mjs', import.meta.url), new URL('javascript/maps-link.mjs', output));
