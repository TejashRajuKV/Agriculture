import React, { useEffect, useState } from 'react';
import { Sprout, Printer, CheckCircle2, AlertTriangle } from 'lucide-react';
import { inr, qty, fmtDate, fmtDateTime } from '../utils/format.js';
import { LanguageProvider } from '../utils/i18n.jsx';
import './PublicReceiptScreen.css';

// What a lender or buyer sees when a farmer shares a receipt link. It is read live from the centre's record.
export const PublicReceiptScreen = ({ token }) => {
  const [state, setState] = useState({ loading: true, r: null });
  useEffect(() => {
    let live = true;
    fetch(`/api/public/receipts/${encodeURIComponent(token)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((r) => live && setState({ loading: false, r }))
      .catch(() => live && setState({ loading: false, r: null }));
    return () => { live = false; };
  }, [token]);

  const r = state.r;
  return (
    <LanguageProvider>
      <main className="rcpt">
        <header className="rcpt-head no-print">
          <a href="/" className="rcpt-logo"><Sprout size={22} /> AgriLoop</a>
          {r && <button type="button" className="rcpt-print" onClick={() => window.print()}><Printer size={16} /> Print or save as PDF</button>}
        </header>
        {state.loading && <p className="rcpt-note">Loading…</p>}
        {!state.loading && !r && (
          <section className="rcpt-card"><h1>This receipt is not available</h1><p>The link may be wrong, or the farmer has stopped sharing it.</p></section>
        )}
        {r && (
          <section className="rcpt-card">
            <p className="rcpt-kicker">Procurement receipt</p>
            <h1>{r.recordNumber}</h1>
            <p className="rcpt-sub">{r.centre.name}, {r.centre.district}, {r.centre.state} · {fmtDate(r.date)}</p>

            <dl className="rcpt-grid">
              <div><dt>Farmer</dt><dd>{r.farmer.firstName}{r.farmer.code ? ` (${r.farmer.code})` : ''}</dd></div>
              <div><dt>Crop</dt><dd>{r.crop}</dd></div>
              <div><dt>Brought</dt><dd>{qty(r.declaredKg)}</dd></div>
              <div><dt>Weighed</dt><dd>{qty(r.weighedKg)}</dd></div>
              <div><dt>Accepted</dt><dd>{qty(r.acceptedKg)}</dd></div>
              <div><dt>Rejected</dt><dd>{qty(r.rejectedKg)}</dd></div>
              <div><dt>Quality grade</dt><dd>{r.grade || '—'}</dd></div>
              <div><dt>Price</dt><dd>{r.pricePerKg != null ? `${inr(r.pricePerKg, { decimals: 2 })}/kg` : '—'}</dd></div>
              {r.moisturePct != null && (
                <div className="rcpt-wide">
                  <dt>Moisture</dt>
                  <dd>
                    {r.moisturePct}%{r.moistureLimitPct != null ? ` against a limit of ${r.moistureLimitPct}% that day` : ''}{' '}
                    {r.moistureWithinLimit === true && <span className="rcpt-ok"><CheckCircle2 size={14} /> within the limit</span>}
                    {r.moistureWithinLimit === false && <span className="rcpt-warn"><AlertTriangle size={14} /> above the limit</span>}
                  </dd>
                </div>
              )}
              {r.notes && <div className="rcpt-wide"><dt>Notes from the centre</dt><dd>{r.notes}</dd></div>}
            </dl>

            <div className="rcpt-total"><span>Amount for the accepted produce</span><strong>{r.totalAmount != null ? inr(r.totalAmount, { decimals: 2 }) : '—'}</strong></div>
            {r.payment && (
              <p className="rcpt-pay">
                Payment: <strong>{r.payment.status.toLowerCase()}</strong>
                {r.payment.paidAt ? ` on ${fmtDateTime(r.payment.paidAt)}` : ''}{r.payment.reference ? ` · reference ${r.payment.reference}` : ''}
                {r.payment.simulated ? ' (demo payment, no real money)' : ''}
              </p>
            )}
            {r.photo && <img className="rcpt-photo" src={r.photo} alt="Photo of the lot taken at the centre" />}
            <p className="rcpt-note">Recorded by the procurement centre on AgriLoop and read live from its records when you opened this link, so it cannot be edited by the person who shared it. Only the farmer's first name and code are shown.</p>
          </section>
        )}
      </main>
    </LanguageProvider>
  );
};
