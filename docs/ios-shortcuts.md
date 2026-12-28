# iOS Shortcuts setup for Telexpense

Replace `https://<your-app>.up.railway.app` with your Railway domain and `<YOUR_API_KEY>` with the `API_KEY` variable set on Railway.

Every Shortcut transaction also sends a confirmation (with **Edit** / **Undo** buttons and budget warnings) to your Telegram chat if `TELEGRAM_BOT_TOKEN` is configured. Set `"notify": false` in the JSON body to silence it for a specific shortcut.

---

## 1. Automatic Apple Pay Wallet logging

Logs every Apple Pay tap automatically under `Uncategorised` (so it never fails on unknown merchants) and pings Telegram so you can recategorise it later in the PWA.

1. Open the **Shortcuts** app -> **Automation** tab -> tap **+**.
2. Choose **Transaction**.
3. Pick the cards you want to track (or **Select All**), set **Run Immediately**, and tap **Next** -> **New Blank Automation**.
4. Add **Get Contents of URL**:
   - **URL:** `https://<your-app>.up.railway.app/api/shortcuts/transactions`
   - **Method:** `POST`
   - **Headers:**
     - `X-API-Key`: `<YOUR_API_KEY>`
     - `Content-Type`: `application/json`
   - **Request Body:** `JSON`
     - `amount` (Text): `Shortcut Input -> Amount`
     - `merchant` (Text): `Shortcut Input -> Merchant`
     - `card` (Text): `Shortcut Input -> Card or Pass`

The server strips currency prefixes like `$` or `S$`, converts to negative SGD cents, matches your card name to an active account (or falls back to your last-used account), logs it under `Uncategorised`, and sends a Telegram confirmation.

---

## 2. Quick log shortcut (Action Button / Lock Screen / Back Tap)

Lets you type a quick line like `4.20 eat out @dbs` or `/income 5000 salary` from anywhere on iOS.

1. Create a new Shortcut named **Log Expense**.
2. Add **Ask for Input**:
   - **Input Type:** `Text`
   - **Prompt:** `Amount and item (e.g. 4.20 eat out @dbs)`
3. Add **Get Contents of URL**:
   - **URL:** `https://<your-app>.up.railway.app/api/shortcuts/transactions`
   - **Method:** `POST`
   - **Headers:**
     - `X-API-Key`: `<YOUR_API_KEY>`
     - `Content-Type`: `application/json`
   - **Request Body:** `JSON`
     - `text` (Text): `Provided Input`
4. Add **Get Dictionary Value**:
   - **Key:** `summary`
   - **Dictionary:** `Contents of URL`
5. Add **Show Notification** -> `Dictionary Value`.

---

## 3. Fetching live accounts and categories

If you build an interactive Shortcut with native **Choose from List** pickers, call:

- `GET https://<your-app>.up.railway.app/api/shortcuts/options`
- Header: `X-API-Key: <YOUR_API_KEY>`

It returns active `accounts` and `categories` (with `subcategories`).
