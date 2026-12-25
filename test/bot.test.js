const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { validate } = require('../src/config');
const { findVariants, normalizeSize } = require('../src/match');
const { openBrowser, checkout, readTotal } = require('../src/checkout');
const { Bot } = require('../src/bot');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sneaker-'));
const shop = { live: false, limited: 0, page: 'ok', orders: 0 };
let server, origin, context;

const variant = (id, size, available, price = '200.00') => ({ id, option1: size, option2: null, option3: null, available, price });
const PAGES = {
  ok: '<div>Subtotal</div><div>$200.00</div><div>Total</div><div>USD</div><div>$215.50</div><button onclick="fetch(\'/order\',{method:\'POST\'}).then(()=>location=\'/thank-you\')">Pay now</button>',
  expensive: '<div>Total</div><div>$999.00</div><button onclick="fetch(\'/order\',{method:\'POST\'})">Pay now</button>',
  noTotal: '<button onclick="fetch(\'/order\',{method:\'POST\'})">Pay now</button>',
  stuck: '<div>Total</div><div>$215.50</div><button onclick="fetch(\'/order\',{method:\'POST\'})">Pay now</button>',
  soldout: '<h1>This item is sold out</h1>',
  captcha: '<iframe src="/captcha" width="400" height="300"></iframe><div>Total</div><div>$215.50</div><button onclick="fetch(\'/order\',{method:\'POST\'})">Pay now</button>',
};

before(async () => {
  server = http.createServer((req, res) => {
    if (req.url.startsWith('/products.json')) {
      if (shop.limited-- > 0) return res.writeHead(429, { 'retry-after': '1' }).end();
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ products: [{ title: 'Air Jordan 4 Bred', handle: 'aj4-bred', variants: [variant(1, '10', shop.live), variant(2, '9', true)] }] }));
    }
    if (req.url === '/order') { shop.orders++; return res.end(); }
    res.setHeader('content-type', 'text/html');
    if (req.url.startsWith('/cart/')) return res.end(PAGES[shop.page]);
    res.end(req.url === '/thank-you' ? 'Your order is confirmed' : 'hi');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  context = await openBrowser({ headless: true, profile: path.join(tmp, 'profile') });
});
after(async () => {
  await context?.close();
  server.closeAllConnections();
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const target = { name: 'bred', keywords: ['jordan 4', 'bred'], exclude: ['toddler'], sizes: ['10'], maxPrice: 230, maxTotal: 250 };
let n = 0;
function makeBot(overrides = {}, stateFile = path.join(tmp, `state${n++}.json`)) {
  const messages = [];
  const bot = new Bot({
    config: validate({ mode: 'buy', pollMs: 1000, stores: [origin], targets: [target], ...overrides }),
    stateFile, notify: (m) => messages.push(m),
    checkout: (url, o) => checkout(context, url, { ...o, timeoutMs: 1500, confirmMs: 1000 }),
  });
  return { bot, messages, stateFile };
}
function set(values) { Object.assign(shop, { live: true, limited: 0, page: 'ok', orders: 0 }, values); }

test('sizes match exactly', () => {
  assert.equal(normalizeSize('US M 10 / W 11.5'), '10');
  assert.equal(normalizeSize("Men's 10.0"), '10');
  assert.notEqual(normalizeSize('10.5'), '10');
  assert.notEqual(normalizeSize('W 10'), '10');
  assert.equal(normalizeSize('M'), 'm');
});

test('variants respect size order, stock, price and exclusions', () => {
  const t = { ...target, sizes: ['10.5', '10'] };
  const p = (title, variants) => ({ title, handle: 'x', variants });
  const hits = findVariants([
    p('Jordan 4 Bred', [variant(1, '10', true), variant(2, '10.5', true), variant(3, '10', false), variant(4, '10', true, '500')]),
    p('Jordan 4 Bred Toddler', [variant(5, '10', true)]),
  ], t);
  assert.deepEqual(hits.map((h) => h.variantId), [2, 1]);
});

test('total is parsed, and is not confused with the subtotal', () => {
  assert.equal(readTotal('Subtotal\n$200.00\nTotal\nUSD\n$1,215.50'), 1215.5);
  assert.equal(readTotal('Total: 1.215,50 €'), 1215.5);
  assert.equal(readTotal('Total £215'), 215);
  assert.equal(readTotal('Subtotal $200.00\nTotal savings $20.00'), null);
});

test('buy mode requires maxTotal', () => {
  assert.throws(() => makeBot({ targets: [{ ...target, maxTotal: undefined }] }), /maxTotal/);
});

test('waits through a rate limit and a restock, buys once, never again after restart', async () => {
  set({ live: false, limited: 1 });
  const { bot, messages, stateFile } = makeBot();
  setTimeout(() => { shop.live = true; }, 1500);
  await bot.run(AbortSignal.timeout(15000));
  assert.equal(shop.orders, 1);
  assert.match(messages.at(-1), /^BOUGHT/);
  await makeBot({}, stateFile).bot.run(AbortSignal.timeout(3000));
  assert.equal(shop.orders, 1);
});

test('simultaneous restocks place one order', async () => {
  set();
  const { bot } = makeBot();
  await Promise.all([bot.pollOnce(bot.stores[0]), bot.pollOnce(bot.stores[0])]);
  assert.equal(shop.orders, 1);
});

for (const [page, status] of [['expensive', 'HANDOFF'], ['noTotal', 'HANDOFF'], ['captcha', 'HANDOFF'], ['soldout', 'SOLDOUT']]) {
  test(`${page} checkout does not pay`, async () => {
    set({ page });
    const { bot, messages } = makeBot();
    await bot.pollOnce(bot.stores[0]);
    assert.equal(shop.orders, 0);
    assert.match(messages.at(-1), new RegExp(`^${status}`));
    assert.equal(bot.isDone(target), status !== 'SOLDOUT');
  });
}

test('unconfirmed payment is never retried', async () => {
  set({ page: 'stuck' });
  const { bot, messages, stateFile } = makeBot();
  await bot.pollOnce(bot.stores[0]);
  assert.match(messages.at(-1), /^UNCONFIRMED/);
  const again = makeBot({}, stateFile).bot;
  await again.pollOnce(again.stores[0]);
  assert.equal(shop.orders, 1);
});

test('cart mode opens checkout without paying', async () => {
  set();
  const { bot, messages } = makeBot({ mode: 'cart' });
  await bot.pollOnce(bot.stores[0]);
  assert.equal(shop.orders, 0);
  assert.match(messages.at(-1), /^CART/);
});

test('notify mode alerts once per restock', async () => {
  set();
  const { bot, messages } = makeBot({ mode: 'notify' });
  await bot.pollOnce(bot.stores[0]);
  await bot.pollOnce(bot.stores[0]);
  assert.equal(messages.length, 1);
  shop.live = false; await bot.pollOnce(bot.stores[0]);
  shop.live = true; await bot.pollOnce(bot.stores[0]);
  assert.equal(messages.length, 2);
});
