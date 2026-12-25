// Local control panel. Listens on this computer only.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { validate } = require('./config');
const { Store } = require('./shopify');
const { findVariants, matchesTitle } = require('./match');
const { Bot } = require('./bot');
const { makeNotifier } = require('./notify');
const { openBrowser, checkout } = require('./checkout');

const STARTER = {
  mode: 'cart', pollMs: 2500, discordWebhook: '', targets: [],
  stores: ['https://kith.com', 'https://www.a-ma-maniere.com', 'https://undefeated.com'],
};

function createApp({ dir = path.join(__dirname, '..'), launch = openBrowser } = {}) {
  const configFile = path.join(dir, 'config.json');
  const stateFile = path.join(dir, 'state.json');
  const readJson = (file, fallback) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback);
  const logs = [];
  let nextLog = 1;
  let opening = null; // promise for the shared shopping browser
  let stop = null; // AbortController while the bot is running
  let status = 'stopped';

  function log(message) {
    logs.push({ id: nextLog++, at: Date.now(), message });
    if (logs.length > 300) logs.shift();
  }

  function browser() {
    opening ??= launch().then((context) => {
      context.on('close', () => {
        opening = null;
        if (stop && readJson(configFile, STARTER).mode !== 'notify') {
          log('Shopping browser was closed, so the bot stopped.');
          stop.abort();
        }
      });
      return context;
    }, (err) => { opening = null; throw err; });
    return opening;
  }

  function save(raw) {
    const config = validate(raw);
    fs.writeFileSync(configFile, JSON.stringify(config, null, 2));
    return config;
  }

  const actions = {
    async save(body) { save(body); return {}; },

    async check(body) {
      const config = save(body);
      return {
        results: await Promise.all(config.stores.map(async (origin) => {
          try {
            const products = await new Store(origin).fetchProducts();
            return {
              origin,
              targets: config.targets.map((t) => ({
                name: t.name,
                listed: products.filter((p) => matchesTitle(p, t)).map((p) => p.title),
                inStock: findVariants(products, t).map((h) => `${h.title}, size ${h.size}, ${h.price}`),
              })),
            };
          } catch (err) { return { origin, error: err.message }; }
        })),
      };
    },

    async login() {
      const page = await (await browser()).newPage();
      page.goto('https://shop.app').catch(() => {});
      await page.bringToFront();
      return {};
    },

    async start(body) {
      if (status !== 'stopped') throw new Error('The bot is already running.');
      const config = save(body);
      status = 'running';
      const controller = stop = new AbortController();
      try {
        const context = config.mode === 'notify' ? null : await browser();
        const bot = new Bot({
          config, stateFile, log, notify: makeNotifier(config.discordWebhook, log),
          checkout: (url, opts) => checkout(context, url, opts),
        });
        log(`Watching ${config.stores.length} store(s) for ${config.targets.length} shoe(s).`);
        bot.run(controller.signal)
          .then(() => log(controller.signal.aborted ? 'Stopped.' : 'Every shoe on your list has been handled. Bot finished.'),
            (err) => log(`Bot crashed: ${err.message}`))
          .finally(() => { status = 'stopped'; stop = null; });
      } catch (err) {
        status = 'stopped'; stop = null;
        throw err;
      }
      return {};
    },

    async stop() {
      if (stop) { status = 'stopping'; stop.abort(); }
      return {};
    },

    async rebuy({ name }) {
      if (status !== 'stopped') throw new Error('Stop the bot first.');
      const state = readJson(stateFile, { purchases: {} });
      delete state.purchases[name];
      fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
      return {};
    },
  };

  const server = http.createServer(async (req, res) => {
    const send = (code, body) => {
      res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    try {
      // This can spend money, so other websites must not be able to drive it:
      // the Host check stops DNS rebinding, the JSON check forces a CORS preflight we never grant.
      const { port } = server.address();
      if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host)) return send(403, { error: 'Forbidden' });

      if (req.method === 'GET' && req.url === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY' });
        return res.end(fs.readFileSync(path.join(__dirname, 'app.html')));
      }
      if (req.method === 'GET' && req.url === '/api/config') return send(200, readJson(configFile, STARTER));
      if (req.method === 'GET' && req.url === '/api/status') {
        return send(200, { status, logs, purchases: readJson(stateFile, { purchases: {} }).purchases });
      }
      const name = req.url.replace(/^\/api\//, '');
      if (req.method !== 'POST' || !Object.hasOwn(actions, name)) return send(404, { error: 'Not found' });
      if (req.headers['content-type'] !== 'application/json') return send(415, { error: 'JSON only' });
      let text = '';
      for await (const chunk of req) text += chunk;
      send(200, await actions[name](JSON.parse(text || '{}')));
    } catch (err) {
      send(400, { error: err.message });
    }
  });
  return server;
}

function openUrl(url) {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]]
    : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 4747;
  const url = `http://localhost:${port}`;
  const server = createApp();
  server.on('error', (err) => {
    if (err.code !== 'EADDRINUSE') throw err;
    console.log(`Already running at ${url}`);
    openUrl(url);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`\nSneaker Bot is open at ${url}\nKeep this window open while you use it.\n`);
    openUrl(url);
  });
}

module.exports = { createApp };
