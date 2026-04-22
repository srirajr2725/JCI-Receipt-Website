import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalizePhone } from "../whatsapp.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const logoPath = path.resolve(__dirname, "..", "assets", "logo.svg");
let logoBase64 = "";

try {
  if (fs.existsSync(logoPath)) {
    const logoBuffer = fs.readFileSync(logoPath);
    logoBase64 = `data:image/svg+xml;base64,${logoBuffer.toString("base64")}`;
  }
} catch (error) {
  console.error("Failed to read logo image:", error);
}

const fieldLabels = {
  recipientPhone: "Recipient phone number",
  payerName: "Payer name",
  amount: "Amount",
  amountWords: "Amount in words",
  monthYear: "Month and year",
  paymentMethod: "Payment method",
  receiptNumber: "Invoice number",
  date: "Date"
};

export function sanitize(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => {
    const escapes = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&#39;"
    };
    return escapes[char];
  });
}

export function normalizePayerName(value = "") {
  const trimmed = String(value).trim();
  if (!trimmed) return "";
  return /^jc\b/i.test(trimmed) ? trimmed : `Jc ${trimmed}`;
}

export function receiptNumberKey(value = "") {
  const trimmed = String(value).trim();
  return /^\d+$/.test(trimmed) ? String(Number(trimmed)) : trimmed.toLowerCase();
}

export function formatDisplayDate(value = "") {
  if (!value) return "";
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  }).format(parsed);
}

export function formatMonthYear(value = "") {
  if (!value) return "";
  const parsed = new Date(`${value}-01T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric"
  }).format(parsed);
}

export function validateReceipt(data) {
  const required = [
    "recipientPhone",
    "payerName",
    "amount",
    "amountWords",
    "monthYear",
    "paymentMethod",
    "receiptNumber",
    "date"
  ];
  const errors = {};

  for (const field of required) {
    if (!String(data[field] || "").trim()) errors[field] = `${fieldLabels[field]} is required`;
  }

  const amount = Number(data.amount);
  if (data.amount && (!Number.isFinite(amount) || amount <= 0)) {
    errors.amount = "Amount must be greater than zero";
  }

  const method = String(data.paymentMethod || "").trim();
  if (method && !["Cash", "GPay"].includes(method)) {
    errors.paymentMethod = "Payment method must be Cash or GPay";
  }

  const phone = normalizePhone(data.recipientPhone);
  const digitsOnly = phone.replace(/^\+/, "");
  if (phone && !/^\d{10,15}$/.test(digitsOnly)) {
    errors.recipientPhone = "Enter a valid WhatsApp number (10-15 digits)";
  }

  return errors;
}

export function buildReceiptPayload(input) {
  return {
    id: input.id || randomUUID(),
    recipientPhone: normalizePhone(input.recipientPhone),
    recipientName: String(input.recipientName || "").trim(),
    payerName: normalizePayerName(input.payerName),
    amount: Number(input.amount).toFixed(2),
    amountWords: String(input.amountWords || "").trim(),
    monthYear: String(input.monthYear || "").trim(),
    paymentMethod: String(input.paymentMethod || "Cash").trim(),
    receiptNumber: String(input.receiptNumber || "").trim(),
    date: String(input.date || "").trim(),
    createdAt: input.createdAt || new Date().toISOString()
  };
}

export function previewReceiptPayload(input) {
  return buildReceiptPayload({
    recipientPhone: input.recipientPhone || "+910000000000",
    payerName: input.payerName || "Jc Member Name",
    amount: input.amount || "0",
    amountWords: input.amountWords || "Zero",
    monthYear: input.monthYear || new Date().toISOString().slice(0, 7),
    paymentMethod: input.paymentMethod || "Cash",
    receiptNumber: input.receiptNumber || "Preview",
    date: input.date || new Date().toISOString().slice(0, 10)
  });
}

export function receiptSvg(receipt) {
  const amount = sanitize(receipt.amount);
  const amountWords = sanitize(receipt.amountWords);
  const monthYear = sanitize(formatMonthYear(receipt.monthYear));
  const payerName = sanitize(receipt.payerName);
  const paymentMethod = sanitize(receipt.paymentMethod);
  const receiptNumber = sanitize(receipt.receiptNumber);
  const displayDate = sanitize(formatDisplayDate(receipt.date));

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="760" viewBox="0 0 1400 760" role="img" aria-labelledby="title desc">
  <title id="title">JCOM L GOBI 1.0 TABLE Cash Invoice</title>
  <desc id="desc">Invoice number ${receiptNumber} for ${payerName}</desc>
  <rect width="1400" height="760" fill="#f7f9f8"/>
  <rect x="44" y="42" width="1312" height="676" rx="8" fill="#ffffff" stroke="#202723" stroke-width="4"/>
  <rect x="74" y="70" width="146" height="116" rx="8" fill="#ffffff" stroke="#2d5f45" stroke-width="2"/>
  ${logoBase64 ? `<image x="84" y="80" width="126" height="96" href="${logoBase64}" preserveAspectRatio="xMidYMid meet"/>` : `
  <text x="147" y="122" text-anchor="middle" font-family="Arial, sans-serif" font-size="28" font-weight="700" fill="#2d5f45">LOGO</text>
  <text x="147" y="152" text-anchor="middle" font-family="Arial, sans-serif" font-size="18" fill="#2d5f45">JCOM</text>`}
  
  <rect x="1180" y="70" width="146" height="116" rx="8" fill="#ffffff" stroke="#385070" stroke-width="2"/>
  ${logoBase64 ? `<image x="1190" y="80" width="126" height="96" href="${logoBase64}" preserveAspectRatio="xMidYMid meet"/>` : `
  <text x="1253" y="122" text-anchor="middle" font-family="Arial, sans-serif" font-size="28" font-weight="700" fill="#385070">LOGO</text>
  <text x="1253" y="152" text-anchor="middle" font-family="Arial, sans-serif" font-size="18" fill="#385070">ZONE 17</text>`}

  <text x="700" y="98" text-anchor="middle" font-family="Arial, sans-serif" font-size="40" font-weight="700" fill="#202723">JCI India Zone 17</text>
  <text x="700" y="146" text-anchor="middle" font-family="Arial, sans-serif" font-size="42" font-weight="800" fill="#1f5f43">JCOM L GOBI 1.0 TABLE</text>
  <text x="700" y="187" text-anchor="middle" font-family="Arial, sans-serif" font-size="29" font-weight="700" fill="#202723">GOBICHETTIPALAYAM</text>

  <line x1="84" y1="226" x2="1316" y2="226" stroke="#202723" stroke-width="3"/>
  <text x="98" y="276" font-family="Arial, sans-serif" font-size="30" font-weight="700" fill="#202723">Invoice No.</text>
  <rect x="270" y="243" width="260" height="52" rx="6" fill="#ffffff" stroke="#202723" stroke-width="3"/>
  <text x="294" y="279" font-family="Arial, sans-serif" font-size="28" font-weight="700" fill="#b8322b">${receiptNumber}</text>
  <text x="1112" y="276" font-family="Arial, sans-serif" font-size="30" font-weight="700" fill="#202723">Date</text>
  <rect x="1184" y="243" width="132" height="52" rx="6" fill="#ffffff" stroke="#202723" stroke-width="3"/>
  <text x="1200" y="278" font-family="Arial, sans-serif" font-size="22" font-weight="700" fill="#202723">${displayDate}</text>

  <text x="98" y="354" font-family="Arial, sans-serif" font-size="31" fill="#202723">Received with thanks from</text>
  <line x1="462" y1="358" x2="1316" y2="358" stroke="#202723" stroke-width="3"/>
  <text x="486" y="348" font-family="Arial, sans-serif" font-size="34" font-weight="700" fill="#202723">${payerName}</text>

  <text x="98" y="431" font-family="Arial, sans-serif" font-size="31" fill="#202723">The sum of Rupees</text>
  <line x1="390" y1="435" x2="1050" y2="435" stroke="#202723" stroke-width="3"/>
  <text x="414" y="425" font-family="Arial, sans-serif" font-size="31" font-weight="700" fill="#202723">${amountWords}</text>
  <text x="1080" y="431" font-family="Arial, sans-serif" font-size="31" fill="#202723">only</text>

  <text x="98" y="508" font-family="Arial, sans-serif" font-size="31" fill="#202723">For the month of</text>
  <line x1="342" y1="512" x2="716" y2="512" stroke="#202723" stroke-width="3"/>
  <text x="366" y="502" font-family="Arial, sans-serif" font-size="31" font-weight="700" fill="#202723">${monthYear}</text>
  <text x="758" y="508" font-family="Arial, sans-serif" font-size="31" fill="#202723">by</text>
  <rect x="812" y="470" width="142" height="52" rx="6" fill="${paymentMethod === "Cash" ? "#dff0e6" : "#ffffff"}" stroke="#202723" stroke-width="3"/>
  <text x="883" y="505" text-anchor="middle" font-family="Arial, sans-serif" font-size="27" font-weight="700" fill="#202723">Cash</text>
  <rect x="980" y="470" width="142" height="52" rx="6" fill="${paymentMethod === "GPay" ? "#dff0e6" : "#ffffff"}" stroke="#202723" stroke-width="3"/>
  <text x="1051" y="505" text-anchor="middle" font-family="Arial, sans-serif" font-size="27" font-weight="700" fill="#202723">GPay</text>

  <rect x="98" y="574" width="368" height="82" rx="8" fill="#ffffff" stroke="#202723" stroke-width="4"/>
  <rect x="98" y="574" width="108" height="82" rx="8" fill="#f1f5f3" stroke="#202723" stroke-width="4"/>
  <text x="152" y="625" text-anchor="middle" font-family="Arial, sans-serif" font-size="32" font-weight="800" fill="#202723">Rs.</text>
  <text x="238" y="625" font-family="Arial, sans-serif" font-size="38" font-weight="800" fill="#b8322b">${amount}</text>

  <line x1="966" y1="620" x2="1288" y2="620" stroke="#202723" stroke-width="3"/>
  <text x="1127" y="660" text-anchor="middle" font-family="Arial, sans-serif" font-size="27" font-weight="700" fill="#202723">Treasurer</text>
</svg>`;
}

export function nextReceiptNumber(receipts) {
  let max = 0;

  for (const receipt of receipts) {
    const value = String(receipt.receiptNumber || "").trim();
    if (!/^0*\d+$/.test(value)) continue;
    const numeric = Number(value);
    if (numeric >= max) {
      max = numeric;
    }
  }

  return "00" + String(max + 1);
}
