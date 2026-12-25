#!/usr/bin/env node
const path = require('node:path');
const { load } = require('./config');
const { Store } = require('./shopify');
const { findVariants } = require('./match');
const { Bot } = require('./bot');
const { openBrowser, checkout } = require('./checkout');

const ROOT = path.join(__dirname, '..');

function makeNotifier(webhook) {
  return (message) => {
    console.log(`\x07[${new Date().toLocaleTimeString()}] ${message}`);
    if (!webhook) return;
    // Not awaited: an alert must never delay checkout.
    fetch(webhook, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: message }), signal: AbortSignal.timeout(5000),
    }).then((r) => { if (!r.ok) console.error(`Discord alert failed: HTTP ${r.status}`); },
      (e) => console.error(`Discord alert failed: ${e.message}`));
  };
}

async function check(config) {
  for (const origin of config.stores) {
    try {
      const products = await new Store(origin).fetchProducts();
      console.log(`${origin}: OK, ${products.length} products`);
      for (const target of config.targets) {
        const hits = findVariants(products, target);
        console.log(`  ${target.name}: ${hits.length ? '' : 'nothing in stock in your sizes/price'}`);
        for (const h of hits) console.log(`    ${h.title} size ${h.size} @ ${h.price}`);
      }
    } catch (err) {
      console.log(`${origin}: ${err.message}`);
    }
  }
}

async function login(url) {
  const context = await openBrowser();
  const page = context.pages()[0] ?? await context.newPage();
  await page.goto(url);
  console.log('Sign in and save your address and payment, then close the browser window.');
  await new Promise((resolve) => context.on('close', resolve));
}

async function run(config) {
  const context = config.mode === 'notify' ? null : await openBrowser(); // opened now so it's warm at drop time
  const stop = new AbortController();
  process.once('SIGINT', () => stop.abort());
  context?.on('close', () => stop.abort());
  const bot = new Bot({
    config, stateFile: path.join(ROOT, 'state.json'),
    notify: makeNotifier(config.discordWebhook),
    checkout: (url, opts) => checkout(context, url, opts),
  });
  console.log(`Watching ${config.stores.length} store(s) for ${config.targets.length} shoe(s), mode: ${config.mode}. Ctrl+C to stop.`);
  await bot.run(stop.signal);
  if (context && !stop.signal.aborted) {
    console.log('All targets handled. Close the browser window when you are finished.');
    await new Promise((resolve) => stop.signal.addEventListener('abort', resolve, { once: true }));
  }
  await context?.close().catch(() => {});
}

async function main() {
  const [command, arg] = process.argv.slice(2);
  if (command === 'login') return login(arg || 'https://shop.app');
  if (command === 'check') return check(load(path.join(ROOT, 'config.json')));
  if (command === 'run') return run(load(path.join(ROOT, 'config.json')));
  console.log('Usage: node src/cli.js <check | login [url] | run>');
  process.exitCode = 1;
}

main().catch((err) => { console.error(err.message); process.exit(1); });
