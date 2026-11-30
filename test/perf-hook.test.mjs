import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const main = readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8');

test('M0: el bucle de dibujo solo llama al medidor si existe (sin ?perf ni ?bench no hay costo)', () => {
  assert.match(main, /let perf = null;/);
  assert.match(main, /function frame\(t\) \{\n  perf\?\.begin\(t\);/);
  assert.match(main, /perf\?\.end\(\);\n  requestAnimationFrame\(frame\);/);
  assert.match(main, /perf = createPerf\(\{ renderer, sky: window\.__sky, version: ABOUT_VERSION \}\);/);
});
test('M0: el banco usa solo lo que window.__sky expone (incluido lo añadido en esta entrega)', () => {
  for (const k of ['setObserver', 'ui', 'applyUi', 'setTrailMode', 'zoomBody', 'skip', 'goSky', 'update', 'view', 'obs']) assert.ok(new RegExp(`window\\.__sky = \\{[^]*\\b${k}\\b`).test(main), k);
  const hud = readFileSync(new URL('../src/perf-hud.mjs', import.meta.url), 'utf8');
  for (const m of hud.matchAll(/\bsky\.(\w+)/g)) assert.ok(new RegExp(`\\b${m[1]}\\b`).test(main.slice(main.indexOf('window.__sky = {'))), `sky.${m[1]} no está expuesto`);
});
test('M0: la versión coincide entre paquete y About', () => {
  const v = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
  assert.match(readFileSync(new URL('../src/about.mjs', import.meta.url), 'utf8'), new RegExp(`ABOUT_VERSION = '${v.replace(/\./g, '\\.')}'`));
});
