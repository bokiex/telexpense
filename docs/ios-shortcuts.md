# iOS Shortcuts for Telexpense

| Shortcut | When it runs | What it saves |
| --- | --- | --- |
| **Telexpense Apple Pay** | A Wallet **Transaction** personal automation for a selected card | An SGD expense using the amount and merchant Wallet provides |
| **Telexpense bank email** | An Apple Mail **Email** personal automation for one bank's purchase alerts | An SGD expense if exactly one purchase matches your bank's email format |
| **Telexpense receipt** | Share one receipt image from Photos, or run the shortcut to take a photo | An SGD expense after you review and confirm the AI's draft |

Use the updated Telexpense app. It validates the `accountKey` sent by these shortcuts against your active accounts rather than falling back to the wrong one. No database migration is needed. To look up account keys, use the [options endpoint](#fetch-accounts-and-categories).

Telexpense records Wallet and email purchases on the day the automation runs in Singapore. The receipt shortcut uses the date you confirm. New expenses start in **Uncategorised**. If you configured Telegram, successful saves also send an **Edit** / **Undo** confirmation.

**Avoid double entries.** Use only one automatic source for the same purchases. For example, use Wallet for one card and bank email for a different card, or filter bank emails to purchases Wallet doesn't report. Before adding a receipt or retrying a failed request, check History. The shortcuts do not match duplicate transactions across sources or retries.

## Build and import the shortcuts

The editable sources are in [`shortcuts/`](../shortcuts). On a Mac, install [Cherri 3.0.1](https://github.com/electrikmilk/cherri/releases/tag/v3.0.1) and run this from the repository root:

```sh
mkdir -p /tmp/telexpense-shortcuts
for name in apple-pay bank-email receipt; do
  cherri "shortcuts/$name.cherri" --share=anyone \
    --output="/tmp/telexpense-shortcuts/$name.shortcut" || break
done
```

Cherri uses Apple's `shortcuts sign` on macOS. If you already have the unsigned `.shortcut` files, you can sign them on a Mac without Cherri:

```sh
mkdir -p signed
for file in unsigned/*.shortcut; do
  shortcuts sign -m anyone -i "$file" -o "signed/${file##*/}" || break
done
```

AirDrop the signed `.shortcut` files to your iPhone and open them in Shortcuts. Enter your Telexpense HTTPS URL (no trailing slash) and your `API_KEY` when prompted. Enter the account key for Apple Pay and bank email. To cover another card, import a separate copy and give it a distinct name and account key. Never share a shortcut after adding your API key. You can also [build the actions on the iPhone](#build-on-iphone-without-a-mac).

The Wallet and Mail templates target iOS 18 or later. The imported shortcuts contain the actions, not the personal automations. Create the triggers on the iPhone as follows.

## Apple Pay automation

1. In **Shortcuts → Automation → +**, choose **Transaction** and pick one Wallet card. Use the card that matches the account key in **Telexpense Apple Pay**.
2. Choose **Run Immediately**, then **New Blank Automation**.
3. Add a **Dictionary** with `amount` set to the Wallet **Shortcut Input → Amount** and `merchant` set to **Shortcut Input → Merchant**. Use the magic variables, not typed placeholders.
4. Add **Run Shortcut**, choose **Telexpense Apple Pay** and pass that dictionary as its input.
5. Test with a supported in-person SGD tap. Check the amount, merchant and account in History before adding other cards. This trigger only sees purchases Wallet exposes to the automation; do not rely on it for online Apple Pay or taps on another device. If Wallet does not provide an amount, the shortcut skips the save. Only enable it for SGD purchases when the Wallet input doesn't specify a currency.

## Apple Mail automation

Use the **Email** trigger for a bank account set up in Apple Mail. Shortcuts cannot read arbitrary app notification banners. Set **Sender**, **Subject Contains** and the receiving Mail account so the trigger catches only that card's successful purchase alerts. Don't use broad filters that catch refunds, declined purchases, card payments or monthly statements.

1. Find a sample of the email body as Shortcuts sees it. The bank email shortcut needs a regular expression specific to that bank's purchase wording. It must capture the full `SGD` or `S$` amount as group 1 and the merchant as group 2. The initial `(?!)` pattern doesn't match anything.
2. For a sample body line `Purchase approved: SGD 12.34 at EXAMPLE CAFE`, the pattern would be:

   ```regex
   (?m)^Purchase approved: ((?:SGD |S\$)[0-9,]+\.[0-9]{2}) at ([^\r\n]+)\r?$
   ```

   Adapt the words and spacing to your bank. Validate with an approved SGD purchase, a non-SGD purchase and a refund or decline; only the first should match. Update the pattern in the shortcut's first **Text** action if the bank changes its format.
3. Create the **Email** automation. Use **Run After Confirmation** for your first test. Pass the message body from the automation's **Shortcut Input** into **Run Shortcut → Telexpense bank email**. If the input is a Mail message, select its body/content in the variable picker instead of passing its subject. If your iOS setup doesn't expose the body, the automation can't extract the fields. To test the parser anyway, create a temporary shortcut with a **Text** action containing the email body and pass that into **Run Shortcut → Telexpense bank email**.
4. Verify the amount and card in History, then switch to **Run Immediately** if iOS offers it for this trigger. Zero or multiple matches stop without a save. Only the amount, merchant and account key go to Telexpense, not the full message.

## Receipt photo or screenshot

This needs iOS 26 or later with Apple Intelligence enabled on a supported iPhone. In Photos, open one receipt photo or screenshot and choose **Share → Telexpense receipt**. To take a photo, run **Telexpense receipt** directly.

The shortcut extracts text from the image and passes it to the **On-Device** model in **Use Model**. It asks for the paid total, merchant, date and currency, then lets you correct the amount, merchant and date. Select the account that paid and check the confirmation before tapping **OK**. Cancel if the purchase is already in History, the currency isn't SGD, or the receipt is too unclear to verify. A bare `$` sign is not proof of SGD. The shortcut does not upload the image or OCR text. It sends the confirmed transaction fields to Telexpense.

## Build on iPhone without a Mac

These are the equivalent actions if you don't have signed files. Any **Get Contents of URL** action below must send your `X-API-Key` header. For a transaction POST, set **Request Body → JSON** and use text fields. Read `summary` with **Get Dictionary Value** and show it only if present; otherwise check the response's `error` or look in History.

- **Apple Pay:** Create the **Transaction** automation directly. Instead of making a dictionary and calling a shortcut, add **Get Contents of URL**, `POST /api/shortcuts/transactions`, with the Wallet amount as `amount`, the Wallet merchant as `merchant` and the card's Telexpense account key as `accountKey`.
- **Bank email:** In the filtered **Email** automation, add **Match Text** with your purchase pattern and the message body. Use **Count** and stop unless there is exactly one match. Use **Get Group from Matched Text** twice, for groups 1 and 2. Require group 1 to contain a positive SGD amount with an explicit `SGD` or `S$` prefix, and require a non-empty merchant. POST the two fields as `amount` and `merchant`, with the bank account's `accountKey`.
- **Receipt:** Create a shortcut that accepts **Images** in the share sheet. If there is no input, use **Take Photo**. Use **Extract Text from Image**, then **Use Model → On-Device** with the OCR text and [the extraction prompt](../shortcuts/receipt.cherri). Set the model's output to **Dictionary**. Stop if `kind` isn't `purchase` or `currency` is neither `SGD` nor `UNKNOWN`. Use **Get Dictionary Value** and three **Ask for Input** actions to check `amount`, `merchant` and `date`. Add **Choose from List** with your account keys, then **Show Alert** with **Show Cancel Button** on and all the proposed fields in the message. Only after that alert, POST `amount`, `merchant`, `occurredOn` (the checked date in `YYYY-MM-DD`) and `accountKey` to `/api/shortcuts/transactions`.

## Fetch accounts and categories

```sh
curl -fsS "$TELEXPENSE_URL/api/shortcuts/options" \
  -H "X-API-Key: $TELEXPENSE_API_KEY"
```

Use the `key` field in `accounts`, not the account's display name or numerical ID. The response also lists active categories and their subcategories. Enter your API key privately and keep it out of shared shortcuts and issue reports.

## Keep the quick log shortcut

For a typed entry from the Action Button, Lock Screen or Back Tap, create **Log Expense** with **Ask for Input** set to **Text**, then `POST /api/shortcuts/transactions` with your key and the JSON field `text` set to **Provided Input**. Enter something like `4.20 eat out @dbs` or `/income 5000 salary`. Read `summary` from the response for the notification. To suppress a Telegram confirmation on a request, set the JSON boolean `notify` to `false`.
