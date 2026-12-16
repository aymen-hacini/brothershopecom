# Brother's Shop: one-page COD store

Arabic (RTL) landing page + checkout for the men's underwear pack (3 offers, sizes M–XXL,
58-wilaya home / stop-desk rates, wilaya → commune selects, live totals).
Each order is validated **on the server** (prices are recomputed there) and sent to:

- **Telegram** (bot @hatrickshopbot), and
- **Google Sheets** (through a small Apps Script web app).

No dependencies: plain Node 18+ (`node server.js`).

## Files
| Path | What |
|---|---|
| `public/index.html`, `styles.css`, `app.js` | The page and the form logic |
| `public/data/wilayas.json` | Wilayas with home/desk rates and their communes |
| `server.js` | Static server + `POST /api/order` (validation, honeypot, rate limit, Telegram, Sheets) |
| `apps-script/Code.gs` | Google Sheets receiver to paste into Apps Script |
| `render.yaml` | Render Blueprint |

Prices: `OFFERS` in `server.js` and `public/app.js`. Shipping rates: `public/data/wilayas.json`
(`"desk": null` = no stop desk in that wilaya; wilayas 50, 54, 56 are not offered).

## Environment variables (never commit them)
| Name | Value |
|---|---|
| `TELEGRAM_BOT_TOKEN` | Bot token from @BotFather |
| `TELEGRAM_CHAT_ID` | Chat id(s) that receive orders, comma separated |
| `GOOGLE_SCRIPT_URL` | Apps Script web app URL (ends in `/exec`) |
| `GOOGLE_SCRIPT_SECRET` | Same text as `SECRET` in `Code.gs` |

## 1. Telegram chat id
1. In Telegram open **@hatrickshopbot** and press **Start** (or send any message).
   To receive orders in a group instead, add the bot to the group and send a message there.
2. Open `https://api.telegram.org/bot<TOKEN>/getUpdates` in a browser.
3. Copy the number at `"chat":{"id": ...}`. Private chats are positive, groups start with `-`.

## 2. Google Sheet
1. Create a Google Sheet → **Extensions → Apps Script**.
2. Replace the code with `apps-script/Code.gs`, change `SECRET` to any long random text, save.
3. **Deploy → New deployment →** type **Web app**, Execute as **Me**, Who has access **Anyone** → Deploy, authorize.
4. Copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).
   Orders go into a sheet tab named `Orders` (created automatically).
   After editing the script later, use **Deploy → Manage deployments → Edit → New version** so the URL stays the same.

## 3. Deploy on Render
1. Open https://dashboard.render.com/blueprint/new?repo=https://github.com/aymen-hacini/brothershopecom
   (or **New → Blueprint** and pick this repo).
2. Fill the 4 environment variables when asked → **Apply**.
3. When it's live, open the `.onrender.com` URL and place a test order.

Free Render services sleep after ~15 minutes without visits; the first visit then takes ~30–50 s.
Use a paid instance (Starter) for ads traffic.

## Local run
```bash
cp .env.example .env   # fill values
node --env-file=.env server.js   # http://localhost:3000
npm test
```
