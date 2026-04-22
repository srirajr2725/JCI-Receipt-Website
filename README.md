# JCI Receipt WhatsApp Tool

A small web app for generating the `JCOM L GOBI 1.0 TABLE` cash receipt after a WhatsApp QR login. The dashboard stays locked until a WhatsApp session is connected.

## Run

```bash
cp .env.example .env
npm start
```

Open `http://localhost:3000`.

## Flow

1. Open the app.
2. Connect WhatsApp from the QR login screen.
3. After connection, the receipt dashboard opens.
4. Enter the recipient WhatsApp contact, payer, amount, period, method, receipt number, and date.
5. Generate the receipt. The app saves the receipt and sends it from the connected WhatsApp session.

## WhatsApp QR Connector

The app uses Baileys for production WhatsApp Web QR login. Auth credentials are stored in `DATA_DIR/wa-auth`, so keep `DATA_DIR` on persistent storage.

```bash
export WHATSAPP_CONNECTOR="baileys"
```

After scanning the QR from WhatsApp Linked Devices, receipts are sent from that connected account as SVG documents.

## Production Notes

- The dashboard APIs are locked until the WhatsApp QR session is connected.
- WhatsApp QR credentials persist in `DATA_DIR/wa-auth`.
- Requests have JSON size limits and basic rate limiting.
- Receipt/contact indexes are written atomically to reduce corruption risk.
- `/healthz` is available for process health checks.
- Generated receipt data lives under `DATA_DIR`.
- See `DEPLOYMENT.md` for Docker and reverse proxy setup.

## URL prefill

Admins can prefill the form with query parameters:

```text
http://localhost:3000/?recipientPhone=+919876543210&payerName=Jc%20Ravi&amount=1500&amountWords=One%20Thousand%20Five%20Hundred&monthYear=2026-04&paymentMethod=Cash&receiptNumber=001&date=2026-04-17
```

Short aliases also work for common fields: `phone`, `name`, `payer`, `method`, `no`, and `receiptNo`.

## WhatsApp Cloud API Fallback

The Cloud API values are retained only for fallback deployments that do not use QR login:

```bash
export WHATSAPP_TOKEN="your_meta_cloud_api_token"
export WHATSAPP_PHONE_NUMBER_ID="your_phone_number_id"
export ADMIN_WHATSAPP_NUMBER="+919876543210"
export PUBLIC_BASE_URL="https://your-public-domain.example"
npm start
```

`PUBLIC_BASE_URL` must be reachable by WhatsApp because the app sends the generated receipt image by public link. For local testing, expose the app with a tunnel and use that HTTPS URL.

## Output

Generated receipt SVG images are saved in `data/receipts`. The receipt view also has a `Print PDF` button for browser PDF export.
