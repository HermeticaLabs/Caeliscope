import test from 'node:test';
import assert from 'node:assert/strict';
import { percentile, summarize, parseParams, parseExperiment, bucketPct, BUCKET_EDGES, SCENES, sceneById, cameraAt, trailModeAt, pickMoonPlanet, customScene, chromeVersion, buildReport, summaryLine, MOON_PLANETS, SCHEMA } from '../src/perf.mjs';

test('percentile: interpola y soporta listas vacías o de un elemento', () => {
  assert.equal(percentile([], 0.5), 0); assert.equal(percentile([7], 0.95), 7);
  assert.equal(percentile([1, 2, 3, 4, 5], 0.5), 3); assert.equal(percentile([10, 20], 0.5), 15); assert.equal(percentile([1, 2, 3], 1), 3);
});
test('summarize: fps, percentiles y fotogramas lentos con datos conocidos', () => {
  const s = summarize(Array(58).fill(16.6).concat([40, 120]), Array(60).fill(4));
  assert.equal(s.frames, 60); assert.ok(Math.abs(s.fps - 60 / ((58 * 16.6 + 160) / 1000)) < 0.05);
  assert.equal(s.slow33, 2); assert.equal(s.slow50, 1); assert.equal(s.interval.max, 120); assert.equal(s.interval.p50, 16.6);
  assert.equal(s.cpu.mean, 4); assert.ok(s.jsBusyPct > 20 && s.jsBusyPct < 30);
});
test('summarize: sin datos no produce NaN', () => {
  const s = summarize([], []); assert.equal(s.fps, 0); assert.equal(s.jsBusyPct, 0); assert.equal(s.refreshHzEstimate, 0);
  assert.ok(Object.values(s.interval).every(Number.isFinite));
});
test('summarize: ignora valores no finitos', () => assert.equal(summarize([16, NaN, Infinity, 17], [1, NaN]).frames, 2));
test('summarize: estima la frecuencia de pantalla', () => assert.equal(summarize(Array(100).fill(16.667)).refreshHzEstimate, 60));

test('parseParams: panel, banco, duración y valores inválidos', () => {
  assert.deepEqual([parseParams('').perf, parseParams('').bench], [false, null]);
  assert.equal(parseParams('?perf=1').perf, true); assert.equal(parseParams('?perf=0').perf, false);
  const b = parseParams('?bench=B3&dur=10'); assert.deepEqual([b.perf, b.bench, b.durMs], [true, 'B3', 10000]);
  assert.equal(parseParams('?bench=all').bench, 'all'); assert.equal(parseParams('?bench=custom').bench, 'custom');
  assert.equal(parseParams('?bench=XX').bench, null); assert.equal(parseParams('?bench=XX').perf, false);
  assert.equal(parseParams('?bench=B2&dur=0').durMs, 30000); assert.equal(parseParams('?bench=B2&dur=9999').durMs, 30000); assert.equal(parseParams('?bench=B2&dur=abc').durMs, 30000);
});
test('escenas: ids únicos B1..B7 y datos mínimos', () => {
  assert.deepEqual(SCENES.map((s) => s.id), ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7']);
  for (const s of SCENES) { assert.ok(s.name); if (!s.fromLoad) { assert.ok(Number.isFinite(Date.parse(s.iso)), s.id); assert.ok(Math.abs(s.observer.lat) <= 90 && Math.abs(s.observer.lon) <= 180, s.id); } }
  assert.equal(sceneById('B4').moons, true); assert.equal(sceneById('nope'), null);
});
test('cámara: determinista, con vuelta completa y sin saltos en el borde del acimut', () => {
  const sc = sceneById('B2'), d = 30000;
  assert.deepEqual(cameraAt(sc, 0, d), cameraAt(sc, 0, d));
  assert.equal(cameraAt(sc, 0, d).az, 0); assert.equal(cameraAt(sc, d / 2, d).az, 180); assert.equal(cameraAt(sc, d, d).az, 0);
  assert.equal(cameraAt(sc, d * 5, d).az, 0); assert.equal(cameraAt(sc, -10, d).az, 0);
  assert.deepEqual(cameraAt(sceneById('B7'), 12345, d), { az: 180, alt: 30, fov: 100 });
  assert.equal(cameraAt(sceneById('B4'), 1, d), null);
});
test('estelas: la escena B6 usa modo en vivo y luego ciclo; las demás, apagado', () => {
  const s = sceneById('B6'); assert.equal(trailModeAt(s, 1000, 30000), 1); assert.equal(trailModeAt(s, 20000, 30000), 2); assert.equal(trailModeAt(sceneById('B2'), 1000, 30000), 0);
});
test('pickMoonPlanet: respeta la prioridad, avanza horas y devuelve null si no hay', () => {
  const base = 1e12;
  assert.deepEqual(pickMoonPlanet((k) => (k === 'Jupiter' ? 40 : 60), base), { ms: base, key: 'Jupiter', alt: 40 });
  assert.deepEqual(pickMoonPlanet((k, ms) => (k === 'Saturno' && ms >= base + 3 * 3600000 ? 20 : -5), base), { ms: base + 3 * 3600000, key: 'Saturno', alt: 20 });
  assert.equal(pickMoonPlanet(() => 5, base), null); assert.equal(pickMoonPlanet(() => 90, base, 0).ms, base);
  assert.deepEqual(MOON_PLANETS, ['Jupiter', 'Saturno', 'Marte', 'Urano', 'Neptuno']);
});
test('escena personalizada: valida y acota entradas', () => {
  const c = customScene({ at: '2019-07-02T20:39:00Z', lat: -29.26, lon: -70.74, az: 370, alt: 200, fov: 0 });
  assert.equal(c.iso, '2019-07-02T20:39:00.000Z'); assert.equal(c.observer.lat, -29.26); assert.equal(c.camera.az, 10); assert.equal(c.camera.alt, 90); assert.equal(c.camera.fov, 1);
  const d = customScene({ at: 'basura', lat: 200, lon: null, az: 0, alt: 0, fov: 100 }); assert.equal(d.iso, null); assert.equal(d.observer.lat, -33.45);
});
test('chromeVersion y report', () => {
  assert.equal(chromeVersion('Mozilla/5.0 (Linux; Android 9) AppleWebKit/537.36 Chrome/138.0.7204.179 Mobile Safari/537.36'), '138.0.7204.179'); assert.equal(chromeVersion('x'), null);
  const r = buildReport({ env: { a: 1 }, app: { v: '1' }, runs: [], generated: 'T' }); assert.deepEqual([r.schema, r.generated], [SCHEMA, 'T']);
  assert.match(summaryLine({ id: 'B2', summary: summarize([16, 17], [2, 2]) }), /^B2 · /); assert.equal(summaryLine({ id: 'B9' }), 'B9: sin datos');
});

test('parseParams: lista de escenas, duplicados, all y entradas inválidas', () => {
  const l = parseParams('?bench=B4,B5,B4'); assert.deepEqual(l.benchIds, ['B4', 'B5']); assert.equal(l.bench, 'B4,B5'); assert.equal(l.perf, true);
  assert.deepEqual(parseParams('?bench=B2,all').benchIds, ['all']); assert.deepEqual(parseParams('?bench=B2,XX').benchIds, []); assert.equal(parseParams('?bench=B2,XX').perf, false);
  assert.deepEqual(parseParams('?bench=B3').benchIds, ['B3']); assert.deepEqual(parseParams('').benchIds, []);
});
test('experimentos por la dirección: sin parámetros no cambian nada; valores fuera de rango se ignoran', () => {
  assert.deepEqual(parseExperiment(''), { aa: null, scale: null });
  assert.deepEqual(parseExperiment('?aa=0&scale=0.75'), { aa: false, scale: 0.75 });
  assert.equal(parseExperiment('?aa=1').aa, null); assert.equal(parseExperiment('?scale=abc').scale, null); assert.equal(parseExperiment('?scale=0.1').scale, null); assert.equal(parseExperiment('?scale=3').scale, null);
  assert.deepEqual(parseParams('?perf=1&aa=0').experiment, { aa: false, scale: null });
});
test('tramos del intervalo: porcentajes por fotograma y bloqueo a 30 fps', () => {
  assert.equal(BUCKET_EDGES.length, 5);
  assert.deepEqual(bucketPct([16.7, 16.7, 16.7, 16.7, 33.3, 33.3, 45, 60, 100, 200]), [40, 0, 0, 20, 10, 30]);
  assert.deepEqual(bucketPct([]), [0, 0, 0, 0, 0, 0]);
  const s = summarize([...Array(50).fill(16.7), ...Array(50).fill(33.3)], []);
  assert.equal(s.lock30Pct, 50); assert.equal(s.slow33, 0); assert.equal(s.buckets[0], 50); assert.equal(s.buckets[3], 50);
  assert.equal(summarize([16.7, 16.7], []).lock30Pct, 0);
});
