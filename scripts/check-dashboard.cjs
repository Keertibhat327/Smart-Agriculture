// Browser smoke check. Set PLAYWRIGHT_MODULE to a bundled Playwright entry if needed.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    const waitForTiles = async () => {
      await page.locator('.leaflet-tile-loaded').first().waitFor({ timeout: 30000 });
      await page.waitForFunction(() => {
        const tiles = [...document.querySelectorAll('.leaflet-tile')];
        return tiles.length > 0 && tiles.every(tile => tile.complete && tile.naturalWidth > 0);
      }, { timeout: 30000 });
    };
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.env.APP_URL || 'http://127.0.0.1:5174');
    if (process.argv.includes('--live-place')) {
      const place = await page.evaluate(async () => {
        const { resolvePlaceName } = await import('/src/placeNames.ts');
        return resolvePlaceName(12.2958, 76.6394, new AbortController().signal);
      });
      assert.ok(place.resolved, 'Live Photon place lookup must resolve Mysuru');
      console.log('Live reverse lookup:', place.name, '/', place.region);
    }
    await waitForTiles();
    await page.locator('.crop-focus').waitFor();
    await page.screenshot({ path: path.join(os.tmpdir(), 'agri-dark-desktop.png') });
    const initial = await page.locator('.area-title h2').innerText();
    const baselineScore = await page.locator('.overview-tile').first().locator('.big-value').innerText();
    assert.ok(await page.getByLabel('Flood importance', { exact: true }).isDisabled());
    await page.getByLabel('Scenario mode', { exact: true }).check();
    await page.getByLabel('Flood importance', { exact: true }).fill('0.9');
    assert.notEqual(await page.locator('.overview-tile').first().locator('.big-value').innerText(), baselineScore);
    await page.getByLabel('Scenario mode', { exact: true }).uncheck();
    assert.equal(await page.locator('.overview-tile').first().locator('.big-value').innerText(), baselineScore);
    await page.locator('#risk-comparison').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(os.tmpdir(), 'agri-risk-settings.png') });
    await page.locator('#map-section').scrollIntoViewIfNeeded();
    await page.getByLabel('Search saved areas').fill('Hoskote');
    await page.locator('.search-results button').first().click();
    assert.notEqual(await page.locator('.area-title h2').innerText(), initial);
    const crop = await page.locator('.ranking-row').nth(2).locator('strong').innerText();
    await page.locator('.ranking-row').nth(2).click();
    assert.ok((await page.locator('.crop-focus h2').innerText()).includes(crop));
    await page.getByTitle('Close crop recommendation').click();
    await page.route('https://photon.komoot.io/**', route => {
      const url = new URL(route.request().url());
      const name = `Mysuru (${Number(url.searchParams.get('lat')).toFixed(3)}, ${Number(url.searchParams.get('lon')).toFixed(3)})`;
      return route.fulfill({ json: { features: [{ properties: { city: name, county: 'Mysuru', state: 'Karnataka', country: 'India' } }] } });
    });
    assert.equal(await page.locator('.crop-focus').count(), 0);
    await page.getByTitle('Switch to light mode').click();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
    await page.reload();
    await page.locator('.crop-focus').waitFor();
    await waitForTiles();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
    await page.screenshot({ path: path.join(os.tmpdir(), 'agri-light-desktop.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await waitForTiles();
    await page.screenshot({ path: path.join(os.tmpdir(), 'agri-light-mobile.png') });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Mobile must not overflow horizontally');
    await page.locator('.area-title').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(os.tmpdir(), 'agri-mobile-conditions.png') });
    await page.getByTitle('Switch to dark mode').click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.screenshot({ path: path.join(os.tmpdir(), 'agri-dark-mobile.png') });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.locator('#map-section').scrollIntoViewIfNeeded();
    await page.getByTitle('Close crop recommendation').click();
    await page.route('https://power.larc.nasa.gov/**', route => route.fulfill({ status: 503, body: '{}' }));
    await page.route('https://rest.isric.org/**', route => route.fulfill({ status: 503, body: '{}' }));
    await page.locator('#risk-map').click({ position: { x: 20, y: 160 } });
    await page.locator('.sidebar-status').filter({ hasText: 'NASA POWER request failed (503).' }).waitFor();
    assert.equal(await page.locator('.ranking-row').count(), 0, 'Failed selections must not show previous area crop recommendations');
    await page.unroute('https://power.larc.nasa.gov/**');
    await page.unroute('https://rest.isric.org/**');
    let calls = 0;
    let secondLabel;
    let coldLocation = false;
    let soilUnavailable = false;
    await page.route('https://power.larc.nasa.gov/**', async route => {
      const sequence = ++calls;
      const url = new URL(route.request().url());
      const label = `Mysuru (${Number(url.searchParams.get('latitude')).toFixed(3)}, ${Number(url.searchParams.get('longitude')).toFixed(3)})`;
      if (sequence === 2) secondLabel = label;
      if (sequence === 1) await new Promise(resolve => setTimeout(resolve, 900));
      const values = { T2M: coldLocation ? 3 : 24, T2M_MAX: coldLocation ? 9 : 30, T2M_MIN: coldLocation ? -4 : 19, PRECTOTCORR: 2, RH2M: 65, WS2M: 2 };
      const dates = Array.from({ length: 365 }, (_, i) => new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10).replaceAll('-', ''));
      const parameter = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, Object.fromEntries(dates.map(date => [date, value]))]));
      await route.fulfill({ json: { properties: { parameter }, geometry: { coordinates: [77, 13, coldLocation ? 4200 : 880] } } });
    });
    await page.route('https://rest.isric.org/**', route => soilUnavailable
      ? route.fulfill({ status: 503, body: '{}' })
      : route.fulfill({ json: { properties: { layers: Object.entries({ phh2o: 65, soc: 130, nitrogen: 150, clay: 200, sand: 550, silt: 250, cec: 150 }).map(([name, mean]) => ({ name, depths: [{ values: { mean } }] })) } } }));
    await page.locator('#risk-map').click({ position: { x: 20, y: 180 } });
    await page.locator('.sidebar-status').waitFor();
    await page.locator('#risk-map').click({ position: { x: 50, y: 190 } });
    await page.waitForFunction(() => document.querySelector('.area-title h2')?.textContent.startsWith('Mysuru'));
    assert.equal(await page.locator('.area-title h2').innerText(), secondLabel, 'A stale analysis must not replace the latest clicked area');
    assert.ok(await page.locator('.crop-focus').isVisible());
    const downloadPromise = page.waitForEvent('download');
    await page.locator('.export-row button').first().click();
    const csvDownload = await downloadPromise;
    const csvPath = await csvDownload.path();
    assert.ok(require('node:fs').readFileSync(csvPath, 'utf8').includes(secondLabel), 'Export includes clicked area');
    assert.ok((await page.locator('.area-subtitle').innerText()).includes('Karnataka'));
    // Saved polygons must remain usable when external soil services are unavailable.
    const beforePolygon = calls;
    soilUnavailable = true;
    const selectSavedPolygon = () => page.locator('.leaflet-overlay-pane path.leaflet-interactive').first().evaluate(element => {
      const rect = element.getBoundingClientRect();
      element.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2 }));
    });
    await selectSavedPolygon();
    await page.waitForFunction(() => document.querySelector('.area-title h2')?.textContent === 'Yelahanka Agricultural Belt');
    await page.locator('.crop-focus').waitFor();
    assert.equal(calls, beforePolygon, 'Saved polygon clicks must not request point observations');
    await page.getByTitle('Close crop recommendation').click();
    await page.locator('#risk-map').click({ position: { x: 80, y: 200 } });
    await page.getByText('Partial area observations', { exact: true }).waitFor();
    assert.ok((await page.locator('.indicator-stack').innerText()).includes('730 mm'), 'Climate remains visible when soil fails');
    assert.equal(await page.locator('.ranking-row').count(), 0);
    assert.equal(await page.locator('.crop-focus').count(), 0);
    assert.equal(await page.locator('.decision-card').count(), 0, 'No previous-area advice on partial selection');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.area-sidebar').scrollIntoViewIfNeeded();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Partial results must fit mobile');
    await page.screenshot({ path: path.join(os.tmpdir(), 'agri-partial-mobile.png') });
    await page.setViewportSize({ width: 1440, height: 1000 });
    const callsBeforeRecovery = calls;
    await selectSavedPolygon();
    await page.waitForFunction(() => document.querySelector('.area-title h2')?.textContent === 'Yelahanka Agricultural Belt');
    await page.locator('.crop-focus').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Retry location' }).count(), 0, 'Saved area selection clears the failed point state');
    assert.equal(calls, callsBeforeRecovery);
    await page.getByTitle('Close crop recommendation').click();
    await page.locator('#risk-map').click({ position: { x: 80, y: 200 } });
    await page.getByText('Partial area observations', { exact: true }).waitFor();
    soilUnavailable = false;
    await page.getByRole('button', { name: 'Retry location' }).click();
    await page.locator('.crop-focus').waitFor();
    await page.unroute('https://photon.komoot.io/**');
    await page.route('https://photon.komoot.io/**', route => route.fulfill({ status: 503, body: '{}' }));
    await page.getByTitle('Close crop recommendation').click();
    await page.locator('#risk-map').click({ position: { x: 95, y: 200 } });
    await page.waitForFunction(() => document.querySelector('.area-title h2')?.textContent === 'Selected location');
    assert.ok(await page.locator('.crop-focus').isVisible(), 'Geocoder failure must not block climate and soil results');
    coldLocation = true;
    await page.getByTitle('Close crop recommendation').click();
    await page.locator('#risk-map').click({ position: { x: 110, y: 200 } });
    await page.getByText('No supported crop recommendation for these conditions.', { exact: false }).waitFor();
    assert.equal(await page.locator('.ranking-row').count(), 0, 'Cold high-altitude location must not recommend ragi');
    assert.equal(await page.locator('.crop-focus').count(), 0);
    const pdfPromise = page.waitForEvent('download');
    await page.locator('.export-row button').nth(1).click();
    assert.ok((await pdfPromise).suggestedFilename().endsWith('.pdf'));
    await page.locator('#trained-pilot').scrollIntoViewIfNeeded();
    await page.getByText('292 records', { exact: true }).waitFor();
    await page.screenshot({ path: path.join(os.tmpdir(), 'agri-trained-pilot.png') });
    assert.deepEqual(errors, []);
    console.log('PASS: map tiles, saved areas without external requests, crop cards, themes/mobile, scenarios, place names, API failures without stale crops, saved polygon recovery, partial observations/retry, rapid-click race, cold/high-altitude abstention, CSV/PDF export and trained pilot; no browser runtime errors.');
    console.log('Screenshots: ' + os.tmpdir() + '/agri-{dark,light}-{desktop,mobile}.png');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
