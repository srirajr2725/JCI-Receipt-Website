import { Router } from "express";
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  getReceipts,
  getReceiptById,
  insertReceipt,
  deleteReceipt,
  getContacts,
  upsertContact
} from "./db.js";

import {
  whatsappSession,
  isSessionActive,
  startQrSession,
  logoutSession,
  sessionPayload,
  sendWhatsAppReceipt,
  phoneToJid,
  normalizePhone
} from "./whatsapp.js";

import {
  validateReceipt,
  buildReceiptPayload,
  previewReceiptPayload,
  receiptSvg,
  receiptNumberKey,
  nextReceiptNumber
} from "./services/receipt.js";
import { svgToPdfBuffer } from "./services/pdf.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, "..", "data"));
const receiptDir = path.join(dataDir, "receipts");

fs.mkdir(receiptDir, { recursive: true }).catch(console.error);

const PORT = Number(process.env.PORT || 3000);
const ADMIN_WHATSAPP_NUMBER = process.env.ADMIN_WHATSAPP_NUMBER || "";
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || "").replace(/\/$/, "");

const router = Router();

function requireConnected(req, res, next) {
  if (isSessionActive()) {
    return next();
  }
  whatsappSession.connected = false;
  res.status(401).json({ ok: false, error: "Connect WhatsApp with QR before using the dashboard" });
}

router.get("/healthz", (req, res) => {
  res.json({
    ok: true,
    env: process.env.NODE_ENV || "development",
    uptimeSeconds: Math.round(process.uptime()),
    whatsappConnected: isSessionActive(),
    whatsappStatus: whatsappSession.status,
    dataDir
  });
});

router.get("/api/session", (req, res) => {
  res.json(sessionPayload());
});

router.post("/api/session/qr", async (req, res, next) => {
  try {
    const payload = await startQrSession();
    res.json(payload);
  } catch (error) {
    next(error);
  }
});

router.post("/api/session/logout", async (req, res, next) => {
  try {
    await logoutSession();
    res.json(sessionPayload());
  } catch (error) {
    next(error);
  }
});

router.get("/api/meta", requireConnected, (req, res) => {
  const receipts = getReceipts();
  res.json({
    ok: true,
    nextReceiptNumber: nextReceiptNumber(receipts),
    usedReceiptNumbers: receipts.map((receipt) => ({
      value: String(receipt.receiptNumber || ""),
      key: receiptNumberKey(receipt.receiptNumber)
    })),
    whatsappConfigured: Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID && PUBLIC_BASE_URL),
    adminConfigured: Boolean(ADMIN_WHATSAPP_NUMBER),
    publicBaseUrlConfigured: Boolean(PUBLIC_BASE_URL),
    sessionConnected: whatsappSession.connected,
    whatsappPhone: whatsappSession.phone,
    whatsappMode: whatsappSession.mode
  });
});

router.post("/api/receipts/preview", (req, res) => {
  const svg = receiptSvg(previewReceiptPayload(req.body));
  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.send(svg);
});

router.post("/api/receipts", requireConnected, async (req, res, next) => {
  try {
    const errors = validateReceipt(req.body);
    if (Object.keys(errors).length) {
      return res.status(422).json({ ok: false, errors });
    }

    const receipt = buildReceiptPayload(req.body);
    
    // Check for duplicate invoice number
    const existingReceipts = getReceipts();
    const duplicate = existingReceipts.some((item) => receiptNumberKey(item.receiptNumber) === receiptNumberKey(receipt.receiptNumber));
    if (duplicate) {
      return res.status(409).json({
        ok: false,
        errors: {
          receiptNumber: `Invoice number ${receipt.receiptNumber} already exists`
        }
      });
    }

    // Generate SVG
    const svg = receiptSvg(receipt);
    const svgPath = path.join(receiptDir, `${receipt.id}.svg`);
    await fs.writeFile(svgPath, svg, "utf8");

    // Generate PDF for WhatsApp (universal compatibility)
    const pdfBuffer = await svgToPdfBuffer(svg);
    const pdfPath = path.join(receiptDir, `${receipt.id}.pdf`);
    await fs.writeFile(pdfPath, pdfBuffer);

    // Save to DB
    insertReceipt(receipt);

    // Build list of all recipient phones (deduplicated)
    const rawPhones = Array.isArray(req.body.recipientPhones)
      ? req.body.recipientPhones
      : [req.body.recipientPhone];
    const allRecipientPhones = [...new Set(rawPhones.map(normalizePhone).filter(Boolean))];

    // Upsert contacts for all recipients
    for (const p of allRecipientPhones) {
      upsertContact({
        id: phoneToJid(p),
        name: receipt.recipientName || receipt.payerName,
        phone: p,
        updatedAt: new Date().toISOString()
      });
    }

    const receiptUrl = `${PUBLIC_BASE_URL || `http://localhost:${PORT}`}/receipts/${receipt.id}.pdf`;

    // Send to all recipients in parallel
    const sendJobs = allRecipientPhones.map(phone =>
      sendWhatsAppReceipt(phone, receipt, receiptUrl, pdfBuffer).then(result => ({
        target: "recipient",
        phone,
        ...result
      }))
    );

    // Also send to admin if configured
    if (ADMIN_WHATSAPP_NUMBER) {
      sendJobs.push(
        sendWhatsAppReceipt(ADMIN_WHATSAPP_NUMBER, receipt, receiptUrl, pdfBuffer).then(result => ({
          target: "admin",
          phone: ADMIN_WHATSAPP_NUMBER,
          ...result
        }))
      );
    }

    const sendResults = await Promise.all(sendJobs);

    res.status(201).json({
      ok: true,
      receipt,
      recipients: allRecipientPhones,
      receiptUrl: `/receipts/${receipt.id}.svg`,
      viewUrl: `/view/${receipt.id}`,
      sendResults
    });
  } catch (error) {
    next(error);
  }
});

router.get("/api/receipts", requireConnected, (req, res) => {
  res.json({ ok: true, receipts: getReceipts() });
});

router.get("/api/contacts", requireConnected, (req, res) => {
  res.json({ ok: true, contacts: getContacts() });
});

router.delete("/api/receipts/:id", requireConnected, async (req, res, next) => {
  try {
    const id = req.params.id;
    const deleted = deleteReceipt(id);
    if (!deleted) {
      return res.status(404).json({ ok: false, error: "Receipt not found" });
    }
    
    for (const ext of ["svg", "pdf"]) {
      const filePath = path.join(receiptDir, `${id}.${ext}`);
      if (existsSync(filePath)) await fs.unlink(filePath);
    }

    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.get("/receipts/:id.svg", (req, res) => {
  const id = req.params.id;
  const filePath = path.join(receiptDir, `${id}.svg`);
  if (!existsSync(filePath)) {
    return res.status(404).type("text/plain").send("Receipt not found");
  }
  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.sendFile(filePath);
});

router.get("/receipts/:id.pdf", (req, res) => {
  const id = req.params.id;
  const filePath = path.join(receiptDir, `${id}.pdf`);
  if (!existsSync(filePath)) {
    return res.status(404).type("text/plain").send("Receipt PDF not found");
  }
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.sendFile(filePath);
});

router.get("/view/:id", (req, res) => {
  const id = req.params.id;
  const filePath = path.join(receiptDir, `${id}.svg`);
  if (!existsSync(filePath)) {
    return res.status(404).type("text/plain").send("Receipt not found");
  }

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Receipt</title>
    <link rel="stylesheet" href="/styles.css">
  </head>
  <body class="receipt-view">
    <main class="view-shell">
      <div class="view-actions">
        <a class="button secondary" href="/">New receipt</a>
        <a class="button" href="/receipts/${id}.svg" download>Download image</a>
        <button class="button" onclick="window.print()">Print PDF</button>
      </div>
      <img class="receipt-full" src="/receipts/${id}.svg" alt="Generated receipt">
    </main>
  </body>
</html>`;

  res.type("text/html").send(html);
});

export default router;
