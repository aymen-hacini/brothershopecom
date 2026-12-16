# Brother's Shop: one-page COD store

Arabic (RTL) landing page + checkout for the men's underwear pack (3 offers, sizes M–XXL,
58-wilaya home / stop-desk rates, wilaya → commune selects, live totals).
Each order is validated **on the server** (prices are recomputed there) and sent to:

- **Telegram** (bot @hatrickshopbot), and
- **Google Sheets** (through a small Apps Script web app).

Hosted on **Netlify**: `public/` is the static site and `netlify/functions/order.mjs` handles `POST /api/order`.
No dependencies. `server.js` is only for running it on your own computer.

## Files
| Path | What |
|---|---|
| `public/index.html`, `styles.css`, `app.js` | The page and the form logic |
| `public/data/wilayas.json` | Wilayas with home/desk rates and their communes |
| `lib/order.js` | Order logic: validation, honeypot, prices, Telegram, Sheets |
| `netlify/functions/order.mjs` | Netlify Function for `POST /api/order` |
| `netlify.toml` | Netlify settings |
| `server.js` | Local dev server (same logic) |
| `apps-script/Code.gs` | Google Sheets receiver to paste into Apps Script |

Prices: `OFFERS` in `lib/order.js` and `public/app.js`. Shipping rates: `public/data/wilayas.json`
(`"desk": null` = no stop desk in that wilaya; wilayas 50, 54, 56 are not offered).

## Environment variables (never commit them)
| Name | Value |
|---|---|
| `TELEGRAM_BOT_TOKEN` | Bot token from @BotFather |
| `TELEGRAM_CHAT_ID` | Chat id(s) that receive orders, comma separated |
| `GOOGLE_SCRIPT_URL` | Apps Script web app URL (ends in `/exec`) |
| `GOOGLE_SCRIPT_SECRET` | Same text as `SECRET` in `Code.gs` |
| `META_PIXEL_ID` | Meta Pixel / dataset id (browser pixel + Conversions API) |
| `META_CAPI_TOKEN` | Conversions API access token (server-side Purchase) |
| `META_TEST_EVENT_CODE` | Optional: code from Events Manager → Test events, to see server events there |

## 1. Telegram chat id
1. In Telegram open **@hatrickshopbot** and press **Start** (or send any message).
   To receive orders in a group instead, add the bot to the group and send a message there.
2. Open `https://api.telegram.org/bot<TOKEN>/getUpdates` in a browser.
3. Copy the number at `"chat":{"id": ...}`. Private chats are positive, groups start with `-`.

## 2. Google Sheet (orders + ZR Express / DHD batch sending)
1. Create a Google Sheet → **Extensions → Apps Script**.
2. Replace the code with `apps-script/Code.gs`. Change `PUT_YOUR_OWN_SECRET_HERE` to a password you invent and use
   the same text for `GOOGLE_SCRIPT_SECRET` in Netlify. Don't commit your real secret to this repo.
3. Pick the function **setup** at the top and press **Run** (allow the permissions). It builds the tabs:
   - **الطلبات**: all orders, with dropdowns for confirmation status, carrier and delivery status (coloured),
     a ✔ checkbox per row, tracking number, notes.
   - **الملخص**: live counts (per status, per carrier) and sales totals.
   - **ZR Express** and **DHD**: every parcel sent to that carrier, with its tracking number.
   An old `Orders` tab is moved into الطلبات and hidden.
4. **Deploy → New deployment** (first time) or **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**
   (after edits, so the URL stays the same). Type **Web app**, Execute as **Me**, Who has access **Anyone**.
   Copy the Web app URL (`…/exec`) into `GOOGLE_SCRIPT_URL`.
5. Reload the sheet. A menu **🚚 Brother's Shop** appears:
   - **🔑 مفاتيح ZR Express**: paste the key JSON from the ZR Express dashboard (`tenantId` + `secretKey`, new api.zrexpress.app API).
   - **🔑 مفتاح DHD**: API token from your DHD account (platform.dhd-dz.com, Ecotrack).
   - **📤 إرسال الطلبات المؤكدة**: sends every order marked *تم التأكيد* with no tracking number yet to the carrier
     chosen in its row (default ZR Express), writes the tracking number back and logs it in the carrier tab.
   - **📤 إرسال الطلبات المحددة ✔**: same, only for the rows you ticked.
   Keys are stored in the script's private properties, not in the sheet.

## 3. Deploy on Netlify
1. Go to https://app.netlify.com/start, choose **Import from Git → GitHub**, and pick `aymen-hacini/brothershopecom`.
2. Leave the build settings as they are (they come from `netlify.toml`).
3. Before deploying, under **Environment variables** add the 4 variables above
   (or later in **Site configuration → Environment variables**, then **Deploys → Trigger deploy**).
4. Click **Deploy**. Open the `.netlify.app` URL and place a test order.
   Every push to `main` redeploys automatically. Change the site name or add a domain in **Domain management**.

## Local run
```bash
cp .env.example .env   # fill values
node --env-file=.env server.js   # http://localhost:3000  (or: npx netlify dev)
npm test
```
