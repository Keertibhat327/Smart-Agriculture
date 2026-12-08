// Live service check, separate from deterministic browser fixtures.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.goto(process.env.APP_URL || 'http://127.0.0.1:5174');
    await page.locator('.crop-focus').waitFor();
    const result = await page.evaluate(async () => {
      const { analyzePoint } = await import('/src/cropModel.ts');
      return analyzePoint(12.2958, 76.6394, 'Mysuru');
    });
    const climate = result.status === 'complete' ? result.analysis.climate : result.climate;
    console.log('Live Mysuru result:', JSON.stringify({ status: result.status, climate, issues: result.issues }));
    assert.ok(climate?.annualRainfallMm > 0, 'Live NASA climate must load for Mysuru');
    await page.getByTitle('Close crop recommendation').click();
    await page.locator('#risk-map').click({ position: { x: 20, y: 200 } });
    await page.locator('.area-sidebar .detail-panel').waitFor({ timeout: 40000 });
    assert.equal(await page.locator('.selection-state').count(), 0);
    const indicators = await page.locator('.indicator-stack').innerText();
    assert.match(indicators, /[\d.]+ mm/, 'A real clicked point displays retrieved rainfall');
    assert.ok(await page.locator('.coordinate-note').count(), 'Coordinates identify the clicked location');
    await page.screenshot({ path: path.join(os.tmpdir(), 'agri-live-point.png') });
    console.log('PASS: real external API and selected-point UI. Screenshot:', path.join(os.tmpdir(), 'agri-live-point.png'));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
