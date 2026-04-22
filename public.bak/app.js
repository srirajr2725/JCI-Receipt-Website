const loginScreen = document.querySelector("#loginScreen");
const dashboardScreen = document.querySelector("#dashboardScreen");
const qrBox = document.querySelector("#qrBox");
const refreshQrButton = document.querySelector("#refreshQrButton");
const loginStatus = document.querySelector("#loginStatus");
const connectedPhone = document.querySelector("#connectedPhone");
const logoutButton = document.querySelector("#logoutButton");

const form = document.querySelector("#receiptForm");
const statusEl = document.querySelector("#status");
const preview = document.querySelector("#receiptPreview");
const previewEmpty = document.querySelector("#previewEmpty");
const resultActions = document.querySelector("#resultActions");
const viewLink = document.querySelector("#viewLink");
const downloadLink = document.querySelector("#downloadLink");
const shareUrlButton = document.querySelector("#shareUrlButton");
const clearButton = document.querySelector("#clearButton");
const nextNumberButton = document.querySelector("#nextNumberButton");
const configStatus = document.querySelector("#configStatus");
const historyList = document.querySelector("#historyList");
const refreshHistory = document.querySelector("#refreshHistory");
const contactList = document.querySelector("#contactList");

const params = new URLSearchParams(window.location.search);
const aliases = {
  phone: "recipientPhone",
  recipient: "recipientPhone",
  contact: "recipientPhone",
  name: "payerName",
  payer: "payerName",
  method: "paymentMethod",
  no: "receiptNumber",
  receiptNo: "receiptNumber"
};

let latestPreviewUrl = "";
let nextReceiptNumber = "";
let amountWordsTouched = false;
let usedReceiptNumbers = [];
let contacts = [];
let sessionPoll = 0;

function today() {
  return new Date().toISOString().slice(0, 10);
}

function currentMonth() {
  return new Date().toISOString().slice(0, 7);
}

function normalizePhone(value = "") {
  return String(value).trim().replace(/[^\d+]/g, "");
}

function formatMonth(value = "") {
  if (!value) return "";
  const date = new Date(`${value}-01T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric" }).format(date);
}

function setStatus(message, type = "muted") {
  statusEl.textContent = message;
  statusEl.dataset.type = type;
}

function setLoginStatus(message, type = "muted") {
  loginStatus.textContent = message;
  loginStatus.dataset.type = type;
}

function receiptNumberKey(value = "") {
  const trimmed = String(value).trim();
  return /^\d+$/.test(trimmed) ? String(Number(trimmed)) : trimmed.toLowerCase();
}

function formData() {
  const data = Object.fromEntries(new FormData(form).entries());
  data.sendWhatsApp = true;
  return data;
}

function fillFromUrl() {
  form.elements.date.value = today();
  form.elements.monthYear.value = currentMonth();

  for (const [key, value] of params.entries()) {
    const field = aliases[key] || key;
    if (form.elements[field]) form.elements[field].value = value;
  }
}

function buildFilledUrl() {
  const url = new URL(window.location.href);
  url.search = "";
  const data = formData();
  for (const [key, value] of Object.entries(data)) {
    if (key === "sendWhatsApp") continue;
    if (value) url.searchParams.set(key, value);
  }
  return url.toString();
}

async function copyFilledUrl() {
  await navigator.clipboard.writeText(buildFilledUrl());
  setStatus("Filled URL copied.", "success");
}

function showReceipt(result) {
  const cacheBust = `?t=${Date.now()}`;
  preview.src = `${result.receiptUrl}${cacheBust}`;
  previewEmpty.hidden = true;
  resultActions.hidden = false;
  viewLink.href = result.viewUrl;
  downloadLink.href = result.receiptUrl;
  downloadLink.setAttribute("download", `receipt-${result.receipt.receiptNumber}.svg`);
}

function summarizeSendResults(sendResults) {
  if (!sendResults.length) return { message: "Receipt generated, but no WhatsApp send result was returned.", type: "warning" };
  const failed = sendResults.filter((item) => !item.ok && !item.skipped);
  const skipped = sendResults.filter((item) => item.skipped);
  if (failed.length) return { message: "Receipt generated, but WhatsApp sending failed.", type: "error" };
  if (skipped.length) return { message: `Receipt generated. WhatsApp skipped: ${skipped[0].reason}`, type: "warning" };
  return { message: "Receipt generated and sent from the connected WhatsApp account.", type: "success" };
}

async function submitReceipt(event) {
  event.preventDefault();
  normalizePayerField();

  const duplicate = currentReceiptDuplicate();
  if (duplicate) {
    setStatus(`Receipt number ${form.elements.receiptNumber.value} is already used. Press "Use next no." to continue.`, "error");
    form.elements.receiptNumber.focus();
    return;
  }

  setStatus("Generating and sending receipt...", "muted");

  const response = await fetch("/api/receipts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(formData())
  });

  const result = await response.json();
  if (!response.ok) {
    const errors = result.errors ? Object.values(result.errors).join(". ") : result.error;
    setStatus(errors || "Could not generate receipt.", "error");
    if (response.status === 401) showLogin();
    return;
  }

  showReceipt(result);
  const summary = summarizeSendResults(result.sendResults);
  setStatus(summary.message, summary.type);
  await loadHistory();
  await loadContacts();
  await loadMeta(false);
}

async function loadHistory() {
  const response = await fetch("/api/receipts");
  const result = await response.json();
  const receipts = result.receipts || [];

  if (!receipts.length) {
    historyList.innerHTML = "<p class=\"empty-history\">No receipts yet.</p>";
    return;
  }

  historyList.innerHTML = receipts.map((receipt) => `
    <article class="history-item">
      <strong>No. ${escapeHtml(receipt.receiptNumber)} · Rs. ${escapeHtml(receipt.amount)}</strong>
      <p>${escapeHtml(receipt.payerName)} · ${escapeHtml(formatMonth(receipt.monthYear))}</p>
      <p>To ${escapeHtml(receipt.recipientPhone)}</p>
      <div class="history-actions">
        <a class="button secondary compact" href="/view/${receipt.id}" target="_blank" rel="noreferrer">Open</a>
        <a class="button compact" href="/receipts/${receipt.id}.svg" download="receipt-${escapeHtml(receipt.receiptNumber)}.svg">Download</a>
        <button class="secondary compact danger" data-delete-receipt="${escapeHtml(receipt.id)}">Delete</button>
      </div>
    </article>
  `).join("");
}

async function loadContacts() {
  const response = await fetch("/api/contacts");
  const result = await response.json();
  contacts = result.contacts || [];
  contactList.innerHTML = contacts.map((contact) => (
    `<option value="${escapeHtml(contact.phone)}" label="${escapeHtml(contact.name || contact.phone)}"></option>`
  )).join("");
}

async function loadMeta(fillReceiptNumber = true) {
  const response = await fetch("/api/meta");
  const result = await response.json();
  nextReceiptNumber = result.nextReceiptNumber || "";
  usedReceiptNumbers = result.usedReceiptNumbers || [];

  if (fillReceiptNumber && (!form.elements.receiptNumber.value || currentReceiptDuplicate()) && nextReceiptNumber) {
    form.elements.receiptNumber.value = nextReceiptNumber;
    updatePreview();
  }

  configStatus.textContent = result.sessionConnected
    ? `Sending from ${result.whatsappPhone}`
    : "WhatsApp not connected";
  configStatus.dataset.type = result.sessionConnected ? "success" : "warning";
  validateReceiptNumber(false);
}

function currentReceiptDuplicate() {
  const key = receiptNumberKey(form.elements.receiptNumber.value);
  if (!key) return false;
  return usedReceiptNumbers.some((receipt) => receipt.key === key);
}

function validateReceiptNumber(showStatus = true) {
  const duplicate = currentReceiptDuplicate();
  form.elements.receiptNumber.classList.toggle("field-error", duplicate);
  nextNumberButton.classList.toggle("pulse", duplicate);
  if (duplicate && showStatus) {
    setStatus(`Receipt number ${form.elements.receiptNumber.value} is already used. Press "Use next no." to use ${nextReceiptNumber}.`, "error");
  }
  return !duplicate;
}

function amountToWords(value) {
  const amount = Math.floor(Number(value || 0));
  if (!Number.isFinite(amount) || amount < 0) return "";
  if (amount === 0) return "Zero";

  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

  function belowHundred(number) {
    if (number < 20) return ones[number];
    return `${tens[Math.floor(number / 10)]} ${ones[number % 10]}`.trim();
  }

  function belowThousand(number) {
    const hundred = Math.floor(number / 100);
    const rest = number % 100;
    return `${hundred ? `${ones[hundred]} Hundred` : ""} ${rest ? belowHundred(rest) : ""}`.trim();
  }

  const crore = Math.floor(amount / 10000000);
  const lakh = Math.floor((amount % 10000000) / 100000);
  const thousand = Math.floor((amount % 100000) / 1000);
  const rest = amount % 1000;
  const parts = [];
  if (crore) parts.push(`${belowThousand(crore)} Crore`);
  if (lakh) parts.push(`${belowThousand(lakh)} Lakh`);
  if (thousand) parts.push(`${belowThousand(thousand)} Thousand`);
  if (rest) parts.push(belowThousand(rest));
  return parts.join(" ");
}

function syncAmountWords() {
  if (amountWordsTouched && form.elements.amountWords.value.trim()) return;
  const words = amountToWords(form.elements.amount.value);
  form.elements.amountWords.value = words;
  form.elements.amountWords.dataset.autoFilled = "true";
}

function normalizePayerField() {
  const value = form.elements.payerName.value.trim();
  if (value && !/^jc\b/i.test(value)) form.elements.payerName.value = `Jc ${value}`;
}

function fillContactNameFromPhone() {
  const phone = normalizePhone(form.elements.recipientPhone.value);
  const contact = contacts.find((item) => normalizePhone(item.phone) === phone);
  if (contact && !form.elements.recipientName.value.trim()) {
    form.elements.recipientName.value = contact.name || "";
  }
}

function debounce(callback, delay = 250) {
  let timeout;
  return (...args) => {
    clearTimeout(timeout);
    timeout = setTimeout(() => callback(...args), delay);
  };
}

async function updatePreview() {
  const response = await fetch("/api/receipts/preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(formData())
  });

  if (!response.ok) return;
  const svg = await response.text();
  if (latestPreviewUrl) URL.revokeObjectURL(latestPreviewUrl);
  latestPreviewUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  preview.src = latestPreviewUrl;
  previewEmpty.hidden = true;
}

const debouncedPreview = debounce(updatePreview);

function resetForm() {
  form.reset();
  amountWordsTouched = false;
  form.elements.date.value = today();
  form.elements.monthYear.value = currentMonth();
  if (nextReceiptNumber) form.elements.receiptNumber.value = nextReceiptNumber;
  resultActions.hidden = true;
  setStatus("", "muted");
  syncAmountWords();
  updatePreview();
}

async function deleteHistoryReceipt(id) {
  const ok = window.confirm("Delete this receipt from recent receipts?");
  if (!ok) return;

  const response = await fetch(`/api/receipts/${id}`, { method: "DELETE" });
  if (!response.ok) {
    setStatus("Could not delete that receipt.", "error");
    return;
  }

  setStatus("Receipt deleted.", "success");
  await loadHistory();
  await loadMeta();
  updatePreview();
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  })[char]);
}

function showLogin() {
  dashboardScreen.hidden = true;
  loginScreen.hidden = false;
  window.clearInterval(sessionPoll);
  sessionPoll = window.setInterval(checkSession, 3000);
}

async function showDashboard(session) {
  loginScreen.hidden = true;
  dashboardScreen.hidden = false;
  connectedPhone.textContent = session.phone || "-";
  window.clearInterval(sessionPoll);

  fillFromUrl();
  syncAmountWords();
  await loadContacts();
  await loadMeta();
  await loadHistory();
  updatePreview();
}

async function requestQr() {
  const response = await fetch("/api/session/qr", { method: "POST" });
  const session = await response.json();
  renderSession(session);
}

function renderSession(session) {
  if (session.connected) {
    showDashboard(session);
    return;
  }

  showLogin();
  qrBox.innerHTML = session.qrSvg || "Waiting for WhatsApp QR...";
  if (session.lastError) {
    setLoginStatus(session.lastError, "error");
    return;
  }
  setLoginStatus(session.status === "qr"
    ? "Scan this QR in WhatsApp Linked devices."
    : "Starting WhatsApp Web connection...", "muted");
}

async function checkSession() {
  const response = await fetch("/api/session");
  const session = await response.json();
  renderSession(session);
}

async function logout() {
  await fetch("/api/session/logout", { method: "POST" });
  setStatus("", "muted");
  resultActions.hidden = true;
  await requestQr();
}

requestQr();

refreshQrButton.addEventListener("click", requestQr);
logoutButton.addEventListener("click", logout);
form.addEventListener("submit", submitReceipt);
form.addEventListener("input", (event) => {
  if (event.target.name === "amount") syncAmountWords();
  if (event.target.name === "amountWords") {
    amountWordsTouched = true;
    event.target.dataset.autoFilled = "false";
  }
  if (event.target.name === "receiptNumber") validateReceiptNumber();
  if (event.target.name === "recipientPhone") fillContactNameFromPhone();
  debouncedPreview();
});
form.elements.payerName.addEventListener("blur", () => {
  normalizePayerField();
  updatePreview();
});
shareUrlButton.addEventListener("click", () => {
  copyFilledUrl().catch(() => setStatus("Could not copy the URL.", "error"));
});
clearButton.addEventListener("click", resetForm);
nextNumberButton.addEventListener("click", () => {
  if (nextReceiptNumber) form.elements.receiptNumber.value = nextReceiptNumber;
  validateReceiptNumber(false);
  updatePreview();
});
refreshHistory.addEventListener("click", loadHistory);
historyList.addEventListener("click", (event) => {
  const deleteButton = event.target.closest("[data-delete-receipt]");
  if (!deleteButton) return;
  deleteHistoryReceipt(deleteButton.dataset.deleteReceipt);
});
