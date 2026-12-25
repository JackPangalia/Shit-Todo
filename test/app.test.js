const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');
const { openBrowser } = require('../src/checkout');
const { Bot } = require('../src/bot');
const { validate } = require('../src/config');

const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${s.address().port}`)));

test('control panel: fill in, test, start, checkout opens, stop, settings persist', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sneaker-app-'));
  const shop = http.createServer((req, res) => {
    if (req.url.startsWith('/products.json')) return res.end(JSON.stringify({ products: [{ title: 'Jordan 4 Bred', handle: 'j4', variants: [{ id: 7, option1: '10', available: true, price: '200.00' }] }] }));
    res.setHeader('content-type', 'text/html'); res.end('checkout');
  });
  const shopUrl = await listen(shop);
  let shopping;
  const app = createApp({ dir, launch: async () => (shopping = await openBrowser({ headless: true, profile: path.join(dir, 'shopping') })) });
  const url = await listen(app);
  const ui = await openBrowser({ headless: true, profile: path.join(dir, 'ui') });
  t.after(async () => {
    await Promise.all([ui.close(), shopping?.close()]);
    for (const s of [shop, app]) { s.closeAllConnections(); s.close(); }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const page = await ui.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByText('keywords is required').waitFor();
  await page.getByLabel('Words in the name').fill('jordan 4, bred');
  await page.getByLabel('US sizes').fill('10');
  await page.getByLabel('Max shoe price').fill('230');
  await page.getByLabel('Stores').fill(shopUrl);
  await page.getByRole('button', { name: 'Test my list' }).click();
  await page.getByText('in stock now: Jordan 4 Bred, size 10, 200').waitFor();
  if (process.env.SHOT) {
    await page.screenshot({ path: `${process.env.SHOT}/desktop.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 800 });
    await page.screenshot({ path: `${process.env.SHOT}/phone.png`, fullPage: true });
  }
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByText(/CART: Jordan 4 Bred/).waitFor();
  assert.ok(shopping.pages().some((p) => p.url().endsWith('/cart/7:1')));
  await page.getByText('Bot finished').waitFor();
  await page.reload();
  await page.waitForFunction(() => document.querySelector('[data-f=sizes]')?.value === '10');
  await page.getByText('Just tell me').click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await page.locator('#status', { hasText: 'Stopped' }).waitFor();
  assert.deepEqual(errors, []);
});

test('other websites cannot drive the control panel', async () => {
  const app = createApp({ dir: os.tmpdir(), launch: () => assert.fail('must not launch') });
  const url = await listen(app);
  assert.equal((await fetch(`${url}/api/login`, { method: 'POST', body: '{}' })).status, 415);
  const code = await new Promise((r) => http.get(url, { headers: { host: 'evil.example' } }, (res) => { res.resume(); r(res.statusCode); }));
  assert.equal(code, 403);
  app.closeAllConnections(); app.close();
});

test('pressing stop during checkout prevents payment', async () => {
  const stop = new AbortController();
  let paid = false;
  const bot = new Bot({
    config: validate({ mode: 'buy', stores: ['https://x.example'], targets: [{ name: 'a', keywords: ['a'], sizes: ['10'], maxPrice: 9, maxTotal: 9 }] }),
    stateFile: path.join(os.tmpdir(), 'sneaker-never-written.json'), notify: () => {},
    checkout: async (_, o) => { stop.abort(); o.onBeforePay(); paid = true; return { status: 'bought' }; },
  });
  bot.signal = stop.signal;
  await bot.handle(bot.stores[0], bot.config.targets[0], [{ title: 'a', size: '10', price: 1, handle: 'a', variantId: 1 }]);
  assert.equal(paid, false);
  assert.deepEqual(bot.state.purchases, {});
});
