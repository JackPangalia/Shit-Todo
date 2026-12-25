const path = require('node:path');

const PROFILE = path.join(__dirname, '..', '.browser-profile');
const PAY = /^\s*(pay now|complete order|place order|pay\s+\D{0,4}[\d.,]+)\s*$/i;
const SOLD_OUT = /\b(sold out|out of stock|no longer available|inventory issues)\b/i;
const CONFIRMED = /\b(order (is )?confirmed|thank you for your (order|purchase)|your order has been placed)\b/i;
const CAPTCHA = 'iframe[src*="captcha"], iframe[src*="challenges.cloudflare.com"]';

async function openBrowser({ headless = false, profile = PROFILE } = {}) {
  const { chromium } = require('playwright');
  return chromium.launchPersistentContext(profile, { headless, viewport: null });
}

function parseMoney(text) {
  const decimal = text.match(/[.,](\d{2})$/);
  const whole = (decimal ? text.slice(0, -3) : text).replace(/\D/g, '');
  return Number(`${whole}.${decimal ? decimal[1] : '00'}`);
}

// Order total from the visible page text. Null if absent; the highest if there are several.
function readTotal(text) {
  const totals = [...text.matchAll(/^[ \t]*total\s*:?\s*(?:[A-Z]{3}\s*)?[^\d\sA-Za-z]{0,3}\s*(\d[\d.,]*)/gim)]
    .map((m) => parseMoney(m[1].replace(/[.,]$/, '')));
  return totals.length ? Math.max(...totals) : null;
}

async function captchaVisible(page) {
  for (const frame of await page.locator(CAPTCHA).all()) {
    const box = await frame.isVisible() && await frame.boundingBox();
    if (box && box.width > 200 && box.height > 50) return true;
  }
  return false;
}

/**
 * Open checkout and, in buy mode, press Pay.
 * Returns { status, detail }: cart | bought | unconfirmed | soldout | handoff.
 * The tab stays open whenever a person may need to finish.
 */
async function checkout(context, url, { buy, maxTotal, onBeforePay = () => {}, timeoutMs = 120000, confirmMs = 60000 }) {
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.bringToFront();
  if (!buy) return { status: 'cart', detail: 'checkout is open, finish it in the browser' };

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      // CAPTCHAs are for the human. A queue page simply keeps us in this loop until it's our turn.
      if (await captchaVisible(page)) return { status: 'handoff', detail: 'CAPTCHA: solve it and finish in the browser' };

      const text = await page.locator('body').innerText({ timeout: 2000 });
      const pay = page.getByRole('button', { name: PAY }).filter({ visible: true }).first();
      if (await pay.count() && await pay.isEnabled({ timeout: 1000 })) {
        const total = readTotal(text);
        if (total !== null) {
          if (total > maxTotal) return { status: 'handoff', detail: `total ${total} is over maxTotal ${maxTotal}` };
          onBeforePay();
          return await pressPay(page, pay, total, confirmMs);
        }
      } else if (SOLD_OUT.test(text)) {
        await page.close();
        return { status: 'soldout', detail: 'sold out before checkout' };
      }
    } catch (err) {
      if (page.isClosed()) return { status: 'handoff', detail: 'checkout tab was closed' };
      if (!/timeout|navigat|context was destroyed|detached/i.test(err.message)) throw err;
    }
    await page.waitForTimeout(100).catch(() => {});
  }
  return { status: 'handoff', detail: 'could not find both a Pay button and a total; finish in the browser' };
}

// Past this point the order may exist, so every failure is "unconfirmed", never "retry".
async function pressPay(page, pay, total, confirmMs) {
  try {
    await pay.click({ timeout: 5000 });
    const deadline = Date.now() + confirmMs;
    while (Date.now() < deadline) {
      const text = await page.locator('body').innerText({ timeout: 2000 }).catch(() => '');
      if (/\/thank[-_]you\b/.test(page.url()) || CONFIRMED.test(text)) return { status: 'bought', detail: `total ${total}` };
      await page.waitForTimeout(250);
    }
  } catch { /* fall through */ }
  return { status: 'unconfirmed', detail: 'pressed Pay but saw no confirmation; check the browser and your email' };
}

module.exports = { openBrowser, checkout, readTotal };
