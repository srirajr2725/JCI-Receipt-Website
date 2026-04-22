import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState
} from "@whiskeysockets/baileys";
import pino from "pino";
import QRCode from "qrcode";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, "..", "data"));
const waAuthDir = path.join(dataDir, "wa-auth");

const WHATSAPP_CONNECTOR = process.env.WHATSAPP_CONNECTOR || "baileys";
const SESSION_TTL_MS = Number(process.env.SESSION_TTL_MS || 8 * 60 * 60 * 1000);
const QR_TTL_MS = Number(process.env.QR_TTL_MS || 2 * 60 * 1000);
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN || "";
const WHATSAPP_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID || "";
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || "").replace(/\/$/, "");

export const whatsappSession = {
  connected: false,
  phone: "",
  qrSvg: "",
  qrCreatedAt: "",
  connectedAt: "",
  mode: WHATSAPP_CONNECTOR,
  status: "starting",
  lastError: ""
};

const waLogger = pino({ level: process.env.WHATSAPP_LOG_LEVEL || "silent" });
let waSocket = null;
let waStarting = null;

export function isSessionActive() {
  if (!whatsappSession.connected) return false;
  if (!whatsappSession.connectedAt) return false;
  if (SESSION_TTL_MS <= 0) return true;
  return Date.now() - new Date(whatsappSession.connectedAt).getTime() < SESSION_TTL_MS;
}

export function normalizePhone(input = "") {
  let cleaned = String(input).trim().replace(/[^\d+]/g, "");
  // If exactly 10 digits (Indian mobile), prepend +91
  if (/^\d{10}$/.test(cleaned)) {
    cleaned = "+91" + cleaned;
  }
  // If 12 digits starting with 91 (no +), prepend +
  if (/^91\d{10}$/.test(cleaned)) {
    cleaned = "+" + cleaned;
  }
  return cleaned;
}

export function phoneToJid(phone = "") {
  return `${normalizePhone(phone).replace(/^\+/, "")}@s.whatsapp.net`;
}

export async function startWhatsAppConnector() {
  if (WHATSAPP_CONNECTOR !== "baileys") {
    whatsappSession.status = "error";
    whatsappSession.lastError = `Unsupported WHATSAPP_CONNECTOR "${WHATSAPP_CONNECTOR}". Use "baileys".`;
    return;
  }

  if (waSocket || waStarting) return waStarting;

  waStarting = (async () => {
    whatsappSession.status = "starting";
    whatsappSession.lastError = "";

    await fs.mkdir(waAuthDir, { recursive: true });

    const { state, saveCreds } = await useMultiFileAuthState(waAuthDir);
    const { version } = await fetchLatestBaileysVersion();

    waSocket = makeWASocket({
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, waLogger)
      },
      browser: Browsers.appropriate("JCI Receipt"),
      logger: waLogger,
      markOnlineOnConnect: false,
      printQRInTerminal: false,
      syncFullHistory: false,
      version
    });

    waSocket.ev.on("creds.update", saveCreds);
    waSocket.ev.on("connection.update", async (update) => {
      if (update.qr) {
        whatsappSession.connected = false;
        whatsappSession.phone = "";
        whatsappSession.qrSvg = await QRCode.toString(update.qr, {
          type: "svg",
          margin: 1,
          width: 290
        });
        whatsappSession.qrCreatedAt = new Date().toISOString();
        whatsappSession.status = "qr";
        whatsappSession.connectedAt = "";
      }

      if (update.connection === "open") {
        whatsappSession.connected = true;
        whatsappSession.phone = normalizePhone(waSocket.user?.id?.split(":")[0] || "");
        whatsappSession.connectedAt = new Date().toISOString();
        whatsappSession.qrSvg = "";
        whatsappSession.qrCreatedAt = "";
        whatsappSession.status = "connected";
        whatsappSession.lastError = "";
      }

      if (update.connection === "close") {
        const statusCode = update.lastDisconnect?.error?.output?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;
        whatsappSession.connected = false;
        whatsappSession.connectedAt = "";
        whatsappSession.status = loggedOut ? "logged_out" : "disconnected";
        whatsappSession.lastError = update.lastDisconnect?.error?.message || "";
        waSocket = null;
        waStarting = null;

        if (!loggedOut) {
          setTimeout(() => {
            startWhatsAppConnector().catch((error) => {
              whatsappSession.status = "error";
              whatsappSession.lastError = error.message;
              console.error(error);
            });
          }, 3000).unref();
        }
      }
    });
  })().catch((error) => {
    waSocket = null;
    whatsappSession.status = "error";
    whatsappSession.lastError = error.message;
    throw error;
  }).finally(() => {
    waStarting = null;
  });

  return waStarting;
}

export async function sendWhatsAppReceipt(to, receipt, receiptUrl, fileBuffer) {
  if (isSessionActive() && whatsappSession.mode === "baileys" && waSocket) {
    const targetJid = phoneToJid(to);
    const [whatsAppContact] = await waSocket.onWhatsApp(targetJid);
    if (!whatsAppContact?.exists) {
      return {
        ok: false,
        via: whatsappSession.mode,
        targetJid,
        result: {
          message: "Recipient is not available on WhatsApp for this connected account"
        }
      };
    }

    const result = await waSocket.sendMessage(targetJid, {
      document: fileBuffer,
      fileName: `invoice-${receipt.receiptNumber}.pdf`,
      mimetype: "application/pdf",
      caption: `Invoice ${receipt.receiptNumber} - Rs. ${receipt.amount} - ${receipt.monthYear}`
    });

    return {
      ok: true,
      via: whatsappSession.mode,
      targetJid,
      result
    };
  }

  if (!WHATSAPP_TOKEN || !WHATSAPP_PHONE_NUMBER_ID) {
    return {
      ok: false,
      skipped: true,
      reason: "WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID are not configured"
    };
  }

  if (!PUBLIC_BASE_URL) {
    return {
      ok: false,
      skipped: true,
      reason: "PUBLIC_BASE_URL is required so WhatsApp can fetch the receipt image"
    };
  }

  const response = await fetch(`https://graph.facebook.com/v20.0/${WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${WHATSAPP_TOKEN}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "document",
      document: {
        link: receiptUrl,
        filename: `invoice-${receipt.receiptNumber}.pdf`,
        caption: `Invoice ${receipt.receiptNumber} - Rs. ${receipt.amount} - ${receipt.monthYear}`
      }
    })
  });

  const result = await response.json().catch(() => ({}));
  return {
    ok: response.ok,
    status: response.status,
    result
  };
}

export async function logoutSession() {
  if (waSocket) {
    await waSocket.logout().catch(() => {});
    waSocket = null;
  }
  await fs.rm(waAuthDir, { force: true, recursive: true });
  await fs.mkdir(waAuthDir, { recursive: true });
  whatsappSession.connected = false;
  whatsappSession.phone = "";
  whatsappSession.connectedAt = "";
  whatsappSession.qrSvg = "";
  whatsappSession.qrCreatedAt = "";
  whatsappSession.status = "logged_out";
  whatsappSession.lastError = "";
}

export function sessionPayload() {
  const active = isSessionActive();
  return {
    ok: true,
    connected: active,
    phone: active ? whatsappSession.phone : "",
    mode: whatsappSession.mode,
    qrSvg: active ? "" : whatsappSession.qrSvg,
    qrCreatedAt: whatsappSession.qrCreatedAt,
    connectedAt: active ? whatsappSession.connectedAt : "",
    expiresAt: active && SESSION_TTL_MS > 0 ? new Date(new Date(whatsappSession.connectedAt).getTime() + SESSION_TTL_MS).toISOString() : "",
    status: active ? "connected" : whatsappSession.status,
    lastError: whatsappSession.lastError
  };
}

export async function startQrSession() {
  const qrExpired = !whatsappSession.qrCreatedAt || Date.now() - new Date(whatsappSession.qrCreatedAt).getTime() > QR_TTL_MS;
  if (!isSessionActive() && qrExpired) {
    whatsappSession.qrSvg = "";
    whatsappSession.qrCreatedAt = "";
    whatsappSession.status = "starting";
    await startWhatsAppConnector();
  }
  return sessionPayload();
}
