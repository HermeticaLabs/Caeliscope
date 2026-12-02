// Panel de rendimiento (?perf=1) y ejecutor del banco de pruebas (?bench=...). Solo mide: no cambia nada del producto salvo
// durante un banco, que fija instante, lugar y cámara y luego los restaura. Sin parámetros en la dirección, createPerf devuelve null
// y el costo en el bucle de dibujo es una comprobación de null.
import { parseParams, parseExperiment, SCENES, sceneById, summarize, cameraAt, trailModeAt, pickMoonPlanet, customScene, chromeVersion, buildReport, summaryLine } from './perf.mjs';

const WARM_MS = 2000, B1_SKIP_AT = 4000, B1_TAIL = 3000, SKY_READY_FLOW = 1800, TO_SKY_TIMEOUT = 60000;

export function createPerf({ renderer, sky, version = '' } = {}) {
  const P = parseParams(location.search);
  if (!P.perf || !renderer || !sky) return null;

  // ── Estado de medición ──
  let beginAt = 0, prevT = null, hudAt = 0, batt = null;
  const ring = { iv: [], cpu: [] };                       // últimos 120 fotogramas, para el panel
  const rec = { on: false, iv: [], cpu: [], long: [], heap0: 0, heapMax: 0, batt0: null, tStart: 0, tAbs0: 0, hiddenMs: 0 };
  const loaf = [];                                      // fotogramas largos (≥ 50 ms) con los scripts que los causaron (Long Animation Frames, Chrome ≥ 123)
  let hiddenAt = null, wake = null;
  const queue = [], results = []; let cur = null, saved = null, finished = false;
  const tLoad0 = performance.now();

  try { if ('PerformanceObserver' in window) new PerformanceObserver((l) => { if (rec.on) for (const e of l.getEntries()) rec.long.push(e.duration); }).observe({ entryTypes: ['longtask'] }); } catch { /* sin longtask */ }
  try { if ('PerformanceObserver' in window && PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) new PerformanceObserver((l) => { for (const e of l.getEntries()) loaf.push(e); if (loaf.length > 400) loaf.shift(); }).observe({ type: 'long-animation-frame', buffered: true }); } catch { /* sin LoAF */ }
  const lockScreen = async () => { try { if (navigator.wakeLock && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch { wake = null; } };
  const unlockScreen = () => { try { wake && wake.release(); } catch { /* ya liberado */ } wake = null; };
  document.addEventListener('visibilitychange', () => {   // una pestaña oculta pausa el dibujo: la escena que la sufra se marca como inválida
    if (document.hidden) hiddenAt = performance.now();
    else { if (hiddenAt != null && rec.on) rec.hiddenMs += performance.now() - hiddenAt; hiddenAt = null; if (cur || queue.length) lockScreen(); }
  });
  try { navigator.getBattery && navigator.getBattery().then((b) => { batt = b; }); } catch { /* sin batería */ }

  const heapMB = () => (performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null);
  const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

  function env() {
    const gl = renderer.getContext(), at = gl.getContextAttributes ? gl.getContextAttributes() : {}, dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const nav = performance.getEntriesByType('navigation')[0], fcp = performance.getEntriesByType('paint').find((p) => p.name === 'first-contentful-paint');
    const res = performance.getEntriesByType('resource'), by = {};
    for (const e of res) { const k = e.initiatorType || 'otro'; by[k] = by[k] || { count: 0, transferBytes: 0, decodedBytes: 0 }; by[k].count++; by[k].transferBytes += e.transferSize || 0; by[k].decodedBytes += e.decodedBodySize || 0; }
    const big = [...res].sort((a, b) => (b.transferSize || 0) - (a.transferSize || 0)).slice(0, 8).map((e) => ({ name: e.name.replace(location.origin, ''), bytes: e.transferSize || 0, ms: Math.round(e.duration) }));
    return {
      userAgent: navigator.userAgent, chrome: chromeVersion(navigator.userAgent), platform: navigator.platform, cores: navigator.hardwareConcurrency || null, deviceMemoryGB: navigator.deviceMemory || null,
      screen: { w: screen.width, h: screen.height }, window: { w: innerWidth, h: innerHeight }, devicePixelRatio: devicePixelRatio, canvas: { w: renderer.domElement.width, h: renderer.domElement.height },
      pixelRatioUsed: renderer.getPixelRatio(),
      gl: { webgl2: !!renderer.capabilities.isWebGL2, vendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : null, renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null,
        maxTextureSize: renderer.capabilities.maxTextureSize, maxAnisotropy: renderer.capabilities.getMaxAnisotropy(), precision: renderer.capabilities.precision, antialias: !!at.antialias, samples: gl.getParameter(gl.SAMPLES),
        floatRenderTarget: !!gl.getExtension('EXT_color_buffer_float'), floatLinear: !!gl.getExtension('OES_texture_float_linear') },
      timing: { domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null, loadMs: nav ? Math.round(nav.loadEventEnd) : null, firstContentfulPaintMs: fcp ? Math.round(fcp.startTime) : null },
      resources: { list: res.map((e) => ({ name: e.name.replace(location.origin, ''), type: e.initiatorType, start: Math.round(e.startTime), end: Math.round(e.responseEnd), transfer: e.transferSize || 0, decoded: e.decodedBodySize || 0 })).sort((a, b) => a.start - b.start), count: res.length, transferBytes: res.reduce((s, e) => s + (e.transferSize || 0), 0), byType: by, largest: big },
      prefersReducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches, saveData: !!(navigator.connection && navigator.connection.saveData), connection: navigator.connection ? navigator.connection.effectiveType || null : null,
    };
  }
  const appState = () => ({ version, mode: sky.mode, lang: document.documentElement.lang || null, experiment: parseExperiment(location.search), ui: { ...sky.ui }, observer: { lat: sky.obs.lat, lon: sky.obs.lon }, projectionMode: sky.view.mode, url: location.search });
  const gpuNow = () => ({ textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries, drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, points: renderer.info.render.points });

  // ── Registro ──
  const loafSimple = (e) => ({ t: Math.round(e.startTime), dur: Math.round(e.duration), blocking: Math.round(e.blockingDuration || 0), renderStartMs: e.renderStart ? Math.round(e.renderStart - e.startTime) : null,
    scripts: (e.scripts || []).slice().sort((a, b) => b.duration - a.duration).slice(0, 3).map((x) => ({ invoker: x.invoker || '', type: x.invokerType || '', src: (x.sourceURL || '').replace(location.origin, ''), fn: x.sourceFunctionName || '', pos: x.sourceCharPosition ?? null, dur: Math.round(x.duration), forcedLayoutMs: Math.round(x.forcedStyleAndLayoutDuration || 0) })) });
  function startRec(fromBoot = false) { rec.on = true; rec.tAbs0 = fromBoot ? 0 : performance.now(); rec.hiddenMs = 0; rec.iv = []; rec.cpu = []; rec.long = []; rec.heap0 = heapMB(); rec.heapMax = rec.heap0 || 0; rec.batt0 = batt ? { level: batt.level, charging: batt.charging } : null; rec.tStart = performance.now(); }
  function stopRec() { rec.on = false; }
  function pushRun(sceneId, name, extra = {}) {
    const s = summarize(rec.iv, rec.cpu), t1 = performance.now(), maxIv = rec.iv.length ? Math.max(...rec.iv) : 0;
    const frames = loaf.filter((e) => e.startTime >= rec.tAbs0 && e.startTime <= t1).sort((a, b) => b.duration - a.duration);
    const reason = rec.hiddenMs > 0 ? `pestaña oculta ${Math.round(rec.hiddenMs / 1000)} s` : maxIv > 3000 ? `hueco de ${Math.round(maxIv / 1000)} s sin dibujar (¿segundo plano?)` : null;
    results.push({ id: sceneId, name, summary: s, invalid: !!reason, invalidReason: reason, hiddenMs: Math.round(rec.hiddenMs),
      longFrames: { count: frames.length, totalBlockingMs: Math.round(frames.reduce((a, e) => a + (e.blockingDuration || 0), 0)), worst: frames.slice(0, 20).map(loafSimple) }, longTasks: { count: rec.long.length, totalMs: Math.round(rec.long.reduce((a, b) => a + b, 0)) }, heapMB: { start: r1(rec.heap0), end: r1(heapMB()), max: r1(rec.heapMax) },
      battery: rec.batt0 && batt ? { start: rec.batt0, end: { level: batt.level, charging: batt.charging } } : null, gpu: gpuNow(), sinceLoadMs: Math.round(performance.now() - tLoad0), ...extra });
  }

  // ── Banco de pruebas: máquina de estados avanzada desde begin() ──
  function nextScene() {
    const id = queue.shift();
    if (!id) return endAll();
    const scene = id === 'custom' ? customScene(P.custom) : sceneById(id);
    cur = { scene, stage: scene.fromLoad ? 'b1' : 'toSky', t0: null, skipped: false, goSky: false, events: [], lastMode: null, stageT: null, notes: {} };
    if (scene.fromLoad) startRec(true);
  }
  function endAll() {
    cur = null; finished = true; restore(); unlockScreen();
    const report = buildReport({ env: env(), app: appState(), runs: results }); window.__perfReport = report; hud.setReport(report);
  }
  function restore() {
    if (!saved) return;
    try { sky.speed = 1; sky.simMs = Date.now(); sky.setObserver(saved.obs.lat, saved.obs.lon); sky.ui.mn = saved.mn; sky.applyUi(); sky.setTrailMode(0); } catch { /* estado ya cambiado */ }
    saved = null;
  }
  function applySetup(sc) {
    saved = saved || { obs: { ...sky.obs }, mn: !!sky.ui.mn };
    sky.speed = 0;
    if (sc.observer) sky.setObserver(sc.observer.lat, sc.observer.lon);
    if (sc.iso) sky.simMs = Date.parse(sc.iso);
    sky.ui.mn = !!sc.moons; sky.applyUi();
    sky.setTrailMode(0);
    sky.update();
    if (sc.target === 'moonPlanet') {
      const pick = pickMoonPlanet((key, ms) => { sky.simMs = ms; sky.update(); return sky.last[key].alt_apparent_deg; }, Date.parse(sc.iso));
      if (pick) { sky.simMs = pick.ms; sky.update(); sky.zoomBody(pick.key); cur.notes.target = pick; } else { cur.notes.target = null; cur.notes.warning = 'Ningún planeta con lunas sobre el horizonte en 24 h; se mide la vista general'; }
    } else if (sc.target) { sky.zoomBody(sc.target); cur.notes.target = sc.target; }
  }
  function tick(t) {
    if (!cur) return;
    const sc = cur.scene;
    if (cur.stage === 'b1') {                                              // portada: se mide desde la primera imagen
      if (cur.t0 == null) cur.t0 = t;
      const mode = sky.mode; if (mode !== cur.lastMode) { cur.events.push({ mode, atMs: Math.round(t - cur.t0) }); cur.lastMode = mode; }
      if (!cur.skipped && t - cur.t0 >= B1_SKIP_AT) { cur.skipped = true; sky.skip(); }
      if (cur.skipped && mode === 'globe' && !cur.goSky) { cur.goSky = true; sky.goSky(); }
      if (mode === 'sky') { cur.stageT = cur.stageT ?? t; if (t - cur.stageT >= B1_TAIL) { stopRec(); pushRun('B1', sc.name, { phases: cur.events }); cur = null; nextScene(); } }
      else if (t - cur.t0 > TO_SKY_TIMEOUT) { stopRec(); pushRun('B1', sc.name, { phases: cur.events, warning: 'No se llegó al cielo en 60 s' }); cur = null; nextScene(); }
      return;
    }
    if (cur.stage === 'toSky') {                                           // llegar al cielo del observador por el camino normal
      if (cur.t0 == null) cur.t0 = t;
      if (sky.mode === 'splash' && !cur.skipped) { cur.skipped = true; sky.skip(); }
      if (sky.mode === 'globe' && !cur.goSky) { cur.goSky = true; sky.goSky(); }
      if (sky.mode === 'sky' && sky.flowT > SKY_READY_FLOW) { cur.stage = 'warm'; cur.stageT = t; applySetup(sc); }
      else if (t - cur.t0 > TO_SKY_TIMEOUT) { results.push({ id: sc.id, name: sc.name, warning: 'No se llegó al cielo en 60 s' }); cur = null; nextScene(); }
      return;
    }
    const el = t - cur.stageT;
    if (cur.stage === 'warm') { const cam = cameraAt(sc, 0, P.durMs); if (cam) Object.assign(sky.view, cam); if (el >= WARM_MS) { cur.stage = 'rec'; cur.stageT = t; startRec(); } return; }
    if (cur.stage === 'rec') {
      const cam = cameraAt(sc, el, P.durMs); if (cam) Object.assign(sky.view, cam);
      if (sc.trails) { const m = trailModeAt(sc, el, P.durMs); if (m !== cur.trailMode) { cur.trailMode = m; sky.setTrailMode(m); } }
      const h = heapMB(); if (h != null && h > rec.heapMax) rec.heapMax = h;
      if (el >= P.durMs) {
        stopRec();
        pushRun(sc.id, sc.name, { target: cur.notes.target ?? null, warning: cur.notes.warning, eclipse: safe(() => sky.eclNow), simInstant: new Date(sky.simMs).toISOString(), observer: { lat: sky.obs.lat, lon: sky.obs.lon }, durationRequestedMs: P.durMs });
        cur = null; nextScene();
      }
    }
  }
  const safe = (f) => { try { const v = f(); return v === undefined ? null : JSON.parse(JSON.stringify(v)); } catch { return null; } };

  function startBench(ids) { results.length = 0; finished = false; queue.length = 0; queue.push(...ids); lockScreen(); nextScene(); }

  // ── Panel ──
  const hud = buildHud({
    onRun: (id) => { if (id === 'B1' || id === 'all') { location.search = `?bench=${id}${P.durMs !== 30000 ? '&dur=' + P.durMs / 1000 : ''}`; } else startBench([id]); },
    onReset: () => { prevT = null; ring.iv.length = 0; ring.cpu.length = 0; },
    scenes: SCENES, durS: P.durMs / 1000,
  });

  const api = {
    begin(t) {
      beginAt = performance.now();
      if (prevT !== null) { const d = t - prevT; ring.iv.push(d); if (ring.iv.length > 120) ring.iv.shift(); if (rec.on) rec.iv.push(d); }
      prevT = t; tick(t);
    },
    end() {
      const c = performance.now() - beginAt; ring.cpu.push(c); if (ring.cpu.length > 120) ring.cpu.shift(); if (rec.on) rec.cpu.push(c);
      const now = performance.now();
      if (now - hudAt > 500) { hudAt = now; hud.update({ ...summarize(ring.iv, ring.cpu), heap: r1(heapMB()), gpu: gpuNow(), canvas: { w: renderer.domElement.width, h: renderer.domElement.height }, mode: sky.mode, status: status() }); }
    },
    startBench, report: () => buildReport({ env: env(), app: appState(), runs: results }),
  };
  const status = () => (cur ? `${cur.scene.id} ${cur.stage}${cur.stage === 'rec' && prevT != null ? ` ${Math.round((prevT - cur.stageT) / 1000)}/${Math.round(P.durMs / 1000)} s` : ''}` : finished ? 'banco terminado' : '');
  addEventListener('pagehide', restore);                               // si se cierra la página a mitad de un banco, el lugar del observador vuelve a su valor
  window.__perf = api;
  if (P.benchIds.length) startBench(P.benchIds[0] === 'all' ? SCENES.map((x) => x.id) : P.benchIds);   // ?bench=B4,B5 ejecuta varias escenas seguidas
  return api;
}

// ── Interfaz del panel ──
function buildHud({ onRun, onReset, scenes, durS }) {
  const css = document.createElement('style');
  css.textContent = `#pf{position:fixed;left:8px;top:8px;z-index:99999;width:min(300px,calc(100vw - 16px));background:rgba(2,6,14,.9);color:#cfe;border:1px solid rgba(94,223,229,.45);border-radius:10px;font:12px/1.45 ui-monospace,Consolas,Menlo,monospace;padding:8px 10px;box-sizing:border-box}
#pf b{color:#5edfe5;font-weight:500}#pf .r{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}#pf button,#pf select{background:#07101c;color:#cfe;border:1px solid rgba(94,223,229,.4);border-radius:6px;padding:3px 7px;font:inherit}
#pf button:active{background:#0d1d33}#pf pre{margin:6px 0 0;white-space:pre-wrap;word-break:break-word;max-height:30vh;overflow:auto;color:#9fd}#pf.min .body{display:none}#pf .h{display:flex;justify-content:space-between;align-items:center}`;
  document.head.appendChild(css);
  const el = document.createElement('div'); el.id = 'pf';
  el.innerHTML = `<div class="h"><b>perf</b><span id="pfSt"></span><button id="pfMin" aria-label="minimizar">–</button></div><div class="body"><div id="pfLive"></div>
<div class="r"><select id="pfSel" aria-label="escena">${scenes.map((s) => `<option value="${s.id}">${s.id} ${s.name}</option>`).join('')}<option value="all">Todas (${durS} s cada una)</option></select><button id="pfRun">Medir</button></div>
<div class="r"><button id="pfReset">Reiniciar</button><button id="pfCopy">Copiar JSON</button><button id="pfDl">Descargar</button></div><pre id="pfOut"></pre></div>`;
  document.body.appendChild(el);
  const $ = (id) => el.querySelector('#' + id); let report = null;
  $('pfMin').onclick = () => el.classList.toggle('min');
  $('pfRun').onclick = () => onRun($('pfSel').value); $('pfReset').onclick = onReset;
  const text = () => JSON.stringify(report || window.__perf.report(), null, 2);
  $('pfCopy').onclick = async () => { const t = text(); try { await navigator.clipboard.writeText(t); $('pfOut').textContent = 'Copiado.'; } catch { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); $('pfOut').textContent = 'Copiado.'; } catch { $('pfOut').textContent = 'No se pudo copiar: usa Descargar.'; } ta.remove(); } };
  $('pfDl').onclick = () => { const r = report || window.__perf.report(), a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text()], { type: 'application/json' })); a.download = `caeliscope-perf-${(r.env && r.env.chrome) || 'x'}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  return {
    update(s) {
      $('pfSt').textContent = s.status || '';
      $('pfLive').innerHTML = `<b>${s.fps}</b> fps · p95 <b>${s.interval.p95}</b> ms · máx ${s.interval.max}<br>JS ${s.cpu.mean} ms (${s.jsBusyPct} %) · pantalla ≈ ${Math.round(s.refreshHzEstimate)} Hz<br>`
        + `lienzo ${s.canvas.w}×${s.canvas.h} · ${s.mode}<br>texturas ${s.gpu.textures} · geom. ${s.gpu.geometries} · llamadas ${s.gpu.drawCalls}${s.heap != null ? ` · heap ${s.heap} MB` : ''}`;
    },
    setReport(r) { report = r; $('pfOut').textContent = r.runs.map(summaryLine).join('\n') + '\n(Copiar JSON o Descargar para guardar el informe completo)'; },
  };
}
