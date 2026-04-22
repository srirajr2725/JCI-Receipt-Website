# Deployment

## Production Checklist

- Run behind HTTPS. WhatsApp QR and browser clipboard flows should not be exposed over plain HTTP on the public internet.
- Set `NODE_ENV=production`.
- Set `HOST=0.0.0.0` when running in Docker or behind a reverse proxy.
- Set `DATA_DIR` to a persistent volume. The app stores receipt metadata, contacts, and generated SVG files there.
- Use `WHATSAPP_CONNECTOR=baileys` for production QR login and sending.
- Persist `DATA_DIR/wa-auth`; it contains the WhatsApp Linked Devices credentials.
- Back up `DATA_DIR` regularly.
- Restrict network access to trusted admins until stronger multi-user authorization is added.

## Docker

```bash
docker build -t jci-receipt-app .
docker run --env-file .env -p 3000:3000 -v "$PWD/data:/app/data" jci-receipt-app
```

## Reverse Proxy

Proxy HTTPS traffic to `http://127.0.0.1:3000`.

Use these headers:

```nginx
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
```

## Health Check

```bash
curl http://127.0.0.1:3000/healthz
```
