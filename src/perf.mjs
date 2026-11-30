// Medición de rendimiento (funciones puras, sin DOM): estadísticas de fotogramas, escenas del banco de pruebas y trayectorias
// de cámara deterministas. El panel y el ejecutor viven en perf-hud.mjs; aquí solo hay lo que se puede probar sin navegador.

export const SLOW_MS = 33.4;     // un fotograma que tarda más que esto cae por debajo de 30 fps
export const LONG_MS = 50;       // bloqueo perceptible del hilo principal
export const SCHEMA = 'caeliscope-perf/1';
export const SANTIAGO = { lat: -33.45, lon: -70.66 };
// Planetas con lunas dibujadas, por orden de preferencia para la escena de lunas.
export const MOON_PLANETS = ['Jupiter', 'Saturno', 'Marte', 'Urano', 'Neptuno'];

const num = (x) => (Number.isFinite(x) ? x : 0);

export function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const i = (sorted.length - 1) * Math.min(1, Math.max(0, p)), lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const r2 = (x) => Math.round(num(x) * 100) / 100;

// intervals: ms entre fotogramas consecutivos (requestAnimationFrame). cpu: ms que tardó en ejecutarse el código de cada fotograma.
export function summarize(intervals, cpu = []) {
  const iv = intervals.filter(Number.isFinite), sv = [...iv].sort((a, b) => a - b);
  const cv = cpu.filter(Number.isFinite), sc = [...cv].sort((a, b) => a - b);
  const total = iv.reduce((s, v) => s + v, 0), cpuTotal = cv.reduce((s, v) => s + v, 0);
  const p50 = percentile(sv, 0.5);
  return {
    frames: iv.length, durationMs: r2(total), fps: r2(total ? (iv.length / total) * 1000 : 0),
    interval: { mean: r2(mean(iv)), p50: r2(p50), p95: r2(percentile(sv, 0.95)), p99: r2(percentile(sv, 0.99)), max: r2(sv[sv.length - 1] || 0) },
    cpu: { mean: r2(mean(cv)), p95: r2(percentile(sc, 0.95)), max: r2(sc[sc.length - 1] || 0) },
    slow33: iv.filter((v) => v > SLOW_MS).length, slow50: iv.filter((v) => v > LONG_MS).length,
    // Parte del tiempo en que el código JavaScript estuvo ocupado. No es una medida de GPU: si el intervalo es largo y esta cifra es baja,
    // el límite está fuera del código de la página (GPU, composición o la frecuencia de la pantalla).
    jsBusyPct: r2(total ? (cpuTotal / total) * 100 : 0),
    refreshHzEstimate: r2(p50 ? 1000 / p50 : 0),
  };
}

// ?perf=1 muestra el panel. ?bench=B1..B7 | all | custom ejecuta el banco (y muestra el panel). &dur=<segundos> (1–300, por defecto 30).
export function parseParams(search) {
  const q = new URLSearchParams(search || '');
  const bench = (q.get('bench') || '').trim();
  const ok = bench === 'all' || bench === 'custom' || SCENES.some((s) => s.id === bench);
  const d = Number(q.get('dur')), durMs = (Number.isFinite(d) && d >= 1 && d <= 300 ? d : 30) * 1000;
  const custom = { at: q.get('at') || null, lat: q.has('lat') ? Number(q.get('lat')) : null, lon: q.has('lon') ? Number(q.get('lon')) : null,
    az: q.has('az') ? Number(q.get('az')) : 180, alt: q.has('alt') ? Number(q.get('alt')) : 30, fov: q.has('fov') ? Number(q.get('fov')) : 100 };
  return { perf: q.get('perf') === '1' || ok, bench: ok ? bench : null, durMs, custom };
}

// Escenas. `fromLoad`: se mide desde que carga la página (portada). Las demás se ejecutan ya dentro del cielo.
export const SCENES = [
  { id: 'B1', name: 'Portada, globo y vuelo al cielo', fromLoad: true },
  { id: 'B2', name: 'Cielo de día', iso: '2026-06-21T16:00:00Z', observer: SANTIAGO, camera: { sweep: 360, alt: 25, fov: 100 } },
  { id: 'B3', name: 'Noche con Vía Láctea', iso: '2026-06-22T02:00:00Z', observer: SANTIAGO, camera: { sweep: 360, alt: 30, fov: 100 } },
  { id: 'B4', name: 'Zoom a un planeta con lunas', iso: '2026-06-22T02:00:00Z', observer: SANTIAGO, moons: true, target: 'moonPlanet' },
  // Eclipse total de Sol del 2 de julio de 2019 en el norte de Chile. El informe guarda `eclipse` para comprobar que hay totalidad.
  { id: 'B5', name: 'Eclipse solar total', iso: '2019-07-02T20:39:00Z', observer: { lat: -29.26, lon: -70.74 }, target: 'Sol' },
  { id: 'B6', name: 'Estelas de estrellas', iso: '2026-06-22T02:00:00Z', observer: SANTIAGO, camera: { sweep: 90, alt: 30, fov: 100 }, trails: true },
  { id: 'B7', name: 'Reposo (sin cambios en pantalla)', iso: '2026-06-22T02:00:00Z', observer: SANTIAGO, camera: { sweep: 0, az: 180, alt: 30, fov: 100 } },
];
export const sceneById = (id) => SCENES.find((s) => s.id === id) || null;

const wrap360 = (x) => ((x % 360) + 360) % 360;
// Posición de la cámara en el instante t (ms desde que empieza la medición). Determinista: la misma escena da siempre el mismo recorrido.
export function cameraAt(scene, t, durMs) {
  const c = scene && scene.camera; if (!c) return null;
  const f = durMs > 0 ? Math.min(1, Math.max(0, t / durMs)) : 0;
  return { az: wrap360((c.az ?? 0) + c.sweep * f), alt: c.alt, fov: c.fov };
}
// Modo de estelas en el instante t: 1 = en vivo, 2 = ciclo completo (mitad y mitad), 0 = apagado.
export function trailModeAt(scene, t, durMs) { return scene && scene.trails ? (t < durMs / 2 ? 1 : 2) : 0; }

// Primer instante (de hora en hora, hasta `hours` horas) en que algún planeta con lunas está sobre `minAlt`. altOf(key, ms) → grados.
export function pickMoonPlanet(altOf, baseMs, hours = 24, minAlt = 15) {
  for (let h = 0; h <= hours; h++) {
    const ms = baseMs + h * 3600000;
    for (const key of MOON_PLANETS) { const alt = altOf(key, ms); if (alt > minAlt) return { ms, key, alt: r2(alt) }; }
  }
  return null;
}

// Escena personalizada: ?bench=custom&at=<ISO UTC>&lat=&lon=&az=&alt=&fov=
export function customScene(custom) {
  const iso = custom.at && Number.isFinite(Date.parse(custom.at)) ? new Date(custom.at).toISOString() : null;
  const hasObs = Number.isFinite(custom.lat) && Number.isFinite(custom.lon) && Math.abs(custom.lat) <= 90 && Math.abs(custom.lon) <= 180;
  return { id: 'custom', name: 'Escena personalizada', iso, observer: hasObs ? { lat: custom.lat, lon: custom.lon } : SANTIAGO,
    camera: { sweep: 0, az: wrap360(custom.az), alt: Math.min(90, Math.max(-90, custom.alt)), fov: Math.min(180, Math.max(1, custom.fov)) } };
}

export function chromeVersion(ua) { const m = /(?:Chrome|CriOS)\/(\d+(?:\.\d+){0,3})/.exec(ua || ''); return m ? m[1] : null; }

export function buildReport({ env, app, runs, generated }) {
  return { schema: SCHEMA, generated: generated || new Date().toISOString(), env, app, runs };
}
export function summaryLine(run) {
  const s = run.summary; if (!s) return `${run.id}: sin datos`;
  return `${run.id} · ${s.fps} fps · p95 ${s.interval.p95} ms · >33 ms: ${s.slow33} · JS ${s.jsBusyPct} %`;
}
