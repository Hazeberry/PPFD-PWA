'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { repeatCount, runBatch, saveFailure } = require('./helpers/browser_support');
const output = path.resolve(__dirname, '../test-results/browser');

const root = path.resolve(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
// state.newVersion: serve sw.js with another cache name, as after a release.
const createServer = state => http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (pathname === '/favicon.ico') { res.writeHead(204).end(); return; }
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    let data = await fs.readFile(file);
    if (state.newVersion && pathname === '/sw.js') data = data.toString().replace(/(CACHE='ppfd-v[^']*)'/, "$1-test'");
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch { res.writeHead(404).end(); }
});
const server = createServer({});
const listen = instance => new Promise((resolve, reject) => { instance.once('error', reject); instance.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${instance.address().port}`)); });

const names = { camera: 'Chromium fake camera', placeholder: 'missing exposure metadata', dark: 'start in the dark', update: 'new app version' };
const checked = { camera: 'initial values', placeholder: 'calibration blocked', dark: 'retry in the light, covered lens, stop' };

async function calibrationIsBlocked(page) {
  await page.locator('button[onclick="openCalibModal()"]').click();
  await page.locator('#refPPFD').fill('100');
  await page.locator('button[onclick="applyCalibration()"]').click();
  // Toasts are queued: an earlier one stays up for four seconds.
  await page.waitForFunction(() => /nur ein Platzhalter/.test(document.querySelector('#errorToast').textContent));
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('ppfd_calib'))), []);
}

// Start with a covered lens: the ramp fails, the camera falls back to auto
// exposure (placeholder only). As soon as there is light the app retries on its
// own. A covered lens during the measurement must not leave manual mode.
async function darkStart(page) {
  const text = id => page.locator(id).textContent();
  const modeIs = mode => page.waitForFunction(m => document.querySelector('#hardwareVal').textContent === m, mode);
  const blackHint = () => page.waitForFunction(() => /ganz schwarz/.test(document.querySelector('#errorToast').textContent));
  await modeIs('Software (exposure-out-of-range)');
  await page.waitForFunction(() => /Platzhalter/.test(document.querySelector('#zoneBadge').textContent));
  assert.match(await text('#uncertaintyVal'), /Keine Messung: .*Bild zu dunkel.*neuer Versuch, sobald das Licht passt/);
  await blackHint();
  await calibrationIsBlocked(page);
  await page.locator('button[onclick="closeCalibModal()"]').click();

  await page.evaluate(() => { window.testDark = false; });
  await modeIs('Manuell');
  assert.match(await text('#debugExpVal'), /Neuversuch 1$/);
  await page.waitForFunction(() => Number(document.querySelector('#ppfdVal').textContent) > 0
    && !/Platzhalter/.test(document.querySelector('#zoneBadge').textContent));
  assert.doesNotMatch(await text('#uncertaintyVal'), /Keine Messung/);

  await page.evaluate(() => { window.testDark = true; });
  await blackHint();
  await page.waitForFunction(() => document.querySelector('#ppfdVal').textContent === '0.0');
  assert.equal(await text('#hardwareVal'), 'Manuell');

  await page.locator('#stopBtn').click();
  assert.equal(await text('#ppfdVal'), '–––');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#ppfdVal')).opacity === '1');
}

// A release replaces sw.js. The open page keeps running the old version, so it has
// to offer a reload - but not on the very first visit.
async function updateHint(browser) {
  const state = {};
  const instance = createServer(state);
  const url = await listen(instance);
  const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const hint = page.locator('#updateHint');
    await page.goto(url);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    assert.equal(await hint.isVisible(), false, 'hint on the first visit');
    await page.reload();
    assert.equal(await hint.isVisible(), false, 'hint without a new version');
    state.newVersion = true;
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then(registration => registration.update()));
    await hint.waitFor({ state: 'visible' });
    await Promise.all([page.waitForEvent('load'), hint.click()]);
    assert.equal(await hint.isVisible(), false, 'hint after the reload');
    assert.match((await page.evaluate(() => caches.keys())).join(), /^ppfd-v[\d.]+-test$/);
    console.log(`PASS: ${names.update} (hint only for a new version, reload)`);
  } finally {
    await context.close();
    await new Promise(resolve => instance.close(resolve));
  }
}

async function scenario(browser, url, kind, directory) {
  const name = names[kind];
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, permissions: ['camera'] });
  const errors = [];
  const messages = [];
  await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  page.on('pageerror', error => { errors.push(error.message); messages.push({ type: 'pageerror', text: error.message }); });
  page.on('console', msg => {
    messages.push({ type: msg.type(), text: msg.text() });
    if (msg.type() === 'error') errors.push(msg.text());
  });
  try {
    if (kind === 'placeholder') await context.addInitScript(() => {
      const strip = value => {
        const copy = { ...value };
        for (const key of ['exposureMode', 'exposureTime', 'iso', 'whiteBalanceMode', 'colorTemperature', 'exposureCompensation']) delete copy[key];
        return copy;
      };
      for (const method of ['getCapabilities', 'getSettings']) {
        const original = MediaStreamTrack.prototype[method];
        MediaStreamTrack.prototype[method] = function () { return strip(original.call(this)); };
      }
    });
    // Chromium's animated test pattern clips 10–20% of pixels and ignores
    // exposure commands. Simulate a diffuser and exposure response for the
    // two scenarios that require measurable light. Keep the real video,
    // settings, raw planes and frame callbacks. Node covers ignored commands.
    if (kind === 'camera' || kind === 'dark') await context.addInitScript(dark => {
      window.testDark = dark;
      const original = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function (src, ...args) {
        if (!(src instanceof HTMLVideoElement)) return original.call(this, src, ...args);
        original.call(this, src, ...args);
        const t = src.srcObject.getVideoTracks()[0].getSettings().exposureTime;
        const gray = Math.min(255, Math.round(150 * Math.sqrt(t / 40)));
        this.save();
        this.fillStyle = window.testDark ? '#000' : `rgba(${gray},${gray},${gray},0.7)`;
        this.fillRect(0, 0, this.canvas.width, this.canvas.height);
        this.restore();
      };
    }, kind === 'dark');
    await page.goto(url);
    // Observe each rendered numeric value, including repeated equal values.
    await page.evaluate(() => {
      window.testValues = [];
      new MutationObserver(() => {
        const text = document.querySelector('#ppfdVal').textContent.trim();
        if (/^\d+(\.\d+)?$/.test(text) && window.testValues.length < 20) window.testValues.push(Number(text));
      }).observe(document.querySelector('#ppfdVal'), { childList: true, characterData: true, subtree: true });
    });
    await page.locator('#startBtn').click();
    if (kind === 'camera') await page.waitForFunction(() => window.testValues.length >= 10);
    // Placeholder: no number at all since v3.4.33, so wait for the badge instead.
    // Read one frame atomically. The next fake frame can already be clipped.
    const placeholder = kind === 'placeholder' && await page.waitForFunction(() => {
      const badge = document.querySelector('#zoneBadge').textContent;
      return /Platzhalter/.test(badge) && {
        badge, uncertainty: document.querySelector('#uncertaintyVal').textContent,
        ppfd: document.querySelector('#ppfdVal').textContent,
      };
    });
    const mode = await page.locator('#hardwareVal').textContent();
    if (kind === 'dark') await darkStart(page);
    else if (kind === 'placeholder') {
      assert.equal(mode, 'Software (no-manual-control)');
      const frame = await placeholder.jsonValue();
      assert.match(frame.badge, /Nur Platzhalter – keine Messung/);
      assert.match(frame.uncertainty, /Keine Messung:/);
      assert.equal(frame.ppfd, '–––');
      assert.deepEqual(await page.evaluate(() => window.testValues), [], 'Placeholder must not show a number');
      await calibrationIsBlocked(page);
    } else {
      assert.equal(mode, 'Manuell');
      // Raw camera planes must be readable: the range check depends on it.
      await page.waitForFunction(() => diagLog.some(entry => entry.typ === 'rohbild'));
      const raw = await page.evaluate(() => diagLog.find(entry => entry.typ === 'rohbild'));
      assert.equal(raw.format, 'I420', JSON.stringify(raw));
      assert.equal(raw.vollbereich, false);
      assert.ok(raw.yMittel > 0);
      assert.match(await page.locator('#debugExpVal').textContent(), /min=10 max=100/);
      assert.match(await page.locator('#uncertaintyVal').textContent(), /ISO nicht gemeldet/);
      assert.doesNotMatch(await page.locator('#zoneBadge').textContent(), /Platzhalter/);
      const values = await page.evaluate(() => window.testValues.slice(0, 10));
      const median = [...values].sort((a, b) => a - b)[5];
      assert.ok(median > 0 && values[0] >= median * 0.8 && values[0] <= median * 1.2,
        `Initial display must not ramp up from zero: ${values}`);
    }
    await page.waitForFunction(async () => {
      const version = document.title.match(/v(\d+\.\d+\.\d+)/)?.[1];
      const registration = await navigator.serviceWorker.getRegistration();
      return !!registration?.active && (await caches.keys()).includes(`ppfd-v${version}`);
    });
    assert.deepEqual(errors, [], `${name}: browser errors`);
    await context.tracing.stop(); // Successful traces are discarded.
    console.log(`PASS: ${name} (display, mode, service worker, ${checked[kind]})`);
  } catch (error) {
    await saveFailure({ directory, page, context, error, messages }).catch(failure => console.error('Could not save diagnostics:', failure));
    throw error;
  } finally { await context.close(); }
}

(async () => {
  const repeats = repeatCount(process.env.BROWSER_TEST_REPEATS);
  // Only remove this harness's generated output, never repository files.
  await fs.rm(output, { recursive: true, force: true });
  await fs.mkdir(output, { recursive: true });
  try {
    const url = await listen(server);
    const tasks = Array.from({ length: repeats }, (_, i) => [
      { name: `run-${i + 1}-camera`, kind: 'camera' },
      { name: `run-${i + 1}-placeholder`, kind: 'placeholder' },
      { name: `run-${i + 1}-dark`, kind: 'dark' },
      { name: `run-${i + 1}-update`, kind: 'update' },
    ]).flat();
    const results = await runBatch(tasks, async task => {
      // Each scenario gets a fresh process and context, even after a failure.
      const browser = await chromium.launch({
        ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}),
        args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
      });
      try {
        if (task.kind === 'update') await updateHint(browser);
        else await scenario(browser, url, task.kind, path.join(output, task.name));
      }
      finally { await browser.close(); }
    });
    const failed = results.filter(result => result.status === 'failed').length;
    await fs.writeFile(path.join(output, 'summary.json'), JSON.stringify({ repeats, passed: results.length - failed, failed, results }, null, 2) + '\n');
    const summary = `Browser tests: ${results.length - failed}/${results.length} passed; ${failed} failed (${repeats} runs per scenario).`;
    console.log(summary);
    if (process.env.GITHUB_STEP_SUMMARY) await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
    if (failed) process.exitCode = 1;
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
