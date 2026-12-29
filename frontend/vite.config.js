import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const proxy = { '/v2': 'http://127.0.0.1:10000' }; // the server, when you work on your own computer
// the same safety headers as online
const headers = Object.fromEntries(JSON.parse(readFileSync('vercel.json')).headers[0].headers.map(h => [h.key, h.value]));
export default defineConfig({
  build: { target: ['es2020', 'safari14'], chunkSizeWarningLimit: 800 },
  server: { port: 3000, proxy },
  preview: { port: 3000, proxy, headers }
});
