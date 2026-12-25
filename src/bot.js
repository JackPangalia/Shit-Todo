const fs = require('node:fs');
const { setTimeout: sleep } = require('node:timers/promises');
const { Store } = require('./shopify');
const { findVariants } = require('./match');

const MAX_BACKOFF_MS = 5 * 60 * 1000;

class Bot {
  constructor({ config, stateFile, notify, checkout, log = console.error }) {
    Object.assign(this, { config, stateFile, notify, checkout, log });
    this.stores = config.stores.map((s) => new Store(s));
    this.state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : { purchases: {} };
    this.claimed = new Set(); // targets being checked out, or finished, during this run
    this.alerted = new Set();
  }

  isDone(target) {
    return this.claimed.has(target.name) || (this.config.mode === 'buy' && !!this.state.purchases[target.name]);
  }

  record(target, status, hit) {
    this.state.purchases[target.name] = { status, title: hit.title, size: hit.size, at: new Date().toISOString() };
    fs.writeFileSync(this.stateFile, JSON.stringify(this.state, null, 2));
  }

  async pollOnce(store) {
    const products = await store.fetchProducts();
    await Promise.all(this.config.targets.map((target) => this.handle(store, target, findVariants(products, target))));
  }

  async handle(store, target, hits) {
    if (this.config.mode === 'notify') return this.alertNew(store, target, hits);
    if (!hits.length || this.isDone(target)) return;

    // Claimed before any await, so two stores restocking together can't both buy.
    this.claimed.add(target.name);
    for (const hit of hits) {
      if (this.signal?.aborted) break;
      const label = `${hit.title} size ${hit.size} @ ${hit.price}`;
      this.notify(`IN STOCK: ${label}\n${store.productUrl(hit)}`);
      let paying = false;
      let result;
      try {
        result = await this.checkout(store.checkoutUrl(hit), {
          buy: this.config.mode === 'buy',
          maxTotal: target.maxTotal,
          // Written before the click: a crash mid-payment must not lead to a second order.
          onBeforePay: () => {
            if (this.signal?.aborted) throw new Error('stopped before paying');
            this.record(target, 'unconfirmed', hit);
            paying = true;
          },
        });
      } catch (err) {
        result = paying
          ? { status: 'unconfirmed', detail: err.message }
          : { status: 'error', detail: err.message.split('\n')[0] };
      }
      this.notify(`${result.status.toUpperCase()}: ${label} (${result.detail})`);
      if (result.status === 'bought') this.record(target, 'bought', hit);
      if (result.status !== 'soldout' && result.status !== 'error') return;
    }
    this.claimed.delete(target.name); // every size fell through; try again next poll
  }

  // One alert per restock, not one per poll.
  alertNew(store, target, hits) {
    const prefix = `${store.origin}|${target.name}|`;
    const current = new Set(hits.map((h) => prefix + h.variantId));
    for (const key of this.alerted) if (key.startsWith(prefix) && !current.has(key)) this.alerted.delete(key);
    for (const hit of hits) {
      const key = prefix + hit.variantId;
      if (this.alerted.has(key)) continue;
      this.alerted.add(key);
      this.notify(`IN STOCK: ${hit.title} size ${hit.size} @ ${hit.price}\n${store.productUrl(hit)}`);
    }
  }

  async watch(store, signal) {
    let failures = 0;
    while (!signal.aborted && !this.config.targets.every((t) => this.isDone(t))) {
      let delay = this.config.pollMs;
      try {
        await this.pollOnce(store);
        failures = 0;
      } catch (err) {
        failures++;
        delay = err.retryMs ?? Math.min(this.config.pollMs * 2 ** failures, MAX_BACKOFF_MS);
        this.log(`${store.origin}: ${err.message}; retrying in ${Math.round(delay / 1000)}s`);
      }
      await sleep(delay, null, { signal }).catch(() => {});
    }
  }

  run(signal) {
    this.signal = signal;
    return Promise.all(this.stores.map((s) => this.watch(s, signal)));
  }
}

module.exports = { Bot };
