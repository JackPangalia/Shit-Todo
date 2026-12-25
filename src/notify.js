function makeNotifier(webhook, log = (m) => console.log(`\x07[${new Date().toLocaleTimeString()}] ${m}`)) {
  return (message) => {
    log(message);
    if (!webhook) return;
    // Not awaited: an alert must never delay checkout.
    fetch(webhook, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: message }), signal: AbortSignal.timeout(5000),
    }).then((r) => { if (!r.ok) log(`Discord alert failed: HTTP ${r.status}`); },
      (e) => log(`Discord alert failed: ${e.message}`));
  };
}

module.exports = { makeNotifier };
