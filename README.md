# Sneaker bot

Watches Shopify sneaker stores and gets you to checkout (or all the way through it) the moment your size is live.

## Setup

Run it on your own computer, since it opens a real browser window. Needs Node 20+.

```sh
npm install
npx playwright install chromium
cp config.example.json config.json   # then edit it
npm run check                        # do the stores work? is anything in stock?
npm run login                        # sign in to Shop Pay, save address and card
npm start
```

To sign in to a particular store: `npm run login -- https://store.example`.

## Config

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
