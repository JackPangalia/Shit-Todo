# Sneaker bot

Watches Shopify sneaker stores and gets you to checkout (or all the way through it) the moment your size is live.

## Start it

It runs on your own computer, because it uses your signed-in browser and saved card.

1. Install [Node.js](https://nodejs.org/en/download) (version 20 or newer).
2. Download this project (green **Code** button, **Download ZIP**) and unzip it.
3. Double-click **Start Sneaker Bot.command** on a Mac or **Start Sneaker Bot.bat** on Windows.
   A Mac may block it the first time: go to System Settings > Privacy & Security and choose **Open Anyway**.
4. Your browser opens the control panel at http://localhost:4747. Add your shoes, sign in to Shop Pay, press **Start**.

Keep the computer awake and the window open while it's watching.

Prefer a terminal? `npm install`, `npx playwright install chromium`, then `npm run app`, or edit `config.json` and use `npm run check`, `npm run login` and `npm start`.

## Config

The control panel saves these to `config.json`.

| Field | Meaning |
| --- | --- |
| `mode` | `notify`: alert only. `cart`: open checkout, you press Pay. `buy`: presses Pay for you. **Spends real money.** |
| `pollMs` | Time between checks per store, minimum 1000 |
| `discordWebhook` | Optional; sends alerts to your phone through Discord |
| `stores` | Shopify store URLs |
| `keywords` / `exclude` | Title must contain every keyword and no excluded word |
| `sizes` | In order of preference |
| `maxPrice` | Highest shoe price, in the store's currency |
| `maxTotal` | Highest total with tax and shipping; required for `buy` |

## Safeguards

- One pair per target. `state.json` remembers purchases across restarts; delete an entry to buy that target again.
- It won't press Pay if it can't read the total, or the total is over `maxTotal`.
- If it pressed Pay but saw no confirmation, it won't retry. Check the browser and your email.
- Card details are never in this project. They live with Shop Pay. `.browser-profile/` holds your signed-in session, so keep it private.

## Limits

- Shopify only. Nike SNKRS, Adidas Confirmed, Foot Locker and raffles aren't supported.
- It doesn't solve CAPTCHAs, skip queues, rotate proxies or use multiple accounts. On a CAPTCHA it alerts you and leaves the tab open.
- Many stores prohibit bots in their terms and may cancel orders.
- It sees the 250 products in the store's public feed, which can lag the site by a few seconds.
