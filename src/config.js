const fs = require('node:fs');

const MODES = ['notify', 'cart', 'buy'];
const MIN_POLL_MS = 1000;

function validate(raw) {
  const errors = [];
  const config = { mode: 'cart', pollMs: 2500, discordWebhook: '', ...raw };

  if (!MODES.includes(config.mode)) errors.push(`mode must be one of: ${MODES.join(', ')}`);
  if (!(config.pollMs >= MIN_POLL_MS)) errors.push(`pollMs must be at least ${MIN_POLL_MS} (faster just gets you blocked)`);

  if (!Array.isArray(config.stores) || !config.stores.length) errors.push('stores must list at least one URL');
  else {
    config.stores = config.stores.map((s) => {
      try { return new URL(s).origin; } catch { errors.push(`invalid store URL: ${s}`); return s; }
    });
    config.stores = [...new Set(config.stores)];
  }

  if (!Array.isArray(config.targets) || !config.targets.length) errors.push('targets must list at least one shoe');
  else {
    const names = new Set();
    config.targets = config.targets.map((t, i) => {
      const label = t.name || `targets[${i}]`;
      if (!t.name) errors.push(`${label}: name is required`);
      if (names.has(t.name)) errors.push(`${label}: duplicate name`);
      names.add(t.name);
      if (!t.keywords?.length) errors.push(`${label}: keywords is required`);
      if (!t.sizes?.length) errors.push(`${label}: sizes is required`);
      if (!(t.maxPrice > 0)) errors.push(`${label}: maxPrice is required`);
      if (config.mode === 'buy' && !(t.maxTotal > 0)) errors.push(`${label}: maxTotal is required in buy mode`);
      return { exclude: [], ...t };
    });
  }

  if (errors.length) throw new Error(`Bad config:\n  - ${errors.join('\n  - ')}`);
  return config;
}

function load(file) {
  if (!fs.existsSync(file)) throw new Error(`No ${file}. Copy config.example.json to config.json and edit it.`);
  return validate(JSON.parse(fs.readFileSync(file, 'utf8')));
}

module.exports = { load, validate };
