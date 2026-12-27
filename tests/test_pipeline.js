// Node-Regressions-Harness für die reine Messpipeline (v3.3.0, Stage 1).
// Extrahiert den PURE-PIPELINE-Block direkt aus index.html (Single Source of
// Truth) und testet ihn gegen synthetische Frames - kein Browser nötig.
// Aufruf: node test_pipeline.js [pfad/zu/index.html]
'use strict';
const fs = require('fs');
const assert = require('assert');

const htmlPath = process.argv[2] || require('path').join(__dirname, '..', 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const m = html.match(/\/\* ===PURE-PIPELINE-BEGIN=== \*\/([\s\S]*?)\/\* ===PURE-PIPELINE-END=== \*\//);
if (!m) { console.error('FAIL: PURE-PIPELINE-Marker nicht gefunden'); process.exit(2); }

const P = new Function(`"use strict";
${m[1]}
return { srgbInverseEOTF, buildLinearLUT, Y_R, Y_G, Y_B, LIGHT_PROFILES,
  SIGNAL_CRIT_LIN, SIGNAL_LOW_LIN, classifySignal, sensorSignalLin, UNKNOWN_PROFILE, DETECT_MIN_CONF, profileUncertainty, analyzeFrame,
  AdaptivePPFDKalmanFilter, LightSourceDetector, SpatialFlickerDetector,
  ClippingDetector, SettleTimer, AppStatusStateMachine,
  calculatePARFromLinear, ramp01, TemporalStats, computeQuality,
  Q_CLIP_FULL, Q_CLIP_ZERO, Q_UNI_FULL, Q_UNI_ZERO,
  Q_STAB_FULL, Q_STAB_ZERO, SIGNAL_FULL_LIN, computeUncertainty,
  U_CAL_CALIBRATED, U_CAL_UNCALIBRATED, U_AUTO_CLASS_MIN,
  U_NOISE_FLOOR, U_NOISE_K, U_NOISE_MAX, computeCalib2, CALIB2_MIN_SEP, CALIB2_MIN_SLOPE, CALIB2_MAX_SLOPE,
  RollingMedian, MEDIAN_WINDOW, Q_GATE_HOLD, calibRangeStatus, CALIB_RANGE_LO, CALIB_RANGE_HI, Q_UNI_GATE_MIN_LIN, SIGNAL_CRIT_LIN, SettleTimer, readReportedExposure, heldReason,
  normalizeBlackLevel, isoCalibFactor, affineUncertaintyGain, propagateAffineUncertainty, AFFINE_GAIN_LIMIT, rampReactionObserved, verifyReactionObserved, confirmManualExposure,
  buildLinearLUT, bereichUrteil, kennlinie, kennlinieZeit, kurvenFaktor, naechsteBelichtung, kennlinieUnsicherheit, REG_ZIEL_LIN,
  exposureStatus, placeholderReason, TUNE_Y_MIN, TUNE_Y_MAX, markUnquantifiable, blackLevelShift, sameBlackLevel, BL_SHIFT_NOTICE };`)();

const W = 320, H = 240;
const LUT = P.buildLinearLUT();
let passed = 0, failed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log('  PASS  ' + name); }
  catch (e) { failed++; console.log('  FAIL  ' + name + '\n        ' + e.message); }
}
// Synthetischer Frame: fn(x,y) -> [r,g,b]
function makeFrame(fn, w = W, h = H) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let p = 0; p < w * h; p++) {
    const [r, g, b] = fn(p % w, (p / w) | 0);
    d[p * 4] = r; d[p * 4 + 1] = g; d[p * 4 + 2] = b; d[p * 4 + 3] = 255;
  }
  return d;
}
const uniform = v => makeFrame(() => [v, v, v]);
const approx = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} |${a} - ${b}| > ${tol}`);

console.log('== A: exakte sRGB-EOTF ==');
t('EOTF Endpunkte: f(0)=0, f(1)=1', () => {
  assert.strictEqual(P.srgbInverseEOTF(0), 0);
  approx(P.srgbInverseEOTF(1), 1, 1e-12);
});
t('EOTF linearer Ast: f(10/255)=c/12.92', () => {
  approx(P.srgbInverseEOTF(10 / 255), (10 / 255) / 12.92, 1e-12);
});
t('EOTF stetig am Knick 0.04045', () => {
  const a = P.srgbInverseEOTF(0.04045), b = P.srgbInverseEOTF(0.0404501);
  approx(a, b, 1e-4, 'Knick-Stetigkeit');
});
t('EOTF monoton über gesamte LUT', () => {
  for (let i = 1; i < 256; i++) assert.ok(LUT[i] >= LUT[i - 1], `LUT[${i}] < LUT[${i - 1}]`);
});
t('EOTF weicht von γ2.2 wie erwartet ab (Dokumentation der Skalierung)', () => {
  const exact = P.srgbInverseEOTF(50 / 255);
  const gamma22 = Math.pow(50 / 255, 2.2);
  const shift = (exact - gamma22) / gamma22;
  console.log(`        [info] Skalen-Shift bei 50/255: ${(shift * 100).toFixed(1)}% (gamma2.2=${gamma22.toFixed(5)} -> exact=${exact.toFixed(5)})`);
  assert.ok(shift > 0.05 && shift < 0.30, 'Shift außerhalb Erwartungsbereich');
});

console.log('== analyzeFrame: Stichprobe & Arithmetik ==');
t('Uniform 128: yMean_lin == LUT[128], gamma == 128, kein Clipping', () => {
  const f = P.analyzeFrame(uniform(128), W, H, 4, LUT);
  approx(f.yMean_lin, LUT[128], 1e-6, 'yMean_lin');
  approx(f.yMean_gamma, 128, 1e-6, 'yMean_gamma');
  assert.strictEqual(f.clippingPixels, 0);
  assert.ok(f.sampledPixels > 0);
});
t('Uniform 0 und 255: Endpunkte exakt', () => {
  approx(P.analyzeFrame(uniform(0), W, H, 4, LUT).yMean_lin, 0, 1e-9);
  const f = P.analyzeFrame(uniform(255), W, H, 4, LUT);
  approx(f.yMean_lin, 1, 1e-6);
  assert.strictEqual(f.clippingPixels, f.sampledPixels);
});
t('pixelStep 8: gleiche Mittelwerte, rowAverages konstant gefüllt', () => {
  const d = uniform(100);
  const f4 = P.analyzeFrame(d, W, H, 4, LUT), f8 = P.analyzeFrame(d, W, H, 8, LUT);
  approx(f8.yMean_lin, f4.yMean_lin, 1e-6);
  for (let r = 0; r < H; r++) approx(f8.rowAverages[r], f8.yMean_lin, 1e-9);
});
t('Farb-Frame: BT.709-Gewichtung der linearen Kanäle', () => {
  const d = makeFrame(() => [200, 100, 50]);
  const f = P.analyzeFrame(d, W, H, 4, LUT);
  approx(f.yMean_lin, P.Y_R * LUT[200] + P.Y_G * LUT[100] + P.Y_B * LUT[50], 1e-6);
});
t('Gradient (vertikal): rowAverages monoton steigend', () => {
  const d = makeFrame((x, y) => [y, y, y]); // 0 oben -> 239 unten
  const f = P.analyzeFrame(d, W, H, 4, LUT);
  for (let r = 1; r < H; r++) assert.ok(f.rowAverages[r] >= f.rowAverages[r - 1], `Zeile ${r}`);
});

console.log('== B: Unterbelichtungs-Klassifikation ==');
t('classifySignal: kritisch / schwach / ok + Grenzen', () => {
  assert.strictEqual(P.classifySignal(0.0005).level, 'critical');
  assert.strictEqual(P.classifySignal(P.SIGNAL_CRIT_LIN).level, 'low'); // Grenze: nicht mehr critical
  assert.strictEqual(P.classifySignal(0.01).level, 'low');
  assert.strictEqual(P.classifySignal(P.SIGNAL_LOW_LIN).level, 'ok'); // Grenze: ok
  assert.strictEqual(P.classifySignal(0.5).level, 'ok');
});
t('Dunkler Frame (v=5) -> critical; v=30 -> low; v=128 -> ok', () => {
  assert.strictEqual(P.classifySignal(P.analyzeFrame(uniform(5), W, H, 4, LUT).yMean_lin).level, 'critical');
  assert.strictEqual(P.classifySignal(P.analyzeFrame(uniform(30), W, H, 4, LUT).yMean_lin).level, 'low');
  assert.strictEqual(P.classifySignal(P.analyzeFrame(uniform(128), W, H, 4, LUT).yMean_lin).level, 'ok');
});

console.log('== Flicker (Regression Review #2) ==');
const flick = new P.SpatialFlickerDetector(0.95);
t('Statischer Gradient: KEINE Flicker-Meldung trotz Modulation', () => {
  const d = makeFrame((x, y) => [Math.min(255, 30 + y), Math.min(255, 30 + y), Math.min(255, 30 + y)]);
  const f = P.analyzeFrame(d, W, H, 4, LUT);
  const res = flick.detect(Array.from(f.rowAverages), 30);
  assert.ok(!res.isFlickering, `Gradient fälschlich als Flicker: ${res.modulation}%`);
});
t('Periodische Bänder (Rolling Shutter): Flicker erkannt', () => {
  const d = makeFrame((x, y) => { const v = ((y / 12) | 0) % 2 === 0 ? 40 : 220; return [v, v, v]; });
  const f = P.analyzeFrame(d, W, H, 4, LUT);
  const res = flick.detect(Array.from(f.rowAverages), 30);
  assert.ok(res.isFlickering, 'Bänder nicht erkannt');
  assert.ok(res.freq.includes('Hz'), 'Frequenzschätzung fehlt');
});

// v3.4.32: Zeilenprofile der Kontrollbilder aus den Diagnose-Protokollen vom
// 24.12.2026 (linear, x 1e4, je 3 Bildzeilen gemittelt). Ruhiger Messwert, nur
// Randabfall - bis v3.4.31 meldete die App hier Flackern.
const PROFIL_A20S = [372, 382, 391, 396, 404, 412, 424, 433, 442, 446, 455, 466, 468, 471, 472, 472, 472, 472, 470, 467, 467, 463, 461, 461, 454, 453, 446, 434, 428, 423, 416, 407, 398, 391, 382, 377, 374, 361, 353, 345];
const PROFIL_A17 = [943, 950, 956, 965, 979, 991, 1007, 1019, 1025, 1038, 1048, 1059, 1062, 1073, 1078, 1076, 1078, 1078, 1074, 1063, 1060, 1042, 1020, 1000, 984, 958, 933, 921, 895, 887, 868, 841, 828, 807, 788, 771, 746, 726, 703, 679];
const randabfall = (x, y) => 1 - 0.25 * ((x - W / 2) / (W / 2)) ** 2 - 0.25 * ((y - H / 2) / (H / 2)) ** 2;
const flickBild = fn => flick.detectFrame(P.analyzeFrame(makeFrame((x, y) => { const v = Math.round(fn(x, y)); return [v, v, v]; }), W, H, 4, LUT), 30);
t('REGRESSION (Protokolle A20s/A17): in der Mitte helleres Bild ist kein Flackern', () => {
  for (const [name, profil] of [['A20s', PROFIL_A20S], ['A17', PROFIL_A17]]) {
    const res = flick.detect(profil, 30);
    assert.ok(!res.isFlickering, `${name}: Fehlalarm mit ${res.modulation}%`);
  }
  assert.ok(!flickBild((x, y) => 180 * randabfall(x, y)).isFlickering, 'glatter Randabfall');
});
t('Heller Lichtfleck hinter Papier ist kein Flackern', () => {
  for (const [cx, cy] of [[160, 120], [80, 60], [240, 180]]) {
    const res = flickBild((x, y) => randabfall(x, y) * (90 + 110 * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / 3000)));
    assert.ok(!res.isFlickering, `Fleck bei ${cx}/${cy}: ${res.modulation}%`);
  }
});
t('Waagerechte Streifen werden auch mit Randabfall erkannt (Querformat)', () => {
  const res = flickBild((x, y) => 150 * randabfall(x, y) * (1 + 0.12 * Math.sin(2 * Math.PI * 3 * y / H)));
  assert.ok(res.isFlickering, 'Streifen nicht erkannt');
});
t('Senkrechte Streifen werden auch mit Randabfall erkannt (Hochformat)', () => {
  const bild = (x, y) => 150 * randabfall(x, y) * (1 + 0.12 * Math.sin(2 * Math.PI * 3 * x / W));
  assert.ok(flickBild(bild).isFlickering, 'Streifen nicht erkannt');
});
t('Verdrahtung: Die Messschleife prueft beide Bildrichtungen; bei pixelStep 8 gibt es keine Streifen', () => {
  assert.ok(/lastFlickerResult=flickerDetector\.detectFrame\(flickerFrame,/.test(html), 'detectFrame nicht verdrahtet');
  const f8 = P.analyzeFrame(makeFrame((x, y) => { const v = ((x / 40) | 0) % 2 ? 60 : 200; return [v, v, v]; }), W, H, 8, LUT);
  assert.ok(!flick.detectFrame(f8, 30).isFlickering);
});

console.log('== Clipping-Schwellen ==');
t('50% gesättigt -> critical; 8% -> warning; 1% -> ok', () => {
  const cd = new P.ClippingDetector();
  const mk = frac => makeFrame((x, y) => { const sat = ((x + y * W) % W) < frac * W; return sat ? [255, 255, 255] : [100, 100, 100]; });
  assert.strictEqual(cd.analyze(P.analyzeFrame(mk(0.5), W, H, 4, LUT).clippingPixels, P.analyzeFrame(mk(0.5), W, H, 4, LUT).sampledPixels).level, 'critical');
  const f8 = P.analyzeFrame(mk(0.08), W, H, 4, LUT);
  assert.strictEqual(cd.analyze(f8.clippingPixels, f8.sampledPixels).level, 'warning');
  const f1 = P.analyzeFrame(mk(0.01), W, H, 4, LUT);
  assert.strictEqual(cd.analyze(f1.clippingPixels, f1.sampledPixels).level, 'ok');
});

console.log('== FSM (Regression Review #4) ==');
t('LOW_PERF -> CLIPPING bei beginnender Übersteuerung', () => {
  const fsm = new P.AppStatusStateMachine();
  fsm.update(true, false, false, 30); // WARMUP -> STABLE
  let s;
  for (let i = 0; i < 50; i++) s = fsm.update(true, false, false, 10); // fps<18 -> LOW_PERF
  assert.strictEqual(s.id, 'LOW_PERF');
  for (let i = 0; i < 6; i++) s = fsm.update(true, false, true, 10);  // Clipping beginnt
  assert.strictEqual(s.id, 'CLIPPING', 'Clipping verliert gegen LOW_PERF');
});

console.log('== LightSourceDetector: Konfidenz bei Hysterese (v3.4.20) ==');

const rgbVon = (key) => { const p = P.LIGHT_PROFILES[key]; return [p.r * 1000, p.g * 1000, (1 - p.r - p.g) * 1000]; };
const abstand = (a, b) => Math.hypot(P.LIGHT_PROFILES[a].r - P.LIGHT_PROFILES[b].r, P.LIGHT_PROFILES[a].g - P.LIGHT_PROFILES[b].g);
function eingeschwungen(key) {
  const d = new P.LightSourceDetector();
  for (let i = 0; i < 6; i++) d.detect(...rgbVon(key));
  return d;
}

t('REGRESSION: perfekter Leuchtstoff-Treffer bei aktivem Sonnenlicht zeigt NICHT 100 %', () => {
  const d = eingeschwungen('SUNLIGHT');
  const r = d.detect(...rgbVon('WHITE_FLUO'));          // Frame 1: Hysterese haelt SUNLIGHT
  assert.strictEqual(r.id, 'SUNLIGHT', 'Hysterese sollte noch halten');
  const erwartet = 1 - 5 * abstand('WHITE_FLUO', 'SUNLIGHT');   // Abstand zum GEHALTENEN Profil
  assert.ok(Math.abs(r.conf - erwartet) < 1e-9,
    'conf=' + r.conf.toFixed(3) + ', erwartet ' + erwartet.toFixed(3) + ' (Abstand zum gehaltenen Profil)');
  assert.ok(r.conf < 0.9, 'der abgelehnte Kandidat darf die Anzeige nicht auf ~100 % ziehen');
});

t('Auch im zweiten gehaltenen Frame stimmt die Konfidenz', () => {
  const d = eingeschwungen('SUNLIGHT');
  d.detect(...rgbVon('WHITE_FLUO'));
  const r = d.detect(...rgbVon('WHITE_FLUO'));
  assert.strictEqual(r.id, 'SUNLIGHT');
  assert.ok(r.conf < 0.9, 'conf=' + r.conf.toFixed(3));
});

t('Nach dem Umschalten gehoert die volle Konfidenz zum neuen Profil', () => {
  const d = eingeschwungen('SUNLIGHT');
  let r; for (let i = 0; i < 3; i++) r = d.detect(...rgbVon('WHITE_FLUO'));
  assert.strictEqual(r.id, 'WHITE_FLUO');
  assert.ok(Math.abs(r.conf - 1) < 1e-9, 'perfekter Treffer auf dem gemeldeten Profil: conf=' + r.conf);
});

t('Ohne Hysterese-Eingriff bleibt die Konfidenz wie bisher (1 - 5*minDist)', () => {
  const d = new P.LightSourceDetector();
  const r = d.detect(...rgbVon('SODIUM_HPS'));
  assert.strictEqual(r.id, 'SODIUM_HPS');
  assert.ok(Math.abs(r.conf - 1) < 1e-9);
});

t('Festgelegtes Profil (lock) behaelt die ehrliche Konfidenz des gehaltenen Profils', () => {
  // Wird gesperrt, WAEHREND die Hysterese haelt, lieferte lock() bisher die
  // Konfidenz des abgelehnten Kandidaten dauerhaft weiter.
  const d = eingeschwungen('SUNLIGHT');
  d.detect(...rgbVon('WHITE_FLUO'));
  d.lock();
  const r = d.detect(...rgbVon('WHITE_FLUO'));
  assert.strictEqual(r.id, 'SUNLIGHT');
  assert.ok(r.conf < 0.9, 'fixiert, aber conf=' + r.conf.toFixed(3) + ' stammt vom abgelehnten Kandidaten');
});

console.log('== Lichtquelle "Unbekannt" (v3.4.33) ==');
const fremd = { 'A20s 99/42/0,7': [99, 42, 0.7], Blau: [10, 20, 200], Blurple: [200, 20, 200], Rot: [220, 20, 10] };
t('REGRESSION: Farben ohne passendes Profil sind "Unbekannt" - mit neutralem Faktor und u=0,15', () => {
  for (const [name, rgb] of Object.entries(fremd)) {
    const r = new P.LightSourceDetector().detect(...rgb);
    assert.strictEqual(r.id, 'UNKNOWN', name + ' -> ' + r.id);
    assert.strictEqual(r.name, 'Unbekannt');
    assert.strictEqual(r.factor, 0.0185);
    assert.ok(r.conf < P.DETECT_MIN_CONF, name + ': ' + r.conf);
    assert.strictEqual(P.profileUncertainty(r.id), 0.15);
  }
  // Das frueher gemeldete Profil bleibt fuer alte Auto-Kalibrierungen bekannt.
  assert.strictEqual(new P.LightSourceDetector().detect(99, 42, 0.7).nearest, 'SODIUM_HPS');
});
t('Bekannte Farben bleiben erkannt: Profile selbst, A17 (102/85/68), HPS mit Abweichung', () => {
  for (const id of ['SUNLIGHT', 'SODIUM_HPS', 'WHITE_FLUO']) assert.strictEqual(new P.LightSourceDetector().detect(...rgbVon(id)).id, id);
  assert.strictEqual(new P.LightSourceDetector().detect(102, 85, 68).id, 'SUNLIGHT');
  assert.strictEqual(new P.LightSourceDetector().detect(178, 115, 15).id, 'SODIUM_HPS');
});
t('Wechsel zu und von "Unbekannt" ist so traege wie ein Profilwechsel; lock haelt ihn', () => {
  const d = eingeschwungen('SUNLIGHT'), blau = fremd.Blau;
  assert.deepStrictEqual([1, 2, 3].map(() => d.detect(...blau).id), ['SUNLIGHT', 'SUNLIGHT', 'UNKNOWN']);
  assert.deepStrictEqual([1, 2, 3].map(() => d.detect(...rgbVon('SUNLIGHT')).id), ['UNKNOWN', 'UNKNOWN', 'SUNLIGHT']);
  const f = new P.LightSourceDetector(); f.detect(...blau); f.lock();
  const r = f.detect(...rgbVon('SUNLIGHT'));
  assert.strictEqual(r.id, 'UNKNOWN'); assert.strictEqual(r.name, 'Unbekannt (fixiert)');
  assert.ok(r.conf < 0.5, 'fixiert mit erfundener Konfidenz: ' + r.conf);
  f.unlock(); assert.strictEqual(f.detect(...rgbVon('SUNLIGHT')).id, 'SUNLIGHT');
});
t('"Zu dunkel" bleibt davon getrennt und nennt kein naechstes Profil', () => {
  const r = new P.LightSourceDetector().detect(3, 3, 3);
  assert.strictEqual(r.name, 'Zu dunkel'); assert.strictEqual(r.nearest, null);
});
t('Herleitung im Code: u=0,15 aus der Spanne der Profil-Tabelle, Schwelle = halber Abstand Sonne-HPS', () => {
  const wert = (rgb, id, f) => P.calculatePARFromLinear(...rgb, id) * f;
  let lo = 1, hi = 1;
  const a20s = [99, 42, 0.7].map(v => P.srgbInverseEOTF(v / 255));
  for (const [rgb, ohneHps] of [[[0, 0, 1], true], [[1, 0.05, 1], true], [[1, 0, 0], false], [a20s, false]]) {
    for (const [id, p] of Object.entries(P.LIGHT_PROFILES)) {
      if (ohneHps && id === 'SODIUM_HPS') continue;
      const q = wert(rgb, id, p.factor) / wert(rgb, 'UNKNOWN', P.UNKNOWN_PROFILE.factor);
      lo = Math.min(lo, q); hi = Math.max(hi, q);
    }
  }
  approx(lo, 0.757, 0.005, 'untere Grenze'); approx(hi, 1.27, 0.005, 'obere Grenze');
  approx((hi - lo) / 2 / Math.sqrt(3), P.UNKNOWN_PROFILE.u, 0.005, 'u');
  approx((1 - P.DETECT_MIN_CONF) / 5, abstand('SUNLIGHT', 'SODIUM_HPS') / 2, 0.005, 'Schwelle');
});
t('"Unbekannt" ist nicht waehlbar und kein Ziel der Erkennung', () => {
  assert.ok(!('UNKNOWN' in P.LIGHT_PROFILES));
});
t('Blau, Blurple: Zahlenwert wie bis v3.4.32 (dort "Sonnenlicht")', () => {
  for (const rgb of [[0, 0, 1], [1, 0.05, 1]]) assert.strictEqual(
    P.calculatePARFromLinear(...rgb, 'UNKNOWN') * P.UNKNOWN_PROFILE.factor, P.calculatePARFromLinear(...rgb, 'SUNLIGHT') * P.LIGHT_PROFILES.SUNLIGHT.factor);
});
t('Signal zaehlt den hellsten Farbkanal: gut belichtetes Blau ist nicht "zu dunkel", Weiss unveraendert', () => {
  assert.strictEqual(P.classifySignal(P.sensorSignalLin(0, 0, 0.03)).level, 'ok');
  assert.strictEqual(P.classifySignal(0.0722 * 0.03).level, 'critical', 'Testaufbau: nach Augenhelligkeit waere es zu dunkel');
  const o = { clipRatio: 0, uniformityCV: 0, temporalCV: 0, yMeanLin: 0.02 };
  assert.strictEqual(P.computeQuality(o).qSignal, P.computeQuality({ ...o, signalLin: 0.02 }).qSignal);
  assert.strictEqual(P.computeQuality({ ...o, yMeanLin: 0.0072, signalLin: 0.1 }).qSignal, 1);
});

console.log('== Kalibrier-Geltungsbereich (v3.4.10) ==');

const P1 = { raw: 100, ref: 90 }, P2 = { raw: 900, ref: 1010 };
const FIT2 = P.computeCalib2(P1, P2);          // x1.15 -25.0, Null-Zone bei 21.7
const FIT1 = P.computeCalib2({ raw: 400, ref: 500 }, null); // reine Steigung, offsetfrei

t('Innerhalb der Stuetzstellen: ok', () => {
  for (const raw of [100, 300, 500, 900]) {
    assert.strictEqual(P.calibRangeStatus(raw, P1, P2, FIT2).state, 'ok', 'raw=' + raw);
  }
});

t('REGRESSION: die Null-Zone wird als eigener Zustand gemeldet', () => {
  // Punkt 1 der bekannten Grenzen: unterhalb |offset|/slope klemmt der
  // Aufrufer auf 0 - das ist keine Messung mehr, sondern ein Artefakt.
  const zeroAt = -FIT2.offset / FIT2.slope;
  assert.ok(Math.abs(zeroAt - 21.74) < 0.1, 'Testaufbau: Null-Zone bei ' + zeroAt.toFixed(2));
  for (const raw of [1, 10, 21]) {
    const r = P.calibRangeStatus(raw, P1, P2, FIT2);
    assert.strictEqual(r.state, 'zero-zone', 'raw=' + raw);
    assert.ok(Math.abs(r.zeroAt - zeroAt) < 1e-9, 'zeroAt muss mitgeliefert werden');
  }
  // Knapp darueber ist es wieder "nur" Extrapolation.
  assert.strictEqual(P.calibRangeStatus(23, P1, P2, FIT2).state, 'below');
});

t('Unter- und Ueberschreitung an den dokumentierten Faktoren', () => {
  const lo = P1.raw, hi = P2.raw;
  assert.strictEqual(P.calibRangeStatus(lo * P.CALIB_RANGE_LO - 1, P1, P2, FIT2).state, 'below');
  assert.strictEqual(P.calibRangeStatus(lo * P.CALIB_RANGE_LO + 1, P1, P2, FIT2).state, 'ok');
  assert.strictEqual(P.calibRangeStatus(hi * P.CALIB_RANGE_HI + 1, P1, P2, FIT2).state, 'above');
  assert.strictEqual(P.calibRangeStatus(hi * P.CALIB_RANGE_HI - 1, P1, P2, FIT2).state, 'ok');
});

t('Ein-Punkt-Kalibrierung hat keine Null-Zone', () => {
  const r = P.calibRangeStatus(1, { raw: 400, ref: 500 }, null, FIT1);
  assert.strictEqual(r.zeroAt, 0, 'offsetfreier Fit darf keine Null-Zone melden');
  assert.strictEqual(r.state, 'below', 'weit unterhalb der Stuetzstelle -> extrapoliert');
});

t('Ein-Punkt-Fit spannt um seine eine Stuetzstelle', () => {
  const p = { raw: 400, ref: 500 };
  assert.strictEqual(P.calibRangeStatus(400, p, null, FIT1).state, 'ok');
  assert.strictEqual(P.calibRangeStatus(250, p, null, FIT1).state, 'ok');
  assert.strictEqual(P.calibRangeStatus(150, p, null, FIT1).state, 'below');
  assert.strictEqual(P.calibRangeStatus(900, p, null, FIT1).state, 'above');
});

t('Reihenfolge der Punkte ist egal', () => {
  for (const raw of [10, 50, 300, 2000]) {
    assert.strictEqual(P.calibRangeStatus(raw, P1, P2, FIT2).state,
      P.calibRangeStatus(raw, P2, P1, FIT2).state, 'raw=' + raw);
  }
});

t('Ohne Kalibrierung und ohne Stuetzstellen wird nichts behauptet', () => {
  assert.strictEqual(P.calibRangeStatus(500, P1, P2, null).state, 'uncalibrated');
  // Legacy-Faktor: Fit vorhanden, Punkte nicht -> Bereich unbekannt.
  assert.strictEqual(P.calibRangeStatus(500, null, null, FIT1).state, 'unknown');
  assert.strictEqual(P.calibRangeStatus(500, { raw: 0 }, null, FIT1).state, 'unknown');
});

t('REGRESSION (v3.4.27): Rohwert exakt 0 ist ein Messwert - Null-Zone bzw. unter dem Bereich', () => {
  // Schwarzer Frame. Mit negativem Offset klemmt die Anzeige auf 0: Null-Zone.
  assert.strictEqual(P.calibRangeStatus(0, P1, P2, FIT2).state, 'zero-zone');
  // Ohne Offset gibt es keine Null-Zone, 0 liegt aber unter jeder Stuetzstelle.
  assert.strictEqual(P.calibRangeStatus(0, { raw: 400, ref: 500 }, null, FIT1).state, 'below');
  // Stetigkeit: 0 und ein winziger Rohwert bekommen dieselbe Auskunft.
  assert.strictEqual(P.calibRangeStatus(0, P1, P2, FIT2).state, P.calibRangeStatus(1e-9, P1, P2, FIT2).state);
});

t('Unbrauchbare Rohwerte kippen die Auskunft nicht', () => {
  for (const raw of [-5, NaN, Infinity]) {
    const r = P.calibRangeStatus(raw, P1, P2, FIT2);
    assert.strictEqual(r.state, 'ok', 'raw=' + raw + ' -> ' + r.state);
    assert.ok(Number.isFinite(r.lo) && Number.isFinite(r.hi), 'Spanne muss trotzdem stimmen');
  }
});

t('Die gemeldete Spanne ist die tatsaechliche der Stuetzstellen', () => {
  const r = P.calibRangeStatus(500, P1, P2, FIT2);
  assert.strictEqual(r.lo, 100);
  assert.strictEqual(r.hi, 900);
});

console.log('== Lichtprofile: Blurple-Neuzuschnitt (v3.4.8) ==');

const erkannt = (r, g, b) => {
  const d = new P.LightSourceDetector();
  let res; for (let i = 0; i < 6; i++) res = d.detect(r * 255, g * 255, b * 255);
  return res;
};
const skala = (r, g, b, id) => P.calculatePARFromLinear(r, g, b, id) * P.LIGHT_PROFILES[id].factor;

t('REGRESSION: Warmweiss wird nicht mehr als Blurple klassifiziert', () => {
  // 2700K ohne jeden Rot-Boost landete auf LED_GROW (conf 59%) und wurde
  // dadurch ~14% zu niedrig gemessen - Faktor 0.0155 statt 0.0185.
  const res = erkannt(0.45, 0.34, 0.24);
  assert.notStrictEqual(res.id, 'LED_GROW', 'Warmweiss wieder auf dem Blurple-Profil');
  assert.strictEqual(res.factor, 0.0185, 'Faktor muss der Weisslicht-Faktor sein');
});

t('LED_GROW ist aus dem Kandidatenpool der Auto-Erkennung raus', () => {
  const kandidaten = Object.keys(new P.LightSourceDetector().profiles);
  assert.ok(!kandidaten.includes('LED_GROW'), 'noch im Pool: ' + kandidaten.join(', '));
  assert.strictEqual(P.LIGHT_PROFILES.LED_GROW.detect, false);
});

t('Kein Weisslicht-Spektrum faellt mehr auf ein Nicht-Weisslicht-Profil', () => {
  const weisstoene = [[0.42, 0.36, 0.26], [0.36, 0.38, 0.30], [0.45, 0.34, 0.24], [0.33, 0.34, 0.33]];
  for (const [r, g, b] of weisstoene) {
    const res = erkannt(r, g, b);
    assert.strictEqual(res.factor, 0.0185,
      `(${r}/${g}/${b}) -> ${res.id} mit Faktor ${res.factor}`);
  }
});

t('HPS bleibt zuverlaessig erkennbar (das Profil verdient seinen Platz)', () => {
  const res = erkannt(0.70, 0.45, 0.06);
  assert.strictEqual(res.id, 'SODIUM_HPS');
  assert.ok(res.conf > 0.5, 'Konfidenz zu niedrig: ' + res.conf.toFixed(2));
});

t('Der Schluessel LED_GROW bleibt erhalten (Kalibrierungen haengen daran)', () => {
  // calibStorageKey() bindet an den String. Ein Umbenennen des Keys wuerde
  // gespeicherte Kalibrierungen verwaisen lassen.
  assert.ok('LED_GROW' in P.LIGHT_PROFILES, 'Schluessel entfernt - Kalibrierungen verwaisen');
  assert.ok(/Blurple/i.test(P.LIGHT_PROFILES.LED_GROW.name), 'Name benennt das Spektrum nicht');
});

t('Manuelle Wahl von LED_GROW benutzt weiterhin die Blurple-Gewichte', () => {
  assert.strictEqual(P.calculatePARFromLinear(1, 0, 0, 'LED_GROW'), 0.50, 'r-Gewicht verloren');
  assert.strictEqual(P.calculatePARFromLinear(0, 1, 0, 'LED_GROW'), 0.15);
  assert.strictEqual(P.calculatePARFromLinear(0, 0, 1, 'LED_GROW'), 0.35);
});

t('Blurple-Profil wirkt selbst unter Blurple nur marginal (dokumentierte Begruendung)', () => {
  const b = [0.60, 0.12, 0.45];
  const rel = skala(...b, 'LED_GROW') / skala(...b, 'WHITE_LED');
  assert.ok(Math.abs(rel - 1) < 0.05,
    'Abweichung ' + ((rel - 1) * 100).toFixed(1) + ' % - die note im Profil nennt ~3 %');
});

console.log('== Q-Gate: nur Frame-Repraesentativitaet (v3.4.7) ==');

const qq = (o) => P.computeQuality(Object.assign(
  { clipRatio: 0, uniformityCV: 0.05, yMeanLin: 0.2, temporalCV: 0.01 }, o));

t('REGRESSION Feldfall: dunkle Szene haelt die Anzeige NICHT mehr an', () => {
  // Screenshot v3.4.6: Licht ging aus, Anzeige blieb auf 1.7 stehen mit
  // "gehalten: Signal". Wenig Signal heisst wenig Licht - das ist der
  // Messwert, kein Grund ihn einzufrieren.
  const dunkel = qq({ yMeanLin: 0.001, uniformityCV: null, temporalCV: null });
  assert.strictEqual(dunkel.q, 0, 'Q soll weiterhin 0 melden (Guete ist wirklich schlecht)');
  assert.ok(dunkel.qGate >= P.Q_GATE_HOLD,
    'Gate muss offen bleiben, qGate=' + dunkel.qGate.toFixed(3));
});

t('REGRESSION: echter Lichtwechsel (hoher temporalCV) haelt nicht an', () => {
  // Beim Uebergang hell->dunkel spitzt temporalCV zu. Genau die Aenderung
  // will man messen - halten unterdrueckt sie.
  const wechsel = qq({ temporalCV: 0.8, yMeanLin: 0.02 });
  assert.ok(wechsel.q < 0.1, 'Q faellt zu Recht');
  assert.ok(wechsel.qGate >= P.Q_GATE_HOLD, 'Gate muss offen bleiben, qGate=' + wechsel.qGate.toFixed(3));
});

t('Unrepraesentative Frames werden weiterhin gehalten', () => {
  const schraeg = qq({ uniformityCV: 0.30 });
  assert.ok(schraeg.qGate < P.Q_GATE_HOLD, 'CV 30% muss halten, qGate=' + schraeg.qGate.toFixed(3));
  assert.strictEqual(schraeg.gateWeakest, 'uniformity');

  const uebersteuert = qq({ clipRatio: 0.12 });
  assert.ok(uebersteuert.qGate < P.Q_GATE_HOLD, 'starkes Clipping muss halten');
  assert.strictEqual(uebersteuert.gateWeakest, 'clip');
});

t('REGRESSION v3.4.8: Restband knapp ueber SIGNAL_CRIT_LIN haelt nicht an', () => {
  // Der v3.4.7-Test oben setzt uniformityCV von Hand auf null und trifft damit
  // nur das Regime UNTERHALB SIGNAL_CRIT_LIN (0.003), wo analyzeFrame() cv
  // ohnehin auf null setzt. Knapp darueber liefert analyzeFrame() eine grosse
  // endliche Zahl: cv = std/zMean, bei zMean=0.0035 und einem Zonen-std von
  // 0.0015 (Vignettierung + Schwarzwert-Rest, mitteln sich nicht weg) sind das
  // 0.43 -> qUniformity = 0 -> Gate zu. Exakt der Feldfall aus v3.4.7, nur
  // ueber die Uniformitaets- statt der Signal-Achse.
  const zMean = 0.0035, zoneStd = 0.0015;
  assert.ok(zMean > P.SIGNAL_CRIT_LIN, 'Testaufbau: cv ist hier NICHT null');
  const cv = zoneStd / zMean;
  assert.ok(cv > P.Q_UNI_ZERO, 'Testaufbau: cv muss qUniformity auf 0 druecken, cv=' + cv.toFixed(3));

  const band = qq({ yMeanLin: zMean, uniformityCV: cv, temporalCV: 0.3 });
  assert.strictEqual(band.qUniformity, 0, 'qUniformity soll in der ANZEIGE weiterhin 0 sein');
  assert.ok(band.qGate >= P.Q_GATE_HOLD,
    'Gate muss offen bleiben, qGate=' + band.qGate.toFixed(3));
  assert.strictEqual(band.gateWeakest, 'clip', 'gehaltene Achse darf nicht Ausleuchtung sein');
});

t('v3.4.8: die Uniformitaets-Achse gatet oberhalb der Schwelle weiterhin', () => {
  // Gegenprobe zum Test darueber - der Fix darf die Achse nicht generell
  // abschalten, sonst faellt der Schutz vor schraeg gehaltenen Frames weg.
  const hell = qq({ yMeanLin: P.Q_UNI_GATE_MIN_LIN, uniformityCV: 0.30 });
  assert.ok(hell.qGate < P.Q_GATE_HOLD, 'CV 30% bei ausreichendem Signal muss halten');
  assert.strictEqual(hell.gateWeakest, 'uniformity');

  // Direkt unterhalb der Schwelle kippt dasselbe Frame auf "offen".
  const knappDrunter = qq({ yMeanLin: P.Q_UNI_GATE_MIN_LIN * 0.99, uniformityCV: 0.30 });
  assert.ok(knappDrunter.qGate >= P.Q_GATE_HOLD, 'unterhalb der Schwelle darf cv nicht gaten');
});

t('qGate haengt nicht vom Signal als MESSWERT ab (nur cv-Eignung, fail-open)', () => {
  // v3.4.8 praezisiert den Vertrag von v3.4.7: der Signalpegel darf das Gate
  // niemals SCHLIESSEN - er darf die Uniformitaets-Achse nur deaktivieren,
  // wenn cv dort unbeurteilbar wird. Beide Richtungen werden geprueft.
  const basis = qq({}).qGate;
  assert.ok(Number.isFinite(basis), 'qGate existiert nicht (Wert: ' + basis + ')');
  for (const y of [0.0001, 0.001, 0.01, 0.5, 5]) {
    assert.strictEqual(qq({ yMeanLin: y }).qGate, basis,
      'yMeanLin=' + y + ' hat qGate veraendert (cv unauffaellig, darf nichts aendern)');
  }
  // Fail-open: bei auffaelligem cv darf weniger Signal das Gate nur OEFFNEN.
  let vorher = 1;
  for (const y of [0.5, 0.05, P.Q_UNI_GATE_MIN_LIN, 0.01, 0.004]) {
    const g = qq({ yMeanLin: y, uniformityCV: 0.30 }).qGate;
    assert.ok(g >= vorher || y >= P.Q_UNI_GATE_MIN_LIN,
      'weniger Signal hat das Gate weiter geschlossen (yMeanLin=' + y + ')');
    vorher = g;
  }
  for (const tcv of [0, 0.05, 0.3, 2.0, null]) {
    assert.strictEqual(qq({ temporalCV: tcv }).qGate, basis, 'temporalCV=' + tcv + ' hat qGate veraendert');
  }
});

t('Q selbst bleibt der unveraenderte 4-Faktor-Index', () => {
  const q = qq({ clipRatio: 0.02, uniformityCV: 0.09, yMeanLin: 0.03, temporalCV: 0.03 });
  assert.ok(Math.abs(q.q - q.qClip * q.qUniformity * q.qSignal * q.qStability) < 1e-12,
    'Q ist nicht mehr das Produkt aller vier');
  assert.ok(q.q < q.qGate, 'Q muss strenger sein als das Gate');
});

t('gateWeakest nennt nur Gate-Achsen und ist im Label-Vokabular', () => {
  for (const o of [{ clipRatio: 0.2 }, { uniformityCV: 0.5 }, { yMeanLin: 1e-5 }, { temporalCV: 3 }]) {
    const g = P.computeQuality(Object.assign({ clipRatio: 0, uniformityCV: 0.05, yMeanLin: 0.2, temporalCV: 0.01 }, o)).gateWeakest;
    assert.ok(g === 'clip' || g === 'uniformity', 'gateWeakest = ' + g);
  }
});

t('Ende zu Ende: nach Lichtausfall laeuft die Anzeige gegen 0', () => {
  // Median -> Kalman -> Gate, so wie im Render-Pfad verdrahtet.
  const k = new P.AdaptivePPFDKalmanFilter();
  const med = new P.RollingMedian(P.MEDIAN_WINDOW);
  let x = 0;
  for (let i = 0; i < 300; i++) x = k.update(med.push(400));   // eingeschwungen hell
  assert.ok(x > 380, 'Vorbedingung: haelt 400');
  // Licht aus: Rohwert faellt auf ~0, Guete kippt ueber das Signal
  const dunkel = qq({ yMeanLin: 0.0008, uniformityCV: null, temporalCV: null });
  let gehalten = 0;
  for (let i = 0; i < 300; i++) {
    const m = med.push(0.5);
    if (dunkel.qGate >= P.Q_GATE_HOLD) x = k.update(m); else gehalten++;
  }
  assert.strictEqual(gehalten, 0, 'Gate hat ' + gehalten + ' Frames blockiert');
  assert.ok(x < 5, 'Anzeige haengt bei ' + x.toFixed(1) + ' statt gegen 0 zu laufen');
});

console.log('== Unsicherheits-Boden & README-Konsistenz (v3.4.7) ==');

// Der kleinste Wert, den die App ueberhaupt anzeigen kann: kalibriert, bestes
// Profil, manuell gewaehlt, perfekt stabil, hell ausgeleuchtet.
function unsicherheitsBodenProzentK2() {
  const uProfileMin = Math.min(...Object.values(P.LIGHT_PROFILES).map(p => p.u));
  const u = P.computeUncertainty({
    calibrated: true, profileU: uProfileMin, autoMode: false,
    temporalCV: 0, yMeanLin: 1.0
  });
  return u.uRel * 200; // x100 fuer Prozent, x2 fuer k=2
}

t('Der Boden liegt bei ~14 %, nicht bei 10 %', () => {
  const boden = unsicherheitsBodenProzentK2();
  assert.ok(Math.abs(boden - 14.3) < 0.2, 'Boden = ' + boden.toFixed(2) + ' %, erwartet ~14,3 %');
  assert.ok(boden > 12, 'Ein Boden unter 12 % waere mit u_cal=u_profile=0.05 rechnerisch unmoeglich');
});

t('u_cal und u_profile sind gleich gross - Kalibrieren allein bringt nur Faktor sqrt(2)', () => {
  // Genau das macht den Boden aus: waere u_profile vernachlaessigbar, laege er
  // bei 2*0.05 = 10 % - die Zahl, die frueher im README stand.
  const uProfileMin = Math.min(...Object.values(P.LIGHT_PROFILES).map(p => p.u));
  assert.strictEqual(uProfileMin, P.U_CAL_CALIBRATED,
    'Annahme gebrochen: bestes u_profile (' + uProfileMin + ') != u_cal (' + P.U_CAL_CALIBRATED + ')');
  const nurCal = P.U_CAL_CALIBRATED * 200;
  assert.ok(unsicherheitsBodenProzentK2() > nurCal * 1.3,
    'Boden muss deutlich ueber der reinen u_cal-Verdopplung liegen');
});

t('Kein Messverhalten kann den Boden unterschreiten', () => {
  const uProfileMin = Math.min(...Object.values(P.LIGHT_PROFILES).map(p => p.u));
  const boden = unsicherheitsBodenProzentK2();
  // Beliebig gute Stabilitaet und beliebig helles Signal helfen nicht weiter.
  for (const yMean of [0.25, 0.5, 1.0, 10]) {
    for (const tcv of [0, 0.001, 0.005]) {
      const u = P.computeUncertainty({ calibrated: true, profileU: uProfileMin, autoMode: false, temporalCV: tcv, yMeanLin: yMean });
      assert.ok(u.uRel * 200 >= boden - 1e-9,
        `yMean=${yMean} tCV=${tcv} unterschreitet den Boden: ${(u.uRel * 200).toFixed(3)}`);
    }
  }
});

t('Versionsnummer ist ueberall dieselbe (Titel, Kopfzeile, Feature-Liste, Service Worker, package.json)', () => {
  // v3.4.17 (Review): package.json stand noch auf 3.4.11, waehrend die App
  // 3.4.16 war - beim Hochzaehlen nie mitgezogen. Am Service-Worker-Cache
  // haengt dazu, ob installierte PWAs ueberhaupt aktualisieren.
  // Nur gegen das index.html im Repo sinnvoll - mit Pfad-Argument (Vergleich
  // gegen einen aelteren Stand) muesste er zwangslaeufig scheitern.
  if (process.argv[2]) return;
  const path = require('path'), root = path.join(__dirname, '..');
  const v = (re, text, wo) => { const m = text.match(re); assert.ok(m, 'Version nicht gefunden: ' + wo); return m[1]; };
  const SEM = '(\\d+\\.\\d+\\.\\d+)';
  const gefunden = {
    'Titel':         v(new RegExp('<title>PPFD Meter Pro v' + SEM + '</title>'), html, 'Titel'),
    'Kopfzeile':     v(new RegExp('class="app-title">PPFD Meter Pro v' + SEM), html, 'Kopfzeile'),
    'Feature-Liste': v(new RegExp('\\n\\s*v' + SEM + ' · Exakte'), html, 'Feature-Liste'),
    'sw.js':         v(new RegExp("CACHE='ppfd-v" + SEM + "'"), fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), 'sw.js'),
    'package.json':  JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version,
    'package-lock':  JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8')).version,
  };
  const werte = new Set(Object.values(gefunden));
  assert.strictEqual(werte.size, 1, 'Versionen laufen auseinander: ' + JSON.stringify(gefunden));
});

t('README nennt denselben Boden, den der Code rechnet', () => {
  // Die alte Angabe "±10 % kalibriert" stammte aus der uCal-KONSTANTE, nicht
  // aus dem Budget - unkalibriert faellt das nicht auf (uCal dominiert dort
  // alles), kalibriert schon. Dieser Test bindet die Doku an die Rechnung.
  const readme = fs.readFileSync(require('path').join(__dirname, '..', 'README.md'), 'utf8');
  const boden = Math.round(unsicherheitsBodenProzentK2());
  assert.ok(new RegExp('±' + boden + '\\s*%').test(readme),
    'README nennt den berechneten Boden ±' + boden + ' % nicht');
  assert.ok(!/±10\s*%\s*kalibriert/.test(readme), 'alte, zu optimistische Angabe wieder da');
});

console.log('== Belichtung und ISO gemeldet? (v3.4.21) ==');

const EXPU = 1e-4; // EXP_UNIT: gemeldete exposureTime in 100-us-Einheiten
const vorher = { exposureTime: 1 / 250, iso: 100 };

t('Gemeldete Werte werden uebernommen und als gemeldet markiert', () => {
  const r = P.readReportedExposure({ exposureTime: 160, iso: 400 }, vorher, EXPU);
  assert.ok(Math.abs(r.exposureTime - 0.016) < 1e-12);
  assert.strictEqual(r.iso, 400);
  assert.strictEqual(r.exposureReported, true);
  assert.strictEqual(r.isoReported, true);
});

t('REGRESSION: meldet das Geraet nichts, bleibt der alte Wert - aber NICHT als gemeldet', () => {
  for (const set of [{}, null, undefined, { exposureTime: undefined, iso: undefined }]) {
    const r = P.readReportedExposure(set, vorher, EXPU);
    assert.strictEqual(r.exposureReported, false, 'Flag bei ' + JSON.stringify(set));
    assert.strictEqual(r.isoReported, false);
    assert.strictEqual(r.exposureTime, vorher.exposureTime);
    assert.strictEqual(r.iso, vorher.iso);
  }
});

t('Unplausible Belichtung zaehlt als nicht gemeldet (0, negativ, NaN, Unendlich, >= 2 s, <= 1 us)', () => {
  for (const v of [0, -5, NaN, Infinity, 20001, 0.001]) {
    const r = P.readReportedExposure({ exposureTime: v, iso: 100 }, vorher, EXPU);
    assert.strictEqual(r.exposureReported, false, 'exposureTime=' + v);
    assert.strictEqual(r.exposureTime, vorher.exposureTime, 'unplausibler Wert uebernommen: ' + v);
  }
});

t('Belichtung und ISO werden unabhaengig bewertet', () => {
  const nurIso = P.readReportedExposure({ iso: 800 }, vorher, EXPU);
  assert.strictEqual(nurIso.exposureReported, false); assert.strictEqual(nurIso.isoReported, true); assert.strictEqual(nurIso.iso, 800);
  const nurExp = P.readReportedExposure({ exposureTime: 40 }, vorher, EXPU);
  assert.strictEqual(nurExp.exposureReported, true); assert.strictEqual(nurExp.isoReported, false); assert.strictEqual(nurExp.iso, 100);
});

t('Schwankt die Meldung, folgt das Flag der letzten Abfrage', () => {
  let st = { ...vorher };
  const a = P.readReportedExposure({ exposureTime: 100, iso: 200 }, st, EXPU); st = { ...st, ...a };
  assert.strictEqual(a.exposureReported, true);
  const b = P.readReportedExposure({}, st, EXPU); st = { ...st, ...b };
  assert.strictEqual(b.exposureReported, false, 'Flag blieb nach ausbleibender Meldung auf true');
  assert.ok(Math.abs(st.exposureTime - 0.01) < 1e-12, 'letzter bekannter Wert geht verloren');
});

console.log('== Gehaltener Wert sichtbar (v3.4.21) ==');

const live = { warmedUp: true, isClipping: false, stepInProgress: false, qGateOpen: true, gateWeakest: 'clip' };

t('Live-Wert: kein Halte-Grund', () => assert.strictEqual(P.heldReason(live), null));

t('Q-Gate zu: Halte-Grund nennt die Gate-Achse', () => {
  const h = P.heldReason({ ...live, qGateOpen: false, gateWeakest: 'uniformity' });
  assert.deepStrictEqual(h, { kind: 'gate', weakest: 'uniformity' });
});

t('Belichtungs-Umstellung: eigener Halte-Grund', () => {
  assert.deepStrictEqual(P.heldReason({ ...live, stepInProgress: true }), { kind: 'step' });
});

t('Uebersteuerung und Einschwingen zeigen "---" - dort KEIN zweites Abzeichen', () => {
  assert.strictEqual(P.heldReason({ ...live, isClipping: true, qGateOpen: false }), null);
  assert.strictEqual(P.heldReason({ ...live, warmedUp: false, qGateOpen: false, stepInProgress: true }), null);
});

t('Umstellung geht vor Gate (kuerzere, genauere Ursache)', () => {
  assert.strictEqual(P.heldReason({ ...live, stepInProgress: true, qGateOpen: false }).kind, 'step');
});

t('Verdrahtung: Abzeichen wird gesetzt, Zahl abgedunkelt und danach wieder normal', () => {
  assert.ok(/const held=heldReason\(/.test(html), 'processLoop ruft heldReason nicht auf');
  assert.ok(/ppfdEl\.style\.opacity=\(held\|\|placeholderShown\)\?'0\.4':''/.test(html), 'Zahl wird nicht abgedunkelt bzw. nicht zurueckgesetzt');
  assert.ok(/'Gehalten: '\+\(Q_WEAKEST_LABELS\[held\.weakest\]/.test(html), 'Abzeichen nennt den Grund nicht');
  // Muss NACH dem Zustands-Zweig stehen, sonst ueberschreibt der es wieder.
  assert.ok(html.indexOf('const held=heldReason(') > html.indexOf("dotEl.className=`status-dot active ${state.id.toLowerCase()}`;"),
    'Halte-Anzeige steht vor dem Zustands-Zweig und wird ueberschrieben');
});

t('Verdrahtung: getSettings() wird nicht mehr laufend als Live-Belichtung in die Formel uebernommen (v3.4.31)', () => {
  // In Chrome ist getSettings() ein Echo des letzten Stellbefehls. Bis v3.4.30
  // rechnete der Auto-Modus damit und der Drift-Check verglich das Echo mit sich selbst.
  const i = html.indexOf('function processLoop(');
  const f = html.slice(i, html.indexOf('function getPPFDZone', i)).replace(/\/\/.*$/gm, '');   // ohne Kommentare
  assert.ok(i > 0 && f.length > 1000, 'processLoop nicht gefunden');
  assert.ok(!/hardwareSettings\.exposureTime\s*=[^=]/.test(f) && !/Object\.assign\(hardwareSettings/.test(f), 'processLoop schreibt die Formel-Belichtung');
  assert.ok(!/getSettings\(\)/.test(f), 'processLoop fragt getSettings() ab');
  assert.ok(/exposureReported:false,isoReported:false/.test(html), 'Startzustand ist nicht "nicht gemeldet"');
  assert.ok(/\+\(fehlt&&!expStat\.placeholder\?' · '\+fehlt\+' nicht gemeldet':''\)/.test(html), 'Hinweis erscheint nicht in der Unsicherheitszeile');
});

console.log('== Kalman-Reset beim Moduswechsel (v3.4.6) ==');

t('reset() loescht den Schaetzzustand vollstaendig', () => {
  const k = new P.AdaptivePPFDKalmanFilter();
  for (let i = 0; i < 200; i++) k.update(600);
  assert.ok(k.x > 500 && k.lastMeasurement === 600, 'Vorbedingung: eingeschwungen');
  k.reset();
  assert.strictEqual(k.x, 0);
  assert.strictEqual(k.p, 1.0);
  assert.strictEqual(k.lastMeasurement, 0);
  assert.strictEqual(k.lastInnovation, 0);
});

t('reset() laesst q/r in Ruhe (Aufrufer setzt sie je Betriebsart)', () => {
  const k = new P.AdaptivePPFDKalmanFilter();
  k.r = 8.0; k.q = 0.05;              // r wie in beginMeasurementChain() fuer den Auto-Modus
  k.reset();
  assert.strictEqual(k.r, 8.0, 'r wurde ueberschrieben - Software-Gain-Tuning verloren');
  assert.strictEqual(k.q, 0.05, 'q wurde ueberschrieben');
});

t('REGRESSION: ohne reset() startet die Anzeige beim alten Wert', () => {
  // Eine neue Messkette (s. beginMeasurementChain()): eingeschwungen auf 600,
  // danach liefert sie 200.
  const alt = new P.AdaptivePPFDKalmanFilter();
  for (let i = 0; i < 400; i++) alt.update(600);
  alt.r = 8.0;
  const ersterWertOhneReset = alt.update(200);
  assert.ok(ersterWertOhneReset > 500,
    'Erwartet: erster Wert klebt am alten Zustand, war ' + ersterWertOhneReset.toFixed(1));

  const neu = new P.AdaptivePPFDKalmanFilter();
  for (let i = 0; i < 400; i++) neu.update(600);
  neu.r = 8.0; neu.reset();
  const ersterWertMitReset = neu.update(200);
  assert.ok(ersterWertMitReset < ersterWertOhneReset,
    'reset() muss den Altwert loswerden');
  assert.ok(Math.abs(ersterWertMitReset - 200) < Math.abs(ersterWertOhneReset - 200),
    'mit reset() naeher am Ist-Wert');
});

t('Nach reset() konvergiert die Schaetzung schneller auf den neuen Pegel', () => {
  const bis5 = (k, ziel) => { for (let i = 1; i <= 600; i++) { const v = k.update(ziel); if (Math.abs(v - ziel) / ziel < 0.05) return i; } return Infinity; };
  const ohne = new P.AdaptivePPFDKalmanFilter();
  for (let i = 0; i < 400; i++) ohne.update(600);
  ohne.r = 8.0;
  const mit = new P.AdaptivePPFDKalmanFilter();
  for (let i = 0; i < 400; i++) mit.update(600);
  mit.r = 8.0; mit.reset();
  const nOhne = bis5(ohne, 200), nMit = bis5(mit, 200);
  assert.ok(nMit < nOhne, `mit reset ${nMit} Frames, ohne ${nOhne} - kein Gewinn`);
});

t('REGRESSION: stehengebliebener temporalStats-Puffer kippt Q auf 0', () => {
  // Beim Moduswechsel springt yMean_lin; ein gemischter Ringpuffer erzeugt
  // einen temporalCV, der nichts mit echter Instabilitaet zu tun hat - und
  // seit dem Q-Gate (v3.4.3) die Anzeige zusaetzlich anhaelt.
  const ts = new P.TemporalStats(30);
  for (let i = 0; i < 25; i++) ts.push(0.02);   // alte Kette: dunkel
  for (let i = 0; i < 5; i++) ts.push(0.15);    // neue Kette: heller
  const cvGemischt = ts.cv();
  assert.ok(cvGemischt > 0.5, 'gemischter Puffer sollte hohen CV zeigen, war ' + cvGemischt);
  const qGemischt = P.computeQuality({ clipRatio: 0, uniformityCV: 0.03, yMeanLin: 0.15, temporalCV: cvGemischt });
  assert.ok(qGemischt.q < P.Q_GATE_HOLD, 'Q-Gate wuerde halten, q=' + qGemischt.q.toFixed(3));
  assert.strictEqual(qGemischt.weakest, 'stability');

  ts.reset();                                    // das macht beginMeasurementChain()
  for (let i = 0; i < 10; i++) ts.push(0.15);
  const qSauber = P.computeQuality({ clipRatio: 0, uniformityCV: 0.03, yMeanLin: 0.15, temporalCV: ts.cv() });
  assert.ok(qSauber.q >= P.Q_GATE_HOLD, 'nach reset muss das Gate wieder oeffnen, q=' + qSauber.q.toFixed(3));
});

t('Warmup laeuft nach dem Moduswechsel neu an (Kalman ruht so lange)', () => {
  // Waehrend des Warmups ruft der Aufrufer update() gar nicht auf - genau
  // deshalb ueberlebte das alte x bisher die vollen 300 Frames.
  const tc = new P.SettleTimer();
  for (let i = 0; i < 400; i++) tc.update();
  assert.strictEqual(tc.update().isWarmedUp, true);
  tc.reset();
  assert.strictEqual(tc.update().isWarmedUp, false, 'reset muss den Warmup neu starten');
  assert.strictEqual(tc.warmupFrames, 300);
});

console.log('== Flicker-Hysterese (v3.4.5) ==');
// Die FSM wird pro Frame aufgerufen (~60/s), die Flicker-Erkennung liefert
// aber nur 1x/s ein Ergebnis. Ohne flickerFresh zaehlte dasselbe Ergebnis 60x.
const warm = (fsm) => { fsm.update(true, false, false, 30, true); return fsm; };
// Ein Detektionsergebnis, ueber `frames` Frames an die FSM gereicht.
function sekunde(fsm, flickering, frames = 60) {
  let s;
  for (let i = 0; i < frames; i++) s = fsm.update(true, flickering, false, 30, i === 0);
  return s;
}

t('REGRESSION: eine einzelne Detektion trippt das Badge NICHT mehr', () => {
  const fsm = warm(new P.AppStatusStateMachine());
  const s = sekunde(fsm, true);
  assert.strictEqual(s.id, 'STABLE', 'ein Befund darf keine Warnung ausloesen');
  assert.strictEqual(fsm.acc.flicker, 1, 'Akkumulator darf nur 1 Schritt machen, war ' + fsm.acc.flicker);
});

t('Anhaltender Flicker loest nach FLICKER_ENTER Detektionen aus', () => {
  const fsm = warm(new P.AppStatusStateMachine());
  let s;
  for (let i = 0; i < fsm.LIMITS.FLICKER_ENTER - 1; i++) s = sekunde(fsm, true);
  assert.strictEqual(s.id, 'STABLE', 'zu frueh ausgeloest');
  s = sekunde(fsm, true);
  assert.strictEqual(s.id, 'FLICKER', 'nach ' + fsm.LIMITS.FLICKER_ENTER + ' Detektionen erwartet');
});

t('Warnung verschwindet wieder, wenn der Flicker aufhoert', () => {
  const fsm = warm(new P.AppStatusStateMachine());
  let s;
  for (let i = 0; i < 5; i++) s = sekunde(fsm, true);
  assert.strictEqual(s.id, 'FLICKER');
  for (let i = 0; i < fsm.CAPS.flicker; i++) s = sekunde(fsm, false);
  assert.strictEqual(s.id, 'STABLE', 'Badge blieb haengen, acc=' + fsm.acc.flicker);
});

t('Langer Flicker leuchtet nicht ewig nach (Deckel begrenzt das Loeschen)', () => {
  const fsm = warm(new P.AppStatusStateMachine());
  for (let i = 0; i < 300; i++) sekunde(fsm, true); // 5 Minuten Dauerbefund
  assert.ok(fsm.acc.flicker <= fsm.CAPS.flicker,
    'Akkumulator ueber dem Deckel: ' + fsm.acc.flicker);
  let s;
  for (let i = 0; i < fsm.CAPS.flicker; i++) s = sekunde(fsm, false);
  assert.strictEqual(s.id, 'STABLE', 'nach ' + fsm.CAPS.flicker + ' sauberen Sekunden erwartet');
});

t('Ausgesetzte Erkennung (CPU-Limit, zu dunkel) laesst die Warnung abklingen', () => {
  // Diese Zweige setzen isFlickering=false und melden das als frisches Ergebnis.
  // Bei Pixel-Step 8 wird seit v3.4.33 nicht mehr ausgesetzt (test_messablauf.js).
  const fsm = warm(new P.AppStatusStateMachine());
  let s;
  for (let i = 0; i < 5; i++) s = sekunde(fsm, true);
  assert.strictEqual(s.id, 'FLICKER');
  for (let i = 0; i < fsm.CAPS.flicker; i++) s = sekunde(fsm, false);
  assert.strictEqual(s.id, 'STABLE');
});

t('Ohne frisches Ergebnis ruht der Akkumulator vollstaendig', () => {
  const fsm = warm(new P.AppStatusStateMachine());
  sekunde(fsm, true);
  const vorher = fsm.acc.flicker;
  for (let i = 0; i < 200; i++) fsm.update(true, true, false, 30, false);
  assert.strictEqual(fsm.acc.flicker, vorher, 'abgelaufene Frames haben mitgezaehlt');
});

t('Clipping und FPS bleiben Pro-Frame-Groessen (Schwellen unveraendert)', () => {
  const fsm = warm(new P.AppStatusStateMachine());
  let s;
  for (let i = 0; i < fsm.LIMITS.CLIP_ENTER; i++) s = fsm.update(true, false, true, 30, false);
  assert.strictEqual(s.id, 'CLIPPING', 'Clipping muss ohne frisches Flicker-Ergebnis greifen');
});

console.log('== F: Profil-Bibliothek & Detektor ==');
t('Profile: Faktoren/Unsicherheiten plausibel, detect-Flags korrekt', () => {
  for (const [k, p] of Object.entries(P.LIGHT_PROFILES)) {
    assert.ok(p.factor > 0.005 && p.factor < 0.03, `${k}.factor=${p.factor}`);
    assert.ok(p.u > 0 && p.u <= 0.5, `${k}.u=${p.u}`);
    assert.ok(p.name && p.note, `${k} ohne name/note`);
    if (p.detect !== false) { assert.ok(typeof p.r === 'number' && typeof p.g === 'number', `${k} detect ohne Signatur`); }
  }
  assert.strictEqual(P.LIGHT_PROFILES.WHITE_LED.detect, false);
  assert.strictEqual(P.LIGHT_PROFILES.METAL_HALIDE.detect, false);
});
t('Detektor nutzt nur detect-Profile; Hysterese haelt die Wahl fest', () => {
  const det = new P.LightSourceDetector();
  // v3.4.8: LED_GROW ist zu WHITE_LED und METAL_HALIDE dazugekommen - alle
  // drei sind nur noch manuell waehlbar (Begruendung s. LIGHT_PROFILES).
  for (const k of ['WHITE_LED', 'METAL_HALIDE', 'LED_GROW']) {
    assert.ok(!(k in det.profiles), k + ' darf nicht auto-erkannt werden');
  }
  // Chromatizitaet auf der HPS-Signatur (r=0.52,g=0.41): R=133,G=105,B=18
  let r;
  for (let i = 0; i < 5; i++) r = det.detect(133, 105, 18);
  assert.strictEqual(r.id, 'SODIUM_HPS');
  // Ein einzelner abweichender Frame kippt die Wahl nicht (Hysterese 3).
  const vorher = r.id;
  const s1 = det.detect(84, 87, 84);
  assert.strictEqual(s1.id, vorher, 'ein Frame hat die Klassifikation gekippt');
});
t('calculatePARFromLinear: Gewichtungen summieren sich zu 1', () => {
  for (const id of ['LED_GROW', 'SODIUM_HPS', 'SUNLIGHT', 'WHITE_LED', 'METAL_HALIDE']) {
    const w = P.calculatePARFromLinear(1, 1, 1, id);
    approx(w, 1, 1e-9, `Gewichtssumme ${id}`);
  }
});

console.log('== Kalman & Warmup ==');
t('Kalman konvergiert auf konstante Messreihe', () => {
  const k = new P.AdaptivePPFDKalmanFilter(0.02, 2.5, 1.0, 0.0);
  let x;
  for (let i = 0; i < 60; i++) x = k.update(500);
  approx(x, 500, 25, 'Konvergenz');
});
t('Einschwingen: keine Korrektur des Messwerts, fertig nach genau 300 Frames (v3.4.18)', () => {
  // Bis v3.4.17 senkte ein "Temperatur"-Faktor den Rohwert waehrend der
  // ersten 300 Frames um bis zu 2 % - ohne Grundlage, gemessen wurde nie eine
  // Temperatur. Der Timer liefert jetzt nur noch den Fortschritt.
  const tc = new P.SettleTimer();
  const erster = tc.update();
  assert.strictEqual(erster.factor, undefined, 'Einschwingen darf den Messwert nicht korrigieren');
  assert.strictEqual(erster.isWarmedUp, false);
  let s; for (let i = 1; i < 299; i++) s = tc.update();
  assert.strictEqual(s.isWarmedUp, false, 'nach 299 Frames noch nicht eingeschwungen');
  assert.strictEqual(tc.settled, false);
  s = tc.update();
  assert.ok(s.isWarmedUp && tc.settled, 'nach 300 Frames eingeschwungen');
  assert.strictEqual(s.progress, 100);
  assert.ok(!/rawPPFD\s*\*=\s*settleStatus/.test(html), 'Messschleife multipliziert den Rohwert noch mit dem Einschwing-Status');
});

console.log('== Uniformität (3x3-CV, v3.3.1) ==');
t('Uniform-Frame: CV ≈ 0', () => {
  const f = P.analyzeFrame(uniform(128), W, H, 4, LUT);
  assert.ok(f.uniformity.cv !== null, 'CV null bei gutem Signal');
  approx(f.uniformity.cv, 0, 1e-9, 'CV uniform');
  approx(f.uniformity.mean, LUT[128], 1e-6, 'Zonen-Gesamtmittel');
});
t('Rauschdomäne (v=5): CV ist null, nicht eine Zahl', () => {
  const f = P.analyzeFrame(uniform(5), W, H, 4, LUT);
  assert.strictEqual(f.uniformity.cv, null);
});
t('Vertikaler Gradient: CV trifft semi-analytischen Erwartungswert', () => {
  const d = makeFrame((x, y) => [y, y, y]);
  const f = P.analyzeFrame(d, W, H, 4, LUT);
  // Erwartung: Zeilenbänder 0-79 / 80-159 / 160-239, Spalten identisch
  const band = (a, b) => { let s = 0; for (let y = a; y <= b; y++) s += LUT[y]; return s / (b - a + 1); };
  const A = band(0, 79), B = band(80, 159), C = band(160, 239);
  const zones = [A, A, A, B, B, B, C, C, C];
  const mu = zones.reduce((s, v) => s + v, 0) / 9;
  const cvExp = Math.sqrt(zones.reduce((s, v) => s + (v - mu) ** 2, 0) / 9) / mu;
  approx(f.uniformity.cv, cvExp, 0.02, `CV gradient (erwartet ~${cvExp.toFixed(3)})`);
  console.log(`        [info] Gradient v=0..239 -> CV ${(f.uniformity.cv * 100).toFixed(1)}%`);
});
t('Zentrum-Hotspot: CV deutlich größer als beim Gradienten', () => {
  const grad = P.analyzeFrame(makeFrame((x, y) => [y, y, y]), W, H, 4, LUT);
  const hot = P.analyzeFrame(makeFrame((x, y) => {
    const cx = x - W / 2, cy = y - H / 2;
    const v = (cx * cx + cy * cy < 2500) ? 240 : 40; // heller Fleck in der Mitte
    return [v, v, v];
  }), W, H, 4, LUT);
  console.log(`        [info] Hotspot -> CV ${(hot.uniformity.cv * 100).toFixed(1)}% vs Gradient ${(grad.uniformity.cv * 100).toFixed(1)}%`);
  assert.ok(hot.uniformity.cv > grad.uniformity.cv * 1.3, 'Hotspot-CV nicht klar höher');
});
t('Zonen-Stichprobe: Summe = sampledPixels, alle Zonen belegt (4x und 8x)', () => {
  for (const step of [4, 8]) {
    const f = P.analyzeFrame(uniform(100), W, H, step, LUT);
    // zoneCounts nicht exportiert -> indirekt: 9 Zonen, Mittel konsistent
    for (let z = 0; z < 9; z++) approx(f.uniformity.zoneMeans[z], LUT[100], 1e-6, `Zone ${z} @${step}x`);
  }
});

console.log('== Schwarzwert-Subtraktion (v3.3.7/v3.3.16) ==');
t('Default-Parameter: Aufruf ohne blackLevelLin ≡ 0', () => {
  const a = P.analyzeFrame(uniform(128), W, H, 4, LUT);
  const b = P.analyzeFrame(uniform(128), W, H, 4, LUT, 0);
  approx(a.yMean_lin, b.yMean_lin, 1e-12, 'yMean_lin abweichend');
  approx(a.uniformity.cv ?? -1, b.uniformity.cv ?? -1, 1e-12, 'CV abweichend');
});
t('Subtraktion exakt: yMean_lin == LUT[128] - bl', () => {
  const bl = 0.05;
  const f = P.analyzeFrame(uniform(128), W, H, 4, LUT, bl);
  approx(f.yMean_lin, LUT[128] - bl, 1e-6, 'yMean_lin');
  approx(f.avgR_lin, LUT[128] - bl, 1e-6, 'avgR_lin (Kanal-Subtraktion)');
});
t('Clamp bei 0: Offset > Signal -> 0, nicht negativ; CV null (Rauschdomäne)', () => {
  const f = P.analyzeFrame(uniform(5), W, H, 4, LUT, 0.01); // LUT[5]≈0.0017 < 0.01
  assert.strictEqual(f.yMean_lin, 0);
  assert.strictEqual(f.avgR_lin, 0);
  assert.strictEqual(f.uniformity.cv, null);
});
t('rowAverages subtrahiert (Flicker-Pfad sieht denselben Offset)', () => {
  const bl = 0.02;
  const f = P.analyzeFrame(uniform(100), W, H, 4, LUT, bl);
  for (let r = 0; r < H; r += 60) approx(f.rowAverages[r], LUT[100] - bl, 1e-6, `Zeile ${r}`);
});
t('Clipping-Zählung unberührt (kodierte Domäne, vor Subtraktion)', () => {
  const f = P.analyzeFrame(uniform(255), W, H, 4, LUT, 0.5);
  assert.strictEqual(f.clippingPixels, f.sampledPixels);
  approx(f.yMean_lin, 1 - 0.5, 1e-6, 'yMean_lin bei Sättigung minus bl');
});
t('Zonen-CV steigt mit Offset (sigma_zones konstant, mu sinkt)', () => {
  const d = makeFrame((x, y) => [y, y, y]); // vertikaler Gradient 0..239
  const cv0 = P.analyzeFrame(d, W, H, 4, LUT, 0).uniformity.cv;
  const cvB = P.analyzeFrame(d, W, H, 4, LUT, 0.02).uniformity.cv;
  console.log(`        [info] Gradient-CV ohne/mit bl=0.02: ${(cv0 * 100).toFixed(1)}% -> ${(cvB * 100).toFixed(1)}%`);
  assert.ok(cvB > cv0, 'CV müsste durch Offset-Subtraktion steigen');
});

console.log('== Qualitätsindex Q (v3.3.2) ==');
t('ramp01: Endpunkte, Mitte 0.5, Monotonie, invertierte Rampe', () => {
  assert.strictEqual(P.ramp01(0, 0.01, 0.15), 1);
  assert.strictEqual(P.ramp01(0.2, 0.01, 0.15), 0);
  approx(P.ramp01(0.08, 0.01, 0.15), 0.5, 1e-9, 'Smoothstep-Mitte');
  let prev = 1;
  for (let x = 0; x <= 0.2; x += 0.01) { const v = P.ramp01(x, 0.01, 0.15); assert.ok(v <= prev + 1e-12); prev = v; }
  // invertiert (x1<x0): "mehr ist besser"
  assert.strictEqual(P.ramp01(0.1, 0.04, 0.003), 1);
  assert.strictEqual(P.ramp01(0.001, 0.04, 0.003), 0);
});
t('TemporalStats: <5 Samples -> null; konstant -> ~0; alternierend -> hoch', () => {
  const ts = new P.TemporalStats(30);
  for (let i = 0; i < 4; i++) ts.push(0.1);
  assert.strictEqual(ts.cv(), null);
  ts.push(0.1);
  approx(ts.cv(), 0, 1e-12, 'konstante Reihe');
  const ts2 = new P.TemporalStats(30);
  for (let i = 0; i < 20; i++) ts2.push(i % 2 === 0 ? 0.1 : 0.2);
  approx(ts2.cv(), 0.05 / 0.15, 1e-9, 'alternierende Reihe');
  const ts3 = new P.TemporalStats(10);
  for (let i = 0; i < 50; i++) ts3.push(0.1);
  assert.strictEqual(ts3.buf.length, 10, 'Ringpuffer begrenzt');
});
t('computeQuality: ideale Bedingungen -> Q ≈ 1', () => {
  const r = P.computeQuality({ clipRatio: 0, uniformityCV: 0.02, yMeanLin: 0.2, temporalCV: 0.01 });
  approx(r.q, 1, 1e-9); assert.strictEqual(r.weakest, 'clip'); // alle 1 -> erster Eintrag
});
t('computeQuality: Clipping dominant -> Q=0, weakest=clip', () => {
  const r = P.computeQuality({ clipRatio: 0.2, uniformityCV: 0.02, yMeanLin: 0.2, temporalCV: 0.01 });
  assert.strictEqual(r.q, 0); assert.strictEqual(r.weakest, 'clip');
});
t('computeQuality: null-Komponenten sind neutral (keine Doppelbestrafung)', () => {
  const r = P.computeQuality({ clipRatio: 0, uniformityCV: null, yMeanLin: 0.001, temporalCV: null });
  assert.strictEqual(r.qUniformity, 1); assert.strictEqual(r.qStability, 1);
  assert.strictEqual(r.qSignal, 0); assert.strictEqual(r.q, 0); assert.strictEqual(r.weakest, 'signal');
});
t('computeQuality: Produkt & weakest-Benennung bei Mischlage', () => {
  const r = P.computeQuality({ clipRatio: 0.03, uniformityCV: 0.25, yMeanLin: 0.2, temporalCV: 0.02 });
  approx(r.q, r.qClip * r.qUniformity * r.qSignal * r.qStability, 1e-12, 'Produkt');
  assert.strictEqual(r.weakest, 'uniformity');
  assert.ok(r.q > 0 && r.q < 1);
});
t('computeQuality: Zeitlicher CV oberhalb Zero-Schwelle -> Q=0 via stability', () => {
  const r = P.computeQuality({ clipRatio: 0, uniformityCV: 0.01, yMeanLin: 0.2, temporalCV: 0.3 });
  assert.strictEqual(r.qStability, 0); assert.strictEqual(r.q, 0); assert.strictEqual(r.weakest, 'stability');
});

console.log('== Unsicherheitsbudget (v3.3.3) ==');
t('u_noise: Shot-Noise-Form, Floor und Cap', () => {
  const at = y => P.computeUncertainty({ calibrated: true, profileU: 0.05, autoMode: false, temporalCV: 0, yMeanLin: y }).uNoise;
  approx(at(0.25), 0.01, 1e-9, 'Mitte ~1%');
  assert.strictEqual(at(1), P.U_NOISE_FLOOR); // Floor greift
  approx(at(P.SIGNAL_CRIT_LIN), 0.005 / Math.sqrt(P.SIGNAL_CRIT_LIN), 1e-9, 'dunkel ~9%');
  assert.strictEqual(at(1e-6), P.U_NOISE_MAX); // Cap
  assert.ok(at(0.01) > at(0.1), 'monoton steigend zur dunklen Seite');
});
t('u_cal: kalibriert 5%, unkalibriert 35%', () => {
  const base = { profileU: 0.05, autoMode: false, temporalCV: 0, yMeanLin: 0.2 };
  assert.strictEqual(P.computeUncertainty({ ...base, calibrated: true }).uCal, 0.05);
  assert.strictEqual(P.computeUncertainty({ ...base, calibrated: false }).uCal, 0.35);
});
t('u_profile: Auto-Modus hebt Klassifikationsrisiko auf >=10%', () => {
  const base = { calibrated: true, temporalCV: 0, yMeanLin: 0.2 };
  assert.strictEqual(P.computeUncertainty({ ...base, profileU: 0.05, autoMode: true }).uProfile, 0.10);
  assert.strictEqual(P.computeUncertainty({ ...base, profileU: 0.05, autoMode: false }).uProfile, 0.05);
  assert.strictEqual(P.computeUncertainty({ ...base, profileU: 0.12, autoMode: true }).uProfile, 0.12);
});
t('Kombination: Quadratur, sys/rand getrennt, uRel >= uSys,uRand', () => {
  const r = P.computeUncertainty({ calibrated: true, profileU: 0.05, autoMode: false, temporalCV: 0.01, yMeanLin: 0.25 });
  approx(r.uSys, Math.sqrt(0.05 ** 2 + 0.05 ** 2), 1e-12, 'uSys');
  approx(r.uRand, Math.sqrt(0.01 ** 2 + 0.01 ** 2), 1e-9, 'uRand');
  approx(r.uRel, Math.sqrt(r.uSys ** 2 + r.uRand ** 2), 1e-12, 'uRel');
  assert.ok(r.uRel >= r.uSys && r.uRel >= r.uRand);
});
t('null temporalCV -> 0-Beitrag (kein falscher Ausschlag)', () => {
  const r = P.computeUncertainty({ calibrated: true, profileU: 0.05, autoMode: false, temporalCV: null, yMeanLin: 0.2 });
  assert.strictEqual(r.uTemporal, 0);
});
t('Realistische Szenarien: kalibriert/manuell ~7%, unkalibriert/auto ~37%', () => {
  const cal = P.computeUncertainty({ calibrated: true, profileU: 0.05, autoMode: false, temporalCV: 0.01, yMeanLin: 0.3 });
  console.log(`        [info] kalibriert+manuell: ±${(cal.uRel * 100).toFixed(1)}%`);
  assert.ok(cal.uRel > 0.06 && cal.uRel < 0.09, 'kalibriert außerhalb 6-9%');
  const uncal = P.computeUncertainty({ calibrated: false, profileU: 0.05, autoMode: true, temporalCV: 0.01, yMeanLin: 0.3 });
  console.log(`        [info] unkalibriert+auto: ±${(uncal.uRel * 100).toFixed(1)}% (sys ${(uncal.uSys * 100).toFixed(1)} / rand ${(uncal.uRand * 100).toFixed(1)})`);
  assert.ok(uncal.uRel > 0.33 && uncal.uRel < 0.42, 'unkalibriert außerhalb 33-42%');
});

console.log('== Zwei-Punkt-Kalibrierung (v3.4.0) ==');
t('Ein Punkt: reine Steigung, offset 0 (Legacy-Verhalten)', () => {
  const c = P.computeCalib2({ raw: 400, ref: 500 }, null);
  approx(c.slope, 1.25, 1e-12, 'slope');
  assert.strictEqual(c.offset, 0);
  assert.strictEqual(c.points, 1);
});
t('Zwei Punkte: exakte Gerade durch beide Stützen', () => {
  const c = P.computeCalib2({ raw: 100, ref: 90 }, { raw: 900, ref: 1010 });
  approx(c.slope, 1.15, 1e-12, 'slope');
  approx(c.offset, 90 - 1.15 * 100, 1e-9, 'offset');
  assert.strictEqual(c.points, 2);
  approx(c.slope * 100 + c.offset, 90, 1e-9, 'Punkt 1 liegt auf der Geraden');
  approx(c.slope * 900 + c.offset, 1010, 1e-9, 'Punkt 2 liegt auf der Geraden');
});
t('Reihenfolge der Punkte ist irrelevant', () => {
  const a = P.computeCalib2({ raw: 100, ref: 90 }, { raw: 900, ref: 1010 });
  const b = P.computeCalib2({ raw: 900, ref: 1010 }, { raw: 100, ref: 90 });
  approx(a.slope, b.slope, 1e-12, 'slope');
  approx(a.offset, b.offset, 1e-9, 'offset');
});
t('Rohwerte zu nah beieinander -> null (Guard)', () => {
  assert.strictEqual(P.computeCalib2({ raw: 400, ref: 410 }, { raw: 402, ref: 412 }), null);
});
t('Negative Steigung -> null (Guard)', () => {
  assert.strictEqual(P.computeCalib2({ raw: 100, ref: 500 }, { raw: 900, ref: 100 }), null);
});
t('Leere Eingabe / ungültiger Punkt -> null', () => {
  assert.strictEqual(P.computeCalib2(null, null), null);
  assert.strictEqual(P.computeCalib2({ raw: 0, ref: 100 }, null), null);
});
t('Nur p2 gesetzt == Ein-Punkt-Fit von p2', () => {
  const c = P.computeCalib2(null, { raw: 200, ref: 100 });
  approx(c.slope, 0.5, 1e-12, 'slope');
  assert.strictEqual(c.points, 1);
});
t('v3.4.1: Ein-Punkt-Clamp (slope>10) mit Flag', () => {
  const c = P.computeCalib2({ raw: 10, ref: 200 }, null); // raw 20 -> 10
  approx(c.slope, P.CALIB2_MAX_SLOPE, 1e-12, 'slope geclamppt');
  assert.strictEqual(c.clamped, true);
  assert.strictEqual(c.offset, 0);
});
t('v3.4.12: Zwei-Punkt-Clamp - Offset am Schwerpunkt, Fehler gleich verteilt', () => {
  // Bis v3.4.11 haing der Offset an p1: die Gerade traf p1 exakt und verfehlte
  // p2 um den vollen Clamp-Fehler. Ein Property-Test hat gezeigt, dass das
  // ergebnisrelevant von der EINGABEREIHENFOLGE abhing - dieselben zwei
  // Messpunkte, andere Reihenfolge, andere Kalibrierung.
  // Jetzt verankert der Schwerpunkt: reihenfolgeunabhaengig, und die durch
  // den Clamp erzwungene Abweichung verteilt sich auf beide Stuetzstellen.
  const p1 = { raw: 100, ref: 100 }, p2 = { raw: 200, ref: 1500 }; // rawSlope 14 -> 10
  const c = P.computeCalib2(p1, p2);
  approx(c.slope, P.CALIB2_MAX_SLOPE, 1e-12, 'slope geclamppt');
  assert.strictEqual(c.clamped, true);
  const mRaw = (p1.raw + p2.raw) / 2, mRef = (p1.ref + p2.ref) / 2;
  approx(c.offset, mRef - P.CALIB2_MAX_SLOPE * mRaw, 1e-9, 'offset am Schwerpunkt');
  // Beide Punkte werden um denselben Betrag verfehlt, mit umgekehrtem Vorzeichen.
  const fehler = (p) => (c.slope * p.raw + c.offset) - p.ref;
  approx(fehler(p1), -fehler(p2), 1e-9, 'Fehler symmetrisch auf beide Punkte');
});
t('v3.4.12: Der geclampte Fit haengt nicht an der Eingabereihenfolge', () => {
  const p1 = { raw: 100, ref: 100 }, p2 = { raw: 200, ref: 1500 };
  const a = P.computeCalib2(p1, p2), b = P.computeCalib2(p2, p1);
  approx(a.slope, b.slope, 1e-12);
  approx(a.offset, b.offset, 1e-9, 'Offset haengt an der Reihenfolge');
});
t('v3.4.1: Ungeclamppte Fits tragen clamped=false', () => {
  assert.strictEqual(P.computeCalib2({ raw: 400, ref: 500 }, null).clamped, false);
  assert.strictEqual(P.computeCalib2({ raw: 100, ref: 90 }, { raw: 900, ref: 1010 }).clamped, false);
});

console.log('== Median-Vorfilter (v3.4.3) ==');
t('Median glaettet nicht, solange die Reihe monoton ist', () => {
  const rm = new P.RollingMedian(5);
  // Vor dem Volllaufen: Median der bisherigen Werte, nie null nach dem 1. push
  assert.strictEqual(rm.push(100), 100);
  assert.strictEqual(rm.push(110), 105);
  assert.strictEqual(rm.push(120), 110);
});
t('Einzelner Ausreisser wird vollstaendig verworfen', () => {
  const rm = new P.RollingMedian(5);
  [500, 505, 495, 500].forEach(v => rm.push(v));
  const withSpike = rm.push(50000); // Reflex / Blitz
  assert.strictEqual(withSpike, 500, 'Median bleibt beim Nutzsignal, Spike ohne Wirkung');
});
t('Auch ein Ausreisser nach unten (Wolkenschatten) greift nicht durch', () => {
  const rm = new P.RollingMedian(5);
  [800, 795, 805, 800].forEach(v => rm.push(v));
  assert.strictEqual(rm.push(0), 800);
});
t('Zwei von fuenf Ausreissern sind noch abgedeckt, drei nicht mehr', () => {
  const rm = new P.RollingMedian(5);
  [400, 400, 400].forEach(v => rm.push(v));
  rm.push(9999); rm.push(9999);
  assert.strictEqual(rm.value(), 400, '2/5 Ausreisser: Median haelt');
  rm.push(9999);
  assert.notStrictEqual(rm.value(), 400, '3/5 Ausreisser: Median kippt (erwartet)');
});
t('Echter Pegelwechsel setzt sich nach der halben Fensterlaenge durch', () => {
  const rm = new P.RollingMedian(5);
  [100, 100, 100, 100, 100].forEach(v => rm.push(v));
  rm.push(900); rm.push(900);
  assert.strictEqual(rm.value(), 100, 'nach 2 neuen Werten noch alter Pegel');
  assert.strictEqual(rm.push(900), 900, 'nach 3 von 5 kippt der Median auf den neuen Pegel');
});
t('Fenster laeuft nicht ueber und reset() leert es', () => {
  const rm = new P.RollingMedian(5);
  for (let i = 0; i < 50; i++) rm.push(i);
  assert.strictEqual(rm.buf.length, 5);
  assert.strictEqual(rm.value(), 47);
  rm.reset();
  assert.strictEqual(rm.value(), null, 'leeres Fenster -> null');
});
t('Nicht-endliche Werte werden ignoriert, nicht eingekippt', () => {
  const rm = new P.RollingMedian(5);
  [10, 20, 30].forEach(v => rm.push(v));
  assert.strictEqual(rm.push(NaN), 20, 'NaN veraendert den Median nicht');
  assert.strictEqual(rm.push(Infinity), 20);
  assert.strictEqual(rm.buf.length, 3, 'Fenster bleibt unveraendert');
});
t('Gerades Fenster mittelt die beiden mittleren Werte', () => {
  const rm = new P.RollingMedian(4);
  [10, 20, 30, 40].forEach(v => rm.push(v));
  assert.strictEqual(rm.value(), 25);
});
t('MEDIAN_WINDOW ist ungerade (Median ist ein echter Messwert)', () => {
  assert.strictEqual(P.MEDIAN_WINDOW % 2, 1);
});

console.log('== Q-Gate (v3.4.3) ==');
t('Q_GATE_HOLD liegt zwischen 0 und 1 und unter der 0.85-Anzeigeschwelle', () => {
  assert.ok(P.Q_GATE_HOLD > 0 && P.Q_GATE_HOLD < 0.85, 'sonst friert die Live-Anzeige ein');
});
t('Sauberer Frame passiert das Gate, kollabierter nicht', () => {
  const gut = P.computeQuality({ clipRatio: 0, uniformityCV: 0.02, yMeanLin: 0.2, temporalCV: 0.005 });
  assert.ok(gut.q >= P.Q_GATE_HOLD, 'guter Frame darf nicht gehalten werden, q=' + gut.q.toFixed(3));
  const schlecht = P.computeQuality({ clipRatio: 0.12, uniformityCV: 0.35, yMeanLin: 0.005, temporalCV: 0.22 });
  assert.ok(schlecht.q < P.Q_GATE_HOLD, 'Schrottframe muss gehalten werden, q=' + schlecht.q.toFixed(3));
});
t('Brauchbare Freihand-Lage bliebe bei Gate=0.85 haengen, bei 0.35 nicht', () => {
  // Das ist der Grund fuer 0.35 statt der 0.85 aus der Referenzarchitektur:
  // leicht schraeg gehalten ist eine benutzbare Messlage, keine Schrottmessung.
  const q = P.computeQuality({ clipRatio: 0.01, uniformityCV: 0.16, yMeanLin: 0.2, temporalCV: 0.06 });
  assert.ok(q.q < 0.85, 'wuerde ein 0.85-Gate schliessen, q=' + q.q.toFixed(3));
  assert.ok(q.q >= P.Q_GATE_HOLD, 'darf das 0.35-Gate nicht schliessen, q=' + q.q.toFixed(3));
});
t('Dokumentierte Einzelschwellen des Gates stimmen mit den Rampen ueberein', () => {
  const nur = (o) => P.computeQuality(Object.assign(
    { clipRatio: 0, uniformityCV: 0.02, yMeanLin: 0.2, temporalCV: 0.005 }, o)).q;
  // Werte aus dem Kommentar an Q_GATE_HOLD - schlagen an, wenn jemand die
  // Rampenkonstanten aendert, ohne die Begruendung nachzuziehen.
  assert.ok(Math.abs(nur({ uniformityCV: 0.26 }) - P.Q_GATE_HOLD) < 0.02, 'CV 26% ~ Gate');
  assert.ok(Math.abs(nur({ temporalCV: 0.158 }) - P.Q_GATE_HOLD) < 0.02, 'tCV 15.8% ~ Gate');
  assert.ok(Math.abs(nur({ uniformityCV: 0.136 }) - 0.85) < 0.02, 'CV 13.6% ~ 0.85');
  assert.ok(Math.abs(nur({ temporalCV: 0.076 }) - 0.85) < 0.02, 'tCV 7.6% ~ 0.85');
});

console.log('== v3.4.22: kanalweiser Schwarzwert, stetiger ISO-Faktor, affine Unsicherheit ==');
t('Kanalweiser Schwarzwert: Dunkelframe RGB 10/20/30 ergibt nach eigener Korrektur exakt 0', () => {
  const d = makeFrame(() => [10, 20, 30]);
  const bl = { r: LUT[10], g: LUT[20], b: LUT[30] };
  const f = P.analyzeFrame(d, W, H, 4, LUT, bl);
  assert.strictEqual(f.avgR_lin, 0); assert.strictEqual(f.avgG_lin, 0); assert.strictEqual(f.avgB_lin, 0);
  assert.strictEqual(f.yMean_lin, 0);
});
t('Skalarer Schwarzwert verhaelt sich wie {r,g,b} gleich (Rueckwaertskompatibilitaet)', () => {
  const a = P.analyzeFrame(uniform(128), W, H, 4, LUT, 0.03);
  const b = P.analyzeFrame(uniform(128), W, H, 4, LUT, { r: 0.03, g: 0.03, b: 0.03 });
  approx(a.yMean_lin, b.yMean_lin, 1e-12); approx(a.avgB_lin, b.avgB_lin, 1e-12);
});
t('normalizeBlackLevel: ungueltige/negative Werte -> 0', () => {
  assert.deepStrictEqual(P.normalizeBlackLevel(NaN), { r: 0, g: 0, b: 0 });
  assert.deepStrictEqual(P.normalizeBlackLevel({ r: -1, g: 0.1, b: undefined }), { r: 0, g: 0.1, b: 0 });
  assert.deepStrictEqual(P.normalizeBlackLevel(null), { r: 0, g: 0, b: 0 });
});
t('ISO-Faktor: Stuetzwerte 1.00/0.95/0.88 und stetig (kein Sprung bei 400->401, 800->801)', () => {
  approx(P.isoCalibFactor(100), 1, 1e-12); approx(P.isoCalibFactor(400), 1, 1e-12);
  approx(P.isoCalibFactor(800), 0.95, 1e-12); approx(P.isoCalibFactor(1600), 0.88, 1e-12);
  approx(P.isoCalibFactor(6400), 0.88, 1e-12);
  assert.ok(Math.abs(P.isoCalibFactor(401) - P.isoCalibFactor(400)) < 1e-3, 'Sprung bei 400');
  assert.ok(Math.abs(P.isoCalibFactor(801) - P.isoCalibFactor(800)) < 1e-3, 'Sprung bei 800');
  assert.strictEqual(P.isoCalibFactor(0), 1); assert.strictEqual(P.isoCalibFactor(NaN), 1);
});
t('ISO-Faktor monoton fallend ueber den gesamten Bereich', () => {
  let prev = P.isoCalibFactor(50);
  for (let iso = 51; iso <= 3200; iso++) { const v = P.isoCalibFactor(iso); assert.ok(v <= prev + 1e-12, 'ISO ' + iso); prev = v; }
});
t('Affiner Unsicherheits-Faktor: ohne Offset 1, negativer Offset >1, ungekappt', () => {
  assert.strictEqual(P.affineUncertaintyGain(100, 1, 0), 1);
  assert.strictEqual(P.affineUncertaintyGain(100, 1, 5), 1, 'positiver Offset darf nicht entlasten');
  approx(P.affineUncertaintyGain(100, 1, -50), 2, 1e-12);
  approx(P.affineUncertaintyGain(100.01, 1, -100), 10001, 1e-6, 'rechnerischer Faktor wird nicht gekappt');
  assert.strictEqual(P.affineUncertaintyGain(40, 1, -50), Infinity, 'Null-Zone');
});
t('Nahe der Nullstelle: nicht quantifizierbar statt zu kleiner Zahl', () => {
  const u = P.computeUncertainty({ calibrated: true, profileU: 0.05, autoMode: false, temporalCV: 0.01, yMeanLin: 0.2 });
  const near = P.propagateAffineUncertainty(u, 100.01, 1, -100);
  assert.strictEqual(near.unquantifiable, true);
  assert.strictEqual(near.uRel, null);
  const zero = P.propagateAffineUncertainty(u, 40, 1, -50);
  assert.strictEqual(zero.unquantifiable, true);
  const ok = P.propagateAffineUncertainty(u, 100, 1, -50); // Faktor 2 <= Limit
  assert.strictEqual(ok.unquantifiable, false);
  approx(ok.uRel, u.uRel * 2, 1e-12);
  // Grenze: Faktor genau Limit ist noch quantifizierbar, knapp darueber nicht
  const lim = P.AFFINE_GAIN_LIMIT; // lin/res = lim  =>  offset = -lin*(1-1/lim)
  assert.strictEqual(P.propagateAffineUncertainty(u, 100, 1, -100 * (1 - 1 / lim)).unquantifiable, false);
  assert.strictEqual(P.propagateAffineUncertainty(u, 100, 1, -100 * (1 - 1 / (lim * 1.01))).unquantifiable, true);
});
t('propagateAffineUncertainty skaliert uRel/uSys/uRand, Eingabe bleibt unveraendert', () => {
  const u = P.computeUncertainty({ calibrated: true, profileU: 0.05, autoMode: false, temporalCV: 0.01, yMeanLin: 0.2 });
  const before = JSON.stringify(u);
  const p = P.propagateAffineUncertainty(u, 100, 1, -50);
  approx(p.uRel, u.uRel * 2, 1e-12); approx(p.uSys, u.uSys * 2, 1e-12); approx(p.uRand, u.uRand * 2, 1e-12);
  assert.strictEqual(JSON.stringify(u), before, 'Eingabeobjekt mutiert');
  assert.strictEqual(P.propagateAffineUncertainty(u, 100, 1, 0).uRel, u.uRel);
});
t('Integration: Anzeige-Pipeline nutzt kanalweisen Schwarzwert und Fortpflanzung', () => {
  assert.ok(/gammaLUT,blackLevelRGB\)/.test(html), 'analyzeFrame bekommt nicht den kanalweisen Schwarzwert');
  assert.ok(/propagateAffineUncertainty\(lastUncertainty,currentRawPPFDUncalibrated,customCalibFactor,calibOffset\)/.test(html), 'Fortpflanzung nicht verdrahtet');
  assert.ok(/1284\*isoCalibFactor\(iso\)/.test(html), 'stetiger ISO-Faktor nicht verdrahtet');
  assert.ok(/const expStat=exposureStatus\(hardwareSettings\);/.test(html), 'isoReported wird nicht ausgewertet (exposureStatus nicht verdrahtet)');
  assert.deepStrictEqual(P.exposureStatus({ constraintsApplied: true, exposureReported: true, isoReported: false }).missing, ['ISO']);
});

console.log('== v3.4.22: Nachweis manuelle Belichtung, Initialisierungsreihenfolge, Kalibrier-Gates ==');
t('rampReactionObserved: Kamera ignoriert alles -> kein Nachweis', () => {
  assert.strictEqual(P.rampReactionObserved({ dir: 1, liveBefore: 100 }, 100), false);
  assert.strictEqual(P.rampReactionObserved({ dir: -1, liveBefore: 100 }, 100), false);
});
t('rampReactionObserved: Helligkeit allein belegt nichts (Szene wird heller, Zeit bleibt)', () => {
  // zweites Argument ist die gemeldete Belichtungszeit; Y wird nicht mehr uebergeben
  assert.strictEqual(P.rampReactionObserved({ dir: 1, liveBefore: 100, yBefore: 20 }, 100, 60), false);
  assert.strictEqual(P.rampReactionObserved({ dir: -1, liveBefore: 100, yBefore: 240 }, 100, 180), false);
});
t('rampReactionObserved: richtungskonsistente gemeldete Belichtungszeit zaehlt', () => {
  assert.strictEqual(P.rampReactionObserved({ dir: 1, liveBefore: 100 }, 400), true);
  assert.strictEqual(P.rampReactionObserved({ dir: -1, liveBefore: 400 }, 100), true);
});
t('rampReactionObserved: gegenlaeufig / fehlende Daten / ungueltig -> kein Nachweis', () => {
  assert.strictEqual(P.rampReactionObserved({ dir: 1, liveBefore: 400 }, 100), false);
  assert.strictEqual(P.rampReactionObserved({ dir: 1, liveBefore: undefined }, undefined), false);
  assert.strictEqual(P.rampReactionObserved(null, 100), false);
  assert.strictEqual(P.rampReactionObserved({ dir: 0, liveBefore: 1 }, 5), false);
});
t('Verdrahtung: Rampennachweis statt trail.length>1', () => {
  assert.ok(!/exposureTuneRampVerified=tuned\.trail\.length>1/.test(html), 'alte Zaehl-Logik noch da');
  assert.ok(/exposureTuneRampVerified=!!\(tuned\.rampEvidence\|\|tuned\.hasVerify\)/.test(html));
  assert.ok(/rampReactionObserved\(pendingStep,/.test(html), 'tuneExposure wertet die Reaktion nicht aus');
});
t('Schwarzwert-Schluessel stehen VOR dem ersten loadBlackLevel()-Aufruf (TDZ)', () => {
  const first = html.search(/^blackLevelRGB=loadBlackLevel\(\)|^let blackLevelLin=/m);
  assert.ok(first > 0, 'Startaufruf nicht gefunden');
  const k1 = html.indexOf("const BLACKLEVEL_KEY="), k2 = html.indexOf("const BLACKLEVEL_RGB_KEY=");
  assert.ok(k1 > 0 && k1 < first, 'BLACKLEVEL_KEY nach dem ersten Aufruf');
  assert.ok(k2 > 0 && k2 < first, 'BLACKLEVEL_RGB_KEY nach dem ersten Aufruf');
  assert.strictEqual(html.split("const BLACKLEVEL_KEY=").length, 2, 'doppelt deklariert');
});
t('Schwarzwert: gespeicherter Wert wird beim Seitenstart wirklich gelesen (Laufzeit-Test)', () => {
  // Skript-Ausschnitt von den Schluesseln bis einschliesslich Startaufruf ausfuehren,
  // mit echter Reihenfolge aus index.html - ein ReferenceError wuerde still auf 0 fallen.
  const a = html.indexOf("const BLACKLEVEL_KEY=");
  const b = html.indexOf("function blackLevelY");
  const c = html.indexOf("function loadBlackLevel");
  const d = html.indexOf("async function measureBlackLevel");
  const e = html.indexOf("let blackLevelLin=0,blackLevelRGB");
  const f = html.indexOf("\n", html.indexOf("blackLevelRGB=loadBlackLevel();blackLevelLin=blackLevelY(blackLevelRGB);"));
  assert.ok([a, b, c, d, e, f].every(x => x > 0));
  const store = { 'ppfd_blackLevelRGB_v1_user': JSON.stringify({ r: 0.01, g: 0.02, b: 0.03 }) };
  const run = new Function('Y_R', 'Y_G', 'Y_B', 'localStorage', `"use strict";
    let cameraFacing='user';
    ${html.slice(a, html.indexOf("\n", html.indexOf("const BLACKLEVEL_RGB_KEY=")))}
    ${html.slice(b, d)}
    ${html.slice(e, f)}
    return {blackLevelRGB,blackLevelLin};`);
  const r = run(P.Y_R, P.Y_G, P.Y_B, { getItem: k => store[k] ?? null });
  assert.deepStrictEqual(r.blackLevelRGB, { r: 0.01, g: 0.02, b: 0.03 });
  assert.ok(r.blackLevelLin > 0);
});
t('Kalibrieren: Q-Gate und Profilwechsel-Sperre vor dem Speichern', () => {
  const i = html.indexOf('function applyCalibration()');
  const j = html.indexOf('localStorage.setItem(calibStorageKey()', i);
  const body = html.slice(i, j);
  assert.ok(/profileSwitchPending\)\{showError/.test(body), 'Profilwechsel-Sperre fehlt');
  assert.ok(/lastQuality&&lastQuality\.qGate<Q_GATE_HOLD\)\{showError/.test(body), 'Q-Gate fehlt');
});
t('Profilwechsel: Faktor sofort uebernommen, Sperre bis zum Frame mit neuem Profil', () => {
  const i = html.indexOf("getElementById('lightSourceSelect').addEventListener('change'");
  const h = html.slice(i, i + 1800);
  assert.ok(/profileSwitchPending=true/.test(h) && /lastAiUpdate=0/.test(h));
  assert.ok(/currentFactor=LIGHT_PROFILES\[manualLightKey\]\.factor/.test(h), 'Faktor nicht sofort gesetzt');
  assert.ok(/lastAiUpdate=timestamp;\s*if\(!clipStepInProgress\) profileSwitchPending=false/.test(html), 'Sperre wird nicht im Profil-Block geloest');
});

console.log('== v3.4.24: ISO-Modell der Kalibrierung ==');
t('Neue Kalibrierung traegt isoModel, alte wird erkannt und nicht mit neuer gemischt', () => {
  assert.ok(/const ISO_MODEL=3;/.test(html));
  const i = html.indexOf('function applyCalibration()'), j = html.indexOf('localStorage.setItem(calibStorageKey()', i);
  const body = html.slice(i, j);
  assert.ok(/!\(d\.isoModel>=ISO_MODEL\)\)\{d=null;isoReset=true;\}/.test(body), 'alte Punkte werden nicht verworfen');
  assert.ok(/d\.isoModel=ISO_MODEL/.test(body), 'isoModel wird nicht gespeichert');
});

console.log('== v3.4.25: Verify-Nachweis, Rohwert 0 in der Null-Zone ==');
t('Regression: Verify - Kamera ignoriert alles, nur das Licht wechselt (150 -> 100) -> kein Nachweis', () => {
  // base=100, Test x2; gemeldete Zeit bleibt 100 bei Test und Rueckstellung
  assert.strictEqual(P.verifyReactionObserved(100, 200, 100, 100), false);
  assert.strictEqual(P.verifyReactionObserved(100, 50, 100, 100), false);
});
t('Verify: richtungskonsistente gemeldete Belichtungszeit zaehlt (auch A17-Quantisierung 99.98 -> ~200)', () => {
  assert.strictEqual(P.verifyReactionObserved(99.98, 199.96, 200, 100), true);
  assert.strictEqual(P.verifyReactionObserved(400, 200, 200, 400), true);
});
t('Verify: gegenlaeufig / zu klein / fehlende Daten -> kein Nachweis', () => {
  assert.strictEqual(P.verifyReactionObserved(100, 200, 100, 200), false, 'gegenlaeufig');
  assert.strictEqual(P.verifyReactionObserved(100, 200, 110, 100), false, 'unter 20 %');
  assert.strictEqual(P.verifyReactionObserved(100, 200, undefined, 100), false);
  assert.strictEqual(P.verifyReactionObserved(0, 200, 200, 100), false);
  assert.strictEqual(P.verifyReactionObserved(100, 100, 200, 100), false, 'keine Stoerung');
});
t('Verdrahtung: Verify-Trail nur bei Settings-Beleg, Helligkeit allein nie', () => {
  assert.ok(!/if\(yMoved\|\|settingsMoved\)/.test(html), 'alte Oder-Bedingung noch da');
  assert.ok(/const settingsMoved=verifyReactionObserved\(base,testReq,liveTest,liveBack\);\s*if\(settingsMoved\)\{/.test(html));
});
t('Regression: Rohwert exakt 0, Steigung 1, Offset -100 -> nicht quantifizierbar', () => {
  assert.strictEqual(P.affineUncertaintyGain(0, 1, -100), Infinity);
  const u = P.computeUncertainty({ calibrated: true, profileU: 0.05, autoMode: false, temporalCV: 0, yMeanLin: 0 });
  const r = P.propagateAffineUncertainty(u, 0, 1, -100);
  assert.strictEqual(r.unquantifiable, true);
  assert.strictEqual(r.uRel, null);
});
t('Rohwert 0: positiver/kein Offset bleibt neutral, ungueltige Eingaben ebenso', () => {
  assert.strictEqual(P.affineUncertaintyGain(0, 1, 50), 1);
  assert.strictEqual(P.affineUncertaintyGain(0, 1, 0), 1);
  assert.strictEqual(P.affineUncertaintyGain(NaN, 1, -100), 1);
  assert.strictEqual(P.affineUncertaintyGain(-5, 1, -100), Infinity, 'negativer Rohwert wie 0');
  assert.strictEqual(P.affineUncertaintyGain(0, 0, -100), 1, 'ungueltige Steigung');
});

console.log('== v3.4.26: Manuell-Beleg und Hinweis "Belichtung/ISO nicht gemeldet" ==');
t('Regression: Geraet meldet weder Modus noch Belichtungszeit -> KEIN Manuell-Beleg', () => {
  assert.strictEqual(P.confirmManualExposure({ attempted: true, reportedMode: undefined, liveExp: undefined, requestedExp: 40, rampVerified: false }), false);
});
t('confirmManualExposure: gemeldeter Modus, Treffer der Zeit oder beobachtete Reaktion belegen', () => {
  assert.strictEqual(P.confirmManualExposure({ attempted: true, reportedMode: 'manual' }), true);
  assert.strictEqual(P.confirmManualExposure({ attempted: true, reportedMode: undefined, liveExp: 41, requestedExp: 40 }), true);
  assert.strictEqual(P.confirmManualExposure({ attempted: true, reportedMode: 'continuous', liveExp: 100, requestedExp: 40, rampVerified: true }), true);
  assert.strictEqual(P.confirmManualExposure({ attempted: false }), true, 'nichts angefordert -> nichts zu belegen');
});
t('confirmManualExposure: continuous + abweichende Zeit + keine Reaktion -> kein Beleg', () => {
  assert.strictEqual(P.confirmManualExposure({ attempted: true, reportedMode: 'continuous', liveExp: 100, requestedExp: 40, rampVerified: false }), false);
});
t('Hinweis gilt auch im Manuell-Modus (kein pauschaler Ausschluss ueber constraintsApplied)', () => {
  // v3.4.27: als Verhalten statt am Quelltext geprueft (exposureStatus).
  const s = P.exposureStatus({ constraintsApplied: true, exposureReported: false, isoReported: false });
  assert.deepStrictEqual(s.missing, ['Belichtung', 'ISO'], 'Manuell-Modus weiterhin ausgenommen');
  assert.strictEqual(s.placeholder, false, 'Manuell-Modus mit festem Lock ist kein Platzhalter');
});
t('Manuell-Pfad setzt die Meldungs-Flags und schaetzt mit dem ANGEFORDERTEN Wert', () => {
  const i = html.indexOf('async function applyHardwareConstraints'), j = html.indexOf('function loadCalibFactor', i);
  const f = html.slice(i, j);
  assert.ok(/Object\.assign\(result,readReportedExposure\(ns,reqEstimate,EXP_UNIT\)\)/.test(f), 'Flags im Manuell-Pfad nicht gesetzt');
  assert.ok(/exposureTime:Number\.isFinite\(constraints\.exposureTime\)\?constraints\.exposureTime\*EXP_UNIT/.test(f), 'Schaetzung nicht aus dem angeforderten Wert');
  assert.ok(!/!ns\.exposureMode\s*\|\|/.test(f), 'trivialer Beleg "!ns.exposureMode" noch da');
  assert.ok(/confirmManualExposure\(\{/.test(f));
});
t('readReportedExposure mit Anforderungs-Schaetzung: keine Meldung -> angeforderter Wert, Flags false', () => {
  const r = P.readReportedExposure({}, { exposureTime: 40e-4, iso: 100 }, 1e-4);
  approx(r.exposureTime, 40e-4, 1e-12); assert.strictEqual(r.iso, 100);
  assert.strictEqual(r.exposureReported, false); assert.strictEqual(r.isoReported, false);
});

console.log('== v3.5.0: Kennlinie und Helligkeitsbereich ==');
t('Umrechnung ist unabhaengig von der Kennlinie: gleiches Licht -> gleicher Rohwert, egal bei welcher Zeit', () => {
  // Kamera: lin = c*(E*t)^n. Rohwert der App ~ lin/t*kurvenFaktor.
  for (const n of [0.7, 1, 1.5, 2.4]) for (const E of [0.01, 1, 30]) {
    const kam = t => 0.02 * Math.pow(E * t, n), tZiel = Math.pow(P.REG_ZIEL_LIN / 0.02, 1 / n) / E;
    const k = P.kennlinie([0.4, 0.8, 1.3].map(f => ({ t: f * tZiel, lin: kam(f * tZiel) })));
    for (const f of [0.1, 0.5, 1, 1.6]) {
      const raw = kam(f * tZiel) / (f * tZiel) * P.kurvenFaktor(kam(f * tZiel), k);
      approx(raw * tZiel / P.REG_ZIEL_LIN, 1, 1e-6, 'n=' + n + ' f=' + f);
    }
    approx(P.naechsteBelichtung(0.5 * tZiel, kam(0.5 * tZiel), k, 0, 1e9) / tZiel, 1, 1e-6, 'trifft das Ziel in einem Schritt');
  }
});
t('Kennlinie: unbrauchbare Messpunkte ergeben keine Korrektur', () => {
  const lin = 0.1;
  for (const p of [[], [{ t: 10, lin }], [{ t: 10, lin }, { t: 11, lin: 0.12 }], [{ t: 10, lin }, { t: 40, lin }], [{ t: 10, lin }, { t: 40, lin: 0.05 }], [{ t: 10, lin: 1e-4 }, { t: 20, lin: 0.5 }]]) {
    assert.strictEqual(P.kennlinie(p), null, JSON.stringify(p));
  }
  assert.strictEqual(P.kurvenFaktor(0.05, null), 1);
  assert.strictEqual(P.kurvenFaktor(0, P.kennlinie([{ t: 10, lin: 0.1 }, { t: 40, lin: 0.4 }])), 1, 'schwarzes Bild');
  approx(P.kurvenFaktor(0.05, P.kennlinie([{ t: 10, lin: 0.1 }, { t: 40, lin: 0.4 }])), 1, 1e-9, 'lineare Kamera');
});
t('Naechste Belichtung: hoechstens Faktor 8, innerhalb der Grenzen, auch bei schwarzem Bild', () => {
  assert.strictEqual(P.naechsteBelichtung(10, 0, null, 0.1, 1000), 80);
  assert.strictEqual(P.naechsteBelichtung(500, 0.0001, null, 0.1, 1000), 1000);
  assert.ok(P.naechsteBelichtung(10, 1, null, 0.1, 1000) < 10);
  assert.strictEqual(P.naechsteBelichtung(0.12, 1, null, 0.1, 1000), 0.1);
});
t('Unsicherheit der Kennlinie: 0 am Ziel und im gemessenen Bereich, waechst mit dem Abstand', () => {
  const k = P.kennlinie([{ t: 10, lin: 0.1 }, { t: 40, lin: 0.4 }]);
  assert.strictEqual(P.kennlinieUnsicherheit(P.REG_ZIEL_LIN, null), 0);
  approx(P.kennlinieUnsicherheit(0.1, k), 0, 1e-12);
  approx(P.kennlinieUnsicherheit(0.05, k), 0.375 * Math.log(2), 1e-9);
  assert.ok(P.kennlinieUnsicherheit(0.05, null) > P.kennlinieUnsicherheit(0.05, k));
  assert.strictEqual(P.kennlinieUnsicherheit(1e-6, null), 1);
});
t('Helligkeitsbereich: Rueckrechnung hebt die Streckung des Browsers auf', () => {
  const lut = P.buildLinearLUT(true), normal = P.buildLinearLUT();
  for (let v = 17; v <= 234; v++) {                                 // v = was die Kamera lieferte
    const gezeichnet = Math.round((v - 16) * 255 / 219);
    approx(lut[gezeichnet], normal[v], 0.02, 'Tonwert ' + v);
  }
  assert.strictEqual(lut[0], 0);
  for (let i = 1; i < 256; i++) assert.ok(lut[i] > lut[i - 1], 'nicht steigend bei ' + i);
});
t('Helligkeitsbereich: Urteil nur mit Beleg', () => {
  const u = (o, d) => P.bereichUrteil(Object.assign({ vollbereich: false, y1: 40, y50: 90 }, o), d);
  assert.strictEqual(u({}, false), 'unbekannt');
  assert.strictEqual(u({ vollbereich: true }, false), 'richtig');
  assert.strictEqual(u({ vollbereich: null, y50: 2 }, true), 'unbekannt');
  assert.strictEqual(u({ y1: 3 }, false), 'voll', 'Werte unter 16 kann es im begrenzten Bereich nicht geben');
  assert.strictEqual(u({ y1: 1, y50: 2 }, true), 'voll');
  assert.strictEqual(u({ y1: 16, y50: 16 }, true), 'begrenzt');
  assert.strictEqual(u({ y1: 16, y50: 16 }, false), 'unbekannt', 'dunkles Bild ohne Dunkeltest');
  assert.strictEqual(u({ y1: 60, y50: 90 }, true), 'unbekannt', 'Kamera hat den Befehl nicht befolgt');
  assert.strictEqual(P.bereichUrteil({ fehler: 'x' }, true), 'unbekannt'); assert.strictEqual(P.bereichUrteil(null), 'unbekannt');
});

console.log('== v3.4.27: Herkunft von Kalibrier- und Datenpunkten ==');
t('Kalibrierpunkt speichert ISO und Belichtungszeit; Datenpunkt die Rohwert-Basis', () => {
  assert.ok(/const pt=\{raw:rawCal,ref:refPPFD,iso:hardwareSettings\?\.iso\?\?null,exp:hardwareSettings\?\.exposureTime\?\?null,bl:blackLevelLin,bereich:regelung\.bereich\}/.test(html));
  assert.ok(/isoModell:ISO_MODEL,/.test(html) && /'calibIsoModell','calibSchwarzwertFaktor','isoModell'/.test(html), 'isoModell fehlt in Snapshot oder CSV');
});

console.log('== v3.4.27/31: Platzhalter-Wert (Auto-Belichtung) ==');
t('exposureStatus: Manuell-Modus, alles gemeldet -> kein Hinweis, kein Platzhalter', () => {
  const s = P.exposureStatus({ constraintsApplied: true, exposureReported: true, isoReported: true });
  assert.deepStrictEqual(s.missing, []); assert.strictEqual(s.placeholder, false);
  assert.deepStrictEqual(P.exposureStatus(null), { missing: [], placeholder: false }, 'ohne Kamera nichts behaupten');
});
t('REGRESSION v3.4.31: Auto-Belichtung ist IMMER ein Platzhalter - auch wenn Belichtung und ISO "gemeldet" sind', () => {
  for (const exposureReported of [true, false]) for (const isoReported of [true, false]) {
    assert.strictEqual(P.exposureStatus({ constraintsApplied: false, exposureReported, isoReported }).placeholder, true,
      'gemeldet: Belichtung=' + exposureReported + ', ISO=' + isoReported);
  }
});
t('placeholderReason: nennt den Grund und was hilft', () => {
  const ohne = P.placeholderReason({ manualAvailable: false, fallbackMode: 'no-manual-control' }, 0);
  assert.ok(/keine feste Belichtung/.test(ohne) && !/Versuch|neu starten/.test(ohne), 'Neustart hilft hier nicht: ' + ohne);
  const dunkel = { manualAvailable: true, fallbackMode: 'exposure-out-of-range', exposureTuneY: P.TUNE_Y_MIN - 1 };
  assert.ok(/zu dunkel.*neuer Versuch/.test(P.placeholderReason(dunkel, 1)), P.placeholderReason(dunkel, 1));
  assert.ok(/zu dunkel.*im Licht neu starten/.test(P.placeholderReason(dunkel, 0)), P.placeholderReason(dunkel, 0));
  assert.ok(/zu hell/.test(P.placeholderReason({ ...dunkel, exposureTuneY: P.TUNE_Y_MAX + 1 }, 1)));
  for (const hs of [{ manualAvailable: true, fallbackMode: 'exposure-mode-unconfirmed', exposureTuneY: 3 }, { manualAvailable: true, fallbackMode: 'software-lock' }]) {
    assert.ok(!/dunkel|hell/.test(P.placeholderReason(hs, 1)), 'behauptet einen Grund, der nicht vorliegt: ' + P.placeholderReason(hs, 1));
  }
  assert.ok(P.placeholderReason(null, 0).length > 0, 'ohne Kamera kein Absturz');
});
t('exposureStatus: Hinweis nennt, WAS fehlt', () => {
  assert.deepStrictEqual(P.exposureStatus({ constraintsApplied: true, exposureReported: true, isoReported: false }).missing, ['ISO']);
  assert.deepStrictEqual(P.exposureStatus({ constraintsApplied: true, exposureReported: false, isoReported: true }).missing, ['Belichtung']);
});
t('markUnquantifiable: keine Prozentzahl, Einzelbeitraege bleiben, Eingabe unveraendert', () => {
  const u = P.computeUncertainty({ calibrated: false, profileU: 0.05, autoMode: true, temporalCV: 0.01, yMeanLin: 0.2 });
  const vorher = JSON.stringify(u);
  const m = P.markUnquantifiable(u, 'exposure');
  assert.strictEqual(m.uRel, null); assert.strictEqual(m.uSys, null); assert.strictEqual(m.uRand, null);
  assert.strictEqual(m.unquantifiable, true); assert.strictEqual(m.unquantifiableReason, 'exposure');
  assert.strictEqual(m.uCal, u.uCal, 'Teilbeitraege bleiben nachvollziehbar');
  assert.strictEqual(JSON.stringify(u), vorher);
});
t('REGRESSION: Fortpflanzung macht aus "nicht quantifizierbar" keine 0 %', () => {
  const u = P.computeUncertainty({ calibrated: true, profileU: 0.05, autoMode: false, temporalCV: 0.01, yMeanLin: 0.2 });
  const m = P.markUnquantifiable(u, 'exposure');
  const p = P.propagateAffineUncertainty(m, 100, 1, -50);   // Faktor 2: null*2 waere 0
  assert.strictEqual(p.uRel, null, 'uRel wurde zu ' + p.uRel);
  assert.strictEqual(p.unquantifiableReason, 'exposure', 'Grund darf nicht ueberschrieben werden');
  assert.strictEqual(P.propagateAffineUncertainty(u, 40, 1, -50).unquantifiableReason, 'zero-zone');
});
t('Verdrahtung: Sperre in Kalibrierung UND Trainingspunkt, Vermerk im Datenpunkt und im Export', () => {
  for (const fn of ['applyCalibration', 'saveTrainPoint']) {
    const i = html.indexOf('function ' + fn + '(');
    assert.ok(/exposureStatus\(hardwareSettings\)\.placeholder\)\{showError\(EXPOSURE_PLACEHOLDER_MSG\);return;\}/.test(html.slice(i, i + 1200)), fn + '() sperrt den Platzhalter-Zustand nicht');
  }
  assert.ok(/belichtungGemeldet:hardwareSettings\?\(hardwareSettings\.exposureReported\?1:0\):null/.test(html));
  assert.ok(/'belichtungGemeldet','isoGemeldet'/.test(html), 'Spalten fehlen im Export');
  assert.ok(/if\(expStat\.placeholder\) lastUncertainty=markUnquantifiable\(lastUncertainty,'exposure'\);/.test(html));
});

console.log('== v3.4.27: Software-Gain und Profilwechsel bei Kalibrierung/Trainingspunkt ==');
t('Verdrahtung: Software-Gain ungleich 1,00x sperrt Kalibrierung und Trainingspunkt', () => {
  assert.ok(/function softwareGainActive\(\)\{return useSoftwareGain&&Math\.abs\(gainController\.gain-1\)>1e-9;\}/.test(html));
  for (const fn of ['applyCalibration', 'saveTrainPoint']) {
    const i = html.indexOf('function ' + fn + '(');
    assert.ok(/if\(softwareGainActive\(\)\)\{showError\(gainNeutralMsg\(\)\);return;\}/.test(html.slice(i, i + 1500)), fn + '() prueft den Regler nicht');
  }
});
t('Verdrahtung: Trainingspunkt ist nach einem Profilwechsel gesperrt wie die Kalibrierung', () => {
  const i = html.indexOf('function saveTrainPoint(');
  const kopf = html.slice(i, html.indexOf('const device=', i));
  assert.ok(/if\(profileSwitchPending\)\{showError\(PROFILE_SWITCH_WAIT_MSG\);return;\}/.test(kopf));
});

console.log('== v3.4.27: Kalman startet beim ersten Messwert, nicht bei 0 ==');
t('REGRESSION: erster Wert nach Konstruktion ist der Messwert selbst', () => {
  for (const r of [2.5, 8.0]) {
    const k = new P.AdaptivePPFDKalmanFilter(); k.r = r;
    assert.strictEqual(k.update(600), 600, 'r=' + r + ': Anzeige begann nicht beim Messwert');
    assert.strictEqual(k.innovation, 0);
  }
});
t('REGRESSION: nach reset() ebenso - kein Hochlaufen von 0 (Kamerastart, Rueckfall auf Auto)', () => {
  const k = new P.AdaptivePPFDKalmanFilter();
  for (let i = 0; i < 300; i++) k.update(600);
  k.r = 8.0; k.reset();
  assert.strictEqual(k.seeded, false);
  const erste = [k.update(200), k.update(200), k.update(200)];
  assert.deepStrictEqual(erste, [200, 200, 200], 'Anzeige nach reset: ' + erste.map(v => v.toFixed(1)).join(', '));
});
t('Danach glaettet der Filter wie bisher (ein Ausreisser verschiebt x nur anteilig)', () => {
  const k = new P.AdaptivePPFDKalmanFilter();
  for (let i = 0; i < 100; i++) k.update(500);
  const nach = k.update(1000);
  assert.ok(nach > 500 && nach < 600, 'Ausreisser schlug durch: ' + nach.toFixed(1));
});
t('Sprungantwort bleibt unveraendert traege (Glaettung ist nicht abgeschaltet)', () => {
  const k = new P.AdaptivePPFDKalmanFilter();
  for (let i = 0; i < 100; i++) k.update(100);
  let n = 0; while (Math.abs(k.update(200) - 200) > 5 && n < 500) n++;
  assert.ok(n >= 5, 'Sprung in ' + n + ' Frames uebernommen - Filter glaettet nicht mehr');
});
t('Verdrahtung: gesetzt wird erst, wenn das Median-Fenster nur akzeptierte Frames enthaelt', () => {
  assert.ok(/acceptedStreak=holdKalman\?0:acceptedStreak\+1;/.test(html));
  assert.ok(/const seedPending=!kalman\.seeded&&acceptedStreak<MEDIAN_WINDOW;/.test(html));
  assert.ok(/\(holdKalman\|\|seedPending\)\?kalman\.x:kalman\.update\(/.test(html));
  // Seit v3.4.31 eine Stelle fuer Kamerastart und Neuversuch (beginMeasurementChain, s. test_calib_storage.js).
  assert.ok(/ppfdMedian\.reset\(\);acceptedStreak=0;/.test(html), 'Zaehler wird nicht mit dem Median zurueckgesetzt');
});
t('Verdrahtung: vor dem ersten gueltigen Wert keine Zahl (gehaltene 0.0 ohne Messung)', () => {
  assert.ok(/const hasValue=kalman\.seeded&&!unsicher;/.test(html));
  assert.ok(/isClipping\?'———':\(\(!hasValue\|\|expStat\.placeholder\)\?'–––':/.test(html), 'Anzeige zeigt vor dem ersten Messwert oder beim Platzhalter eine Zahl');
});

console.log('== v3.4.27: Kalibrier-Fenster (Median und Spanne) ==');
t('RollingMedian.spread: konstantes Fenster 0, Einzelausreisser zaehlt nicht, Sprung schon', () => {
  const rm = new P.RollingMedian(31);
  for (let i = 0; i < 31; i++) rm.push(100);
  assert.strictEqual(rm.spread(), 0);
  rm.push(200); rm.push(50);                       // zwei Ausreisser von 31
  assert.strictEqual(rm.value(), 100, 'Median muss die Ausreisser ignorieren');
  assert.strictEqual(rm.spread(), 0, '10.-90. Perzentil sieht zwei Ausreisser nicht');
  const sprung = new P.RollingMedian(31);
  for (let i = 0; i < 16; i++) sprung.push(100);
  for (let i = 0; i < 15; i++) sprung.push(50);    // Licht hat sich im Fenster halbiert
  assert.ok(sprung.spread() > 0.4, 'zweigipfliges Fenster nicht erkannt: ' + sprung.spread());
});
t('RollingMedian.spread: zu wenige Werte oder Median 0 -> null', () => {
  const rm = new P.RollingMedian(31);
  assert.strictEqual(rm.spread(), null);
  rm.push(1); rm.push(2);
  assert.strictEqual(rm.spread(), null);
  const null0 = new P.RollingMedian(5); for (let i = 0; i < 5; i++) null0.push(0);
  assert.strictEqual(null0.spread(), null);
});
t('Verdrahtung: kalibriert wird auf den Fenster-Median, nicht auf den Einzelframe', () => {
  const i = html.indexOf('function applyCalibration()'), j = html.indexOf('localStorage.setItem(calibStorageKey()', i);
  const body = html.slice(i, j);
  assert.ok(/const rc=calibRawCheck\(\);\s*if\(rc\.error\)\{showError\(rc\.error\);return;\}\s*const rawCal=rc\.raw;/.test(body));
  const chk = html.slice(html.indexOf('function calibRawCheck()'), html.indexOf('function updateCalibRawDisplay()'));
  assert.ok(/if\(raw===null\) return\{error:CALIB_RAW_WAIT_MSG\}/.test(chk), 'Wartesperre fehlt');
  assert.ok(/sp>CALIB_RAW_MAX_SPREAD/.test(chk), 'Spannen-Pruefung fehlt');
  assert.ok(!/raw:currentRawPPFDUncalibrated/.test(body), 'Kalibrierpunkt nimmt weiter den Einzelframe');
  assert.ok(/if\(holdKalman\) calibRawMedian\.reset\(\); else calibRawMedian\.push\(currentRawPPFDUncalibrated\);/.test(html));
  // Jede Stelle, an der sich die Rohwert-Basis aendert, muss das Fenster verwerfen.
  for (const anfang of ['async function measureBlackLevel(', 'function resetBlackLevel(', 'function beginMeasurementChain(', 'function stopCamera(',
    'async function stepDownExposureManual(', "document.getElementById('gainSlider').addEventListener(", "document.getElementById('lightSourceSelect').addEventListener("]) {
    const a = html.indexOf(anfang);
    assert.ok(a > 0, anfang + ' nicht gefunden');
    assert.ok(/calibRawMedian\.reset\(\);/.test(html.slice(a, html.indexOf('\n}', a))), anfang + ' verwirft das Fenster nicht');
  }
  assert.ok(/lightResult\.id!==currentLightSourceName\) calibRawMedian\.reset\(\);/.test(html), 'Auto-Erkennung wechselt das Profil, ohne das Fenster zu verwerfen');
});

console.log('== v3.4.28: Schwarzwert als Teil der Rohwert-Basis ==');
t('blackLevelShift: gleicher Schwarzwert oder Punkte ohne Angabe -> 1', () => {
  assert.strictEqual(P.blackLevelShift([{ bl: 0.005 }], 0.005, 0.1), 1);
  assert.strictEqual(P.blackLevelShift([{ raw: 50 }, null], 0.005, 0.1), 1, 'Punkte vor v3.4.28 nicht beurteilbar');
  assert.strictEqual(P.blackLevelShift([], 0.005, 0.1), 1);
});
t('blackLevelShift: Schwarzwert nachtraeglich gemessen -> App liest niedriger, Effekt waechst im Dunkeln', () => {
  // Kalibriert ohne Schwarzwert (0), danach 0,005 gemessen.
  approx(P.blackLevelShift([{ bl: 0 }], 0.005, 0.2), 0.2 / 0.205, 1e-12, 'hell');
  approx(P.blackLevelShift([{ bl: 0 }], 0.005, 0.02), 0.02 / 0.025, 1e-12, 'dunkel');
  assert.ok(P.blackLevelShift([{ bl: 0 }], 0.005, 0.02) < P.blackLevelShift([{ bl: 0 }], 0.005, 0.2));
});
t('blackLevelShift: Schwarzwert geloescht -> App liest hoeher; Signal unter altem Schwarzwert -> Infinity', () => {
  approx(P.blackLevelShift([{ bl: 0.005 }], 0, 0.1), 0.1 / 0.095, 1e-12);
  assert.strictEqual(P.blackLevelShift([{ bl: 0.01 }], 0, 0.004), Infinity);
});
t('blackLevelShift: der Punkt mit der groessten Abweichung zaehlt', () => {
  const f = P.blackLevelShift([{ bl: 0.004 }, { bl: 0 }], 0.005, 0.1);
  approx(f, 0.1 / 0.105, 1e-12);
});
t('Meldeschwelle 1 %: hell und knapp daneben kein Hinweis', () => {
  assert.ok(Math.abs(P.blackLevelShift([{ bl: 0 }], 0.001, 0.2) - 1) <= P.BL_SHIFT_NOTICE);
  assert.ok(Math.abs(P.blackLevelShift([{ bl: 0 }], 0.005, 0.2) - 1) > P.BL_SHIFT_NOTICE);
});
t('sameBlackLevel: Gleitkomma-Rest zaehlt als gleich, fehlende Angabe nie', () => {
  assert.strictEqual(P.sameBlackLevel(0.0051234, 0.0051234 + 1e-9), true);
  assert.strictEqual(P.sameBlackLevel(0.005, 0.006), false);
  assert.strictEqual(P.sameBlackLevel(undefined, 0), false);
});

console.log('== v3.4.28: Einheiten in Grossbuchstaben-Beschriftungen ==');
t('REGRESSION: kein "µmol" in einer per CSS gross gesetzten Beschriftung (wird zu "ΜMOL" = mmol)', () => {
  assert.ok(/\.unit\{text-transform:none\}/.test(html), 'Klasse .unit fehlt');
  for (const m of html.matchAll(/<label[^>]*>([\s\S]*?)<\/label>/g)) {
    const ohneUnit = m[1].replace(/<span class="unit">[\s\S]*?<\/span>/g, '');
    assert.ok(!/µ/.test(ohneUnit), 'Beschriftung ohne .unit: ' + m[1]);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
