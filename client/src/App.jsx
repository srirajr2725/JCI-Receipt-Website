import { useState, useEffect, useRef, useCallback } from 'react';
import './index.css';

// ─── Helpers ────────────────────────────────────────────────────────────────
const normalizePhoneFE = (val = '') => {
  let c = val.trim().replace(/[^\d+]/g, '');
  if (/^\d{10}$/.test(c)) c = '+91' + c;
  else if (/^91\d{10}$/.test(c)) c = '+' + c;
  return c;
};

const numberToWords = (num) => {
  if (!num || isNaN(num) || Number(num) <= 0) return '';
  const a = ['','One ','Two ','Three ','Four ','Five ','Six ','Seven ','Eight ','Nine ','Ten ','Eleven ','Twelve ','Thirteen ','Fourteen ','Fifteen ','Sixteen ','Seventeen ','Eighteen ','Nineteen '];
  const b = ['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'];
  const n = parseInt(num, 10);
  if (n.toString().length > 9) return '';
  const s = ('000000000' + n).substr(-9).match(/^(\d{2})(\d{2})(\d{2})(\d{1})(\d{2})$/);
  if (!s) return '';
  let str = '';
  str += s[1]!=0 ? (a[Number(s[1])] || b[s[1][0]]+' '+a[s[1][1]])+'Crore ' : '';
  str += s[2]!=0 ? (a[Number(s[2])] || b[s[2][0]]+' '+a[s[2][1]])+'Lakh ' : '';
  str += s[3]!=0 ? (a[Number(s[3])] || b[s[3][0]]+' '+a[s[3][1]])+'Thousand ' : '';
  str += s[4]!=0 ? (a[Number(s[4])] || b[s[4][0]]+' '+a[s[4][1]])+'Hundred ' : '';
  str += s[5]!=0 ? ((str!='') ? 'and ' : '') + (a[Number(s[5])] || b[s[5][0]]+' '+a[s[5][1]]) : '';
  return str.trim();
};

const fmtDate = (d) => d ? new Intl.DateTimeFormat('en-IN', { day:'2-digit', month:'short', year:'numeric' }).format(new Date(d + 'T00:00:00')) : '';
const fmtMonth = (m) => m ? new Intl.DateTimeFormat('en-IN', { month:'long', year:'numeric' }).format(new Date(m + '-01T00:00:00')) : '';

// ─── Toast System ────────────────────────────────────────────────────────────
function useToast() {
  const [toasts, setToasts] = useState([]);
  const add = useCallback((msg, type = 'info', title = '') => {
    const id = Date.now();
    setToasts(p => [...p, { id, msg, type, title }]);
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), 4500);
  }, []);
  return { toasts, add };
}

const ICONS = { success: '✅', error: '❌', info: 'ℹ️', warning: '⚠️' };

function ToastContainer({ toasts }) {
  return (
    <div className="toast-container">
      {toasts.map(t => (
        <div key={t.id} className={`toast ${t.type}`}>
          <span className="toast-icon">{ICONS[t.type]}</span>
          <div className="toast-body">
            {t.title && <div className="toast-title">{t.title}</div>}
            <div className="toast-msg">{t.msg}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Phone Tag Input ─────────────────────────────────────────────────────────
function PhoneTagInput({ phones, onChange }) {
  const [val, setVal] = useState('');
  const inputRef = useRef(null);

  const add = (raw) => {
    const n = normalizePhoneFE(raw);
    if (n && !phones.includes(n)) onChange([...phones, n]);
    setVal('');
  };
  const remove = (p) => onChange(phones.filter(x => x !== p));

  const handleKey = (e) => {
    if (['Enter',',' ,' '].includes(e.key)) { e.preventDefault(); add(val); }
    else if (e.key === 'Backspace' && !val && phones.length) remove(phones[phones.length - 1]);
  };

  const handlePaste = (e) => {
    e.preventDefault();
    const parts = e.clipboardData.getData('text').split(/[\n,;\s]+/).filter(Boolean);
    const next = [...phones];
    for (const p of parts) {
      const n = normalizePhoneFE(p);
      if (n && !next.includes(n)) next.push(n);
    }
    onChange(next);
  };

  return (
    <div className="phone-tag-container" onClick={() => inputRef.current?.focus()}>
      {phones.map(p => (
        <span key={p} className="phone-tag">
          {p}
          <button type="button" className="phone-tag-remove" onClick={e => { e.stopPropagation(); remove(p); }}>✕</button>
        </span>
      ))}
      <input
        ref={inputRef}
        className="phone-tag-input"
        value={val}
        onChange={e => setVal(e.target.value)}
        onKeyDown={handleKey}
        onBlur={() => val.trim() && add(val)}
        onPaste={handlePaste}
        placeholder={phones.length ? '+91…' : '9876543210, paste from Excel…'}
      />
    </div>
  );
}

// ─── App Root ────────────────────────────────────────────────────────────────
export default function App() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const { toasts, add: toast } = useToast();

  const fetchSession = useCallback(async () => {
    try {
      const data = await fetch('/api/session').then(r => r.json());
      setSession(data);
    } catch { } finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchSession(); }, [fetchSession]);

  if (loading) {
    return (
      <div className="login-wrap">
        <div style={{ color: 'var(--text-2)', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <span className="spinner" style={{ borderTopColor: 'var(--accent)', borderColor: 'var(--surface-3)' }} />
          Loading…
        </div>
      </div>
    );
  }

  return (
    <>
      {session?.connected
        ? <Dashboard session={session} onLogout={fetchSession} toast={toast} />
        : <LoginScreen session={session} onRefresh={fetchSession} toast={toast} />}
      <ToastContainer toasts={toasts} />
    </>
  );
}

// ─── Login ────────────────────────────────────────────────────────────────────
function LoginScreen({ session, onRefresh, toast }) {
  const [busy, setBusy] = useState(false);

  const requestQr = async () => {
    setBusy(true);
    try {
      await fetch('/api/session/qr', { method: 'POST' });
      await onRefresh();
    } catch { toast('Failed to request QR', 'error'); }
    finally { setBusy(false); }
  };

  // Auto-poll
  useEffect(() => {
    const interval = setInterval(onRefresh, 4000);
    return () => clearInterval(interval);
  }, [onRefresh]);

  const statusColor = { qr: 'badge-blue', connected: 'badge-green', logged_out: 'badge-red' };

  return (
    <div className="login-wrap">
      <div className="login-card animate-in">
        <div className="login-header">
          <img src="/logo.svg" alt="JCOM Logo" className="login-logo-img" />
          <div className="login-title">JCOM Invoice Sender</div>
          <div className="login-tagline">JCOM L GOBI 1.0 TABLE · GOBICHETTIPALAYAM</div>
        </div>
        <div className="login-body">
          <p style={{ fontSize: '0.82rem', color: 'var(--text-2)', marginBottom: '1.25rem', textAlign: 'center' }}>
            Scan the QR code with WhatsApp to start sending receipts.
          </p>
          <div className="qr-area">
            {session?.qrSvg
              ? <div dangerouslySetInnerHTML={{ __html: session.qrSvg }} style={{ width: '220px' }} />
              : <div className="qr-placeholder">
                  <div style={{ fontSize: '2.5rem', marginBottom: '0.5rem' }}>📱</div>
                  <div>{busy ? 'Generating…' : 'Click below to generate QR'}</div>
                </div>}
          </div>
          <button className="btn btn-primary btn-full" onClick={requestQr} disabled={busy}>
            {busy ? <><span className="spinner" />Generating…</> : '🔄 Refresh QR Code'}
          </button>
          <div className="status-row" style={{ marginTop: '1rem' }}>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-2)' }}>Status</span>
            <span className={`badge ${statusColor[session?.status] || 'badge-amber'}`}>
              {session?.status || 'starting'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Dashboard ────────────────────────────────────────────────────────────────
function Dashboard({ session, onLogout, toast }) {
  const [receipts, setReceipts] = useState([]);
  const [meta, setMeta] = useState(null);
  const [activeTab, setActiveTab] = useState('new');
  const [formData, setFormData] = useState({
    recipientPhones: [],
    payerName: '',
    amount: '',
    amountWords: '',
    monthYear: new Date().toISOString().slice(0, 7),
    paymentMethod: 'Cash',
    receiptNumber: '',
    date: new Date().toISOString().slice(0, 10)
  });
  const [previewSvg, setPreviewSvg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [mRes, rRes] = await Promise.all([fetch('/api/meta'), fetch('/api/receipts')]);
      const m = await mRes.json();
      const r = await rRes.json();
      setMeta(m);
      setReceipts(r.receipts || []);
      setFormData(prev => prev.receiptNumber ? prev : { ...prev, receiptNumber: m.nextReceiptNumber || '' });
    } catch { }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  // Preview debounce
  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const body = { ...formData, recipientPhone: formData.recipientPhones[0] || '+910000000000' };
        const svg = await fetch('/api/receipts/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        }).then(r => r.text());
        setPreviewSvg(svg);
      } catch { }
    }, 400);
    return () => clearTimeout(t);
  }, [formData]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    if (name === 'amount') {
      setFormData(p => ({ ...p, amount: value, amountWords: numberToWords(value) }));
    } else {
      setFormData(p => ({ ...p, [name]: value }));
    }
  };

  const handleLogout = async () => {
    await fetch('/api/session/logout', { method: 'POST' });
    onLogout();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.recipientPhones.length) {
      toast('Add at least one recipient phone number.', 'error', 'Missing Recipients');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/receipts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          recipientPhone: formData.recipientPhones[0],
          recipientPhones: formData.recipientPhones
        })
      });
      const data = await res.json();
      if (res.ok) {
        const sent = data.sendResults?.filter(r => r.ok).length || 0;
        const failed = data.sendResults?.filter(r => !r.ok && !r.skipped).length || 0;
        toast(`Sent to ${sent} recipient${sent !== 1 ? 's' : ''}${failed ? `, ${failed} failed` : ''}.`, 'success', 'Invoice Sent!');
        setFormData(p => ({ ...p, recipientPhones: [], receiptNumber: '' }));
        setActiveTab('history');
        loadData();
      } else {
        const errs = data.errors ? Object.values(data.errors).join(', ') : data.error;
        toast(errs, 'error', 'Validation Error');
      }
    } catch {
      toast('Network error. Please try again.', 'error', 'Send Failed');
    } finally { setSubmitting(false); }
  };

  const handleDelete = async (id) => {
    if (!confirm('Delete this invoice?')) return;
    const res = await fetch(`/api/receipts/${id}`, { method: 'DELETE' });
    if (res.ok) { toast('Invoice deleted.', 'info'); loadData(); }
    else toast('Could not delete invoice.', 'error');
  };

  return (
    <div className="app-layout">
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="sidebar-brand">
          <img src="/logo.svg" alt="JCOM Logo" className="brand-logo-img" />
          <div className="brand-text">
            <span className="brand-name">JCOM L GOBI 1.0</span>
            <span className="brand-sub">GOBICHETTIPALAYAM</span>
          </div>
        </div>

        <nav className="sidebar-nav">
          <div className="nav-label">Menu</div>
          <button className={`nav-item ${activeTab === 'new' ? 'active' : ''}`} onClick={() => setActiveTab('new')}>
            <span className="nav-icon">📝</span> New Invoice
          </button>
          <button className={`nav-item ${activeTab === 'history' ? 'active' : ''}`} onClick={() => setActiveTab('history')}>
            <span className="nav-icon">📋</span> Invoice History
            {receipts.length > 0 && (
              <span className="badge badge-blue" style={{ marginLeft: 'auto', fontSize: '0.65rem' }}>{receipts.length}</span>
            )}
          </button>
        </nav>

        <div className="sidebar-footer">
          <div className="session-pill">
            <div className="session-dot" />
            <div className="session-info">
              <div className="session-label">Connected</div>
              <div className="session-phone">{session.phone || '—'}</div>
            </div>
            <button className="logout-btn" onClick={handleLogout} title="Logout WhatsApp">⏻</button>
          </div>
        </div>
      </aside>

      {/* Main */}
      <main className="main-content">
        <header className="top-bar">
          <div className="top-bar-title">
            {activeTab === 'new' ? '📝 New Invoice' : '📋 Invoice History'}
          </div>
          <div className="stat-chip">
            <span>Total Invoices:</span>
            <strong>{receipts.length}</strong>
          </div>
          {meta?.nextReceiptNumber && (
            <div className="stat-chip">
              <span>Next No.:</span>
              <strong style={{ fontFamily: 'var(--mono)' }}>#{meta.nextReceiptNumber}</strong>
            </div>
          )}
        </header>

        <div className="page-body animate-in">
          {/* ── New Invoice Tab ── */}
          {activeTab === 'new' && (
            <div className="page-grid">
              {/* Form Card */}
              <div className="card">
                <div className="card-header">
                  <div className="card-title">📋 Invoice Details</div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => meta?.nextReceiptNumber && setFormData(p => ({ ...p, receiptNumber: meta.nextReceiptNumber }))}
                  >
                    Use Next #
                  </button>
                </div>
                <div className="card-body">
                  <form onSubmit={handleSubmit}>
                    {/* Recipients */}
                    <div className="form-group">
                      <label className="form-label">
                        📱 Recipients
                        {formData.recipientPhones.length > 0 &&
                          <span className="badge badge-green" style={{ marginLeft: '0.4rem' }}>
                            {formData.recipientPhones.length}
                          </span>}
                      </label>
                      <PhoneTagInput
                        phones={formData.recipientPhones}
                        onChange={phones => setFormData(p => ({ ...p, recipientPhones: phones }))}
                      />
                      <div className="input-hint">Accepts 10-digit (auto +91), 91XXXXXXXX, or +91XXXXXXXX. Paste multiple numbers at once.</div>
                    </div>

                    {/* Payer Name */}
                    <div className="form-group">
                      <label className="form-label">👤 Payer Name</label>
                      <input className="form-input" name="payerName" value={formData.payerName}
                        onChange={handleChange} required placeholder="Jc Member Name" />
                    </div>

                    {/* Amount */}
                    <div className="form-row">
                      <div className="form-group">
                        <label className="form-label">₹ Amount</label>
                        <input className="form-input" name="amount" type="number" min="1" step="0.01"
                          value={formData.amount} onChange={handleChange} required placeholder="1500" />
                      </div>
                      <div className="form-group">
                        <label className="form-label">📝 Amount in Words</label>
                        <input className="form-input" name="amountWords"
                          value={formData.amountWords} onChange={handleChange} required
                          placeholder="One Thousand Five Hundred" />
                      </div>
                    </div>

                    {/* Month + Method */}
                    <div className="form-row">
                      <div className="form-group">
                        <label className="form-label">📅 Month & Year</label>
                        <input className="form-input" name="monthYear" type="month"
                          value={formData.monthYear} onChange={handleChange} required />
                      </div>
                      <div className="form-group">
                        <label className="form-label">💳 Payment Method</label>
                        <select className="form-input" name="paymentMethod"
                          value={formData.paymentMethod} onChange={handleChange}>
                          <option>Cash</option>
                          <option>GPay</option>
                        </select>
                      </div>
                    </div>

                    {/* Invoice# + Date */}
                    <div className="form-row">
                      <div className="form-group">
                        <label className="form-label">🔢 Invoice Number</label>
                        <input className="form-input" name="receiptNumber" value={formData.receiptNumber}
                          onChange={handleChange} required placeholder="001" />
                      </div>
                      <div className="form-group">
                        <label className="form-label">📆 Date</label>
                        <input className="form-input" name="date" type="date"
                          value={formData.date} onChange={handleChange} required />
                      </div>
                    </div>

                    <div className="divider" />

                    <button type="submit" className="btn btn-primary btn-full" disabled={submitting}>
                      {submitting
                        ? <><span className="spinner" /> Sending…</>
                        : <>📤 Generate & Send PDF to {formData.recipientPhones.length || 0} Recipient{formData.recipientPhones.length !== 1 ? 's' : ''}</>}
                    </button>
                  </form>
                </div>
              </div>

              {/* Preview Card */}
              <div style={{ position: 'sticky', top: 'calc(var(--header-h) + 2rem)' }}>
                <div className="card">
                  <div className="card-header">
                    <div className="card-title">👁️ Live Preview</div>
                    <span className="badge badge-green">Auto-updating</span>
                  </div>
                  <div className="card-body" style={{ padding: '1rem' }}>
                    <div className="preview-wrap">
                      {previewSvg
                        ? <div dangerouslySetInnerHTML={{ __html: previewSvg }} />
                        : <div className="empty-state"><div className="empty-state-icon">📄</div><p>Start filling the form to preview.</p></div>}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ── History Tab ── */}
          {activeTab === 'history' && (
            <div className="card animate-in">
              <div className="card-header">
                <div className="card-title">📋 All Invoices</div>
                <button className="btn btn-secondary btn-sm" onClick={loadData}>🔄 Refresh</button>
              </div>
              {receipts.length === 0 ? (
                <div className="empty-state" style={{ padding: '3rem' }}>
                  <div className="empty-state-icon">🧾</div>
                  <p>No invoices yet. Create your first one!</p>
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table className="history-table">
                    <thead>
                      <tr>
                        <th>Invoice #</th>
                        <th>Payer</th>
                        <th>Amount</th>
                        <th>Month</th>
                        <th>Date</th>
                        <th>Method</th>
                        <th>Phone</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {receipts.map(r => (
                        <tr key={r.id}>
                          <td><span className="td-mono">#{r.receiptNumber}</span></td>
                          <td><span className="td-name">{r.payerName}</span></td>
                          <td><span className="td-amount">₹{r.amount}</span></td>
                          <td style={{ color: 'var(--text-2)', fontSize: '0.8rem' }}>{fmtMonth(r.monthYear)}</td>
                          <td style={{ color: 'var(--text-2)', fontSize: '0.8rem' }}>{fmtDate(r.date)}</td>
                          <td>
                            <span className={`badge ${r.paymentMethod === 'Cash' ? 'badge-amber' : 'badge-blue'}`}>
                              {r.paymentMethod}
                            </span>
                          </td>
                          <td><span className="td-mono">{r.recipientPhone}</span></td>
                          <td>
                            <div style={{ display: 'flex', gap: '0.4rem' }}>
                              <a className="btn btn-secondary btn-sm" href={`/receipts/${r.id}.svg`} target="_blank" rel="noreferrer" title="View SVG">👁️</a>
                              <a className="btn btn-secondary btn-sm" href={`/receipts/${r.id}.pdf`} download title="Download PDF">⬇️</a>
                              <button className="btn btn-danger btn-sm" onClick={() => handleDelete(r.id)} title="Delete">🗑️</button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
