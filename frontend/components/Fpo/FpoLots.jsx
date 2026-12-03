import React, { useEffect, useState } from 'react';
import { Layers, Plus, Trash2 } from 'lucide-react';
import { api } from '../../utils/apiClient.js';
import { useApi, useAction } from '../../utils/hooks.js';
import { inr, qty } from '../../utils/format.js';
import { StatusBadge, EmptyState, LoadingState, ErrorState } from '../Common/UI.jsx';
import { useToast } from '../Common/Toast.jsx';
import './FpoLots.css';

// Collective lots: members pool produce, the FPO lists it as one lot, and the money buyers pay is split back by kilograms.
export const FpoLots = ({ members }) => {
  const toast = useToast();
  const [busy, run] = useAction();
  const crops = useApi(() => api('/crops'), []);
  const { data, error, loading, reload } = useApi(() => api('/fpo/lots'), [], { pollMs: 20000 });
  const [cropId, setCropId] = useState('');

  const act = (fn, msg) => run(async () => {
    try { const r = await fn(); if (msg) toast.success(msg); await reload({ quiet: true }); return r; } catch (err) { toast.error(err.message); return null; }
  });

  return (
    <section className="ui-card">
      <h2 className="ui-card-title"><Layers size={20} /> Collective lots</h2>
      <p className="proc-hint">Pool members' produce into one bigger lot that buyers and processors take seriously. When buyers pay, the money is split between members by the kilograms each put in. Grade does not change the split.</p>

      <form className="fl-new" onSubmit={(e) => { e.preventDefault(); act(() => api('/fpo/lots', { method: 'POST', body: { cropId: cropId || crops.data?.[0]?.id } }), 'Lot started. Add what each member brings.'); }}>
        <select value={cropId || crops.data?.[0]?.id || ''} onChange={(e) => setCropId(e.target.value)} aria-label="Crop">{crops.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <button type="submit" className="ui-btn ui-btn-primary ui-btn-sm" disabled={busy}><Plus size={14} /> Start a lot</button>
      </form>

      {loading && !data && <LoadingState text="Loading lots…" />}
      {error && !data && <ErrorState error={error} onRetry={reload} />}
      {data && !data.length && <EmptyState icon={Layers} title="No lots yet" text="Start one for a crop your members are harvesting." />}
      <div className="fl-list">
        {data?.filter((l) => l.status !== 'CANCELLED').map((l) => <Lot key={l.id} lot={l} members={members} busy={busy} act={act} />)}
      </div>
    </section>
  );
};

const Lot = ({ lot: l, members, busy, act }) => {
  const [add, setAdd] = useState({ farmerId: '', kg: '', grade: 'A' });
  const [price, setPrice] = useState('');
  const [fee, setFee] = useState('0');
  const draft = l.status === 'DRAFT';

  return (
    <article className="fl-lot">
      <div className="fl-head">
        <h3>{l.crop.name} · {qty(l.totalKg)} <small>grade {l.grade}</small></h3>
        <StatusBadge status={l.status === 'LISTED' ? 'ACTIVE' : l.status} label={l.status === 'LISTED' ? 'on sale' : 'being put together'} />
      </div>

      <table className="fl-table">
        <thead><tr><th>Member</th><th>Kg</th><th>Grade</th><th>Share</th>{!draft && <th>Paid</th>}<th /></tr></thead>
        <tbody>
          {l.contributions.map((c) => {
            const paid = l.payouts.filter((p) => p.farmerId === c.farmerId).reduce((s, p) => s + p.amount, 0);
            return (
              <tr key={c.farmerId}>
                <td>{c.name}</td><td>{c.kg}</td><td>{c.grade === 'UNGRADED' ? '—' : c.grade}</td><td>{c.sharePercent}%</td>
                {!draft && <td>{paid ? inr(paid, { decimals: 2 }) : '—'}</td>}
                <td>{draft && <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" aria-label={`Remove ${c.name}`} disabled={busy} onClick={() => act(() => api(`/fpo/lots/${l.id}/contributions/${c.farmerId}`, { method: 'DELETE' }))}><Trash2 size={13} /></button>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {draft && (
        <>
          <form className="fl-inline" onSubmit={(e) => { e.preventDefault(); act(() => api(`/fpo/lots/${l.id}/contributions`, { method: 'POST', body: { farmerId: add.farmerId || members[0]?.id, kg: Number(add.kg), grade: add.grade } }), 'Saved.').then(() => setAdd((a) => ({ ...a, kg: '' }))); }}>
            <select value={add.farmerId || members[0]?.id || ''} onChange={(e) => setAdd((a) => ({ ...a, farmerId: e.target.value }))} aria-label="Member">{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
            <input type="number" min="0.1" step="any" placeholder="Kg" value={add.kg} onChange={(e) => setAdd((a) => ({ ...a, kg: e.target.value }))} aria-label="Kilograms" />
            <select value={add.grade} onChange={(e) => setAdd((a) => ({ ...a, grade: e.target.value }))} aria-label="Grade"><option value="A">Grade A</option><option value="B">Grade B</option><option value="C">Grade C</option><option value="UNGRADED">Ungraded</option></select>
            <button type="submit" className="ui-btn ui-btn-outline ui-btn-sm" disabled={busy || !add.kg}>Add member's lot</button>
          </form>
          <form className="fl-inline" onSubmit={(e) => { e.preventDefault(); act(() => api(`/fpo/lots/${l.id}/list`, { method: 'POST', body: { pricePerKg: Number(price) } }), 'Listed in the marketplace.'); }}>
            <input type="number" min="0.1" step="any" placeholder="Price ₹ per kg" value={price} onChange={(e) => setPrice(e.target.value)} aria-label="Price per kg" />
            <button type="submit" className="ui-btn ui-btn-primary ui-btn-sm" disabled={busy || !price || !l.contributions.length}>List {qty(l.totalKg)} for sale</button>
            <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" disabled={busy} onClick={() => window.confirm('Discard this lot?') && act(() => api(`/fpo/lots/${l.id}/cancel`, { method: 'POST' }), 'Lot discarded.')}>Discard</button>
          </form>
        </>
      )}

      {!draft && (
        <div className="fl-money">
          <TraceLabel lot={l} busy={busy} act={act} />
          <p><strong>{qty(l.soldKg)}</strong> sold of {qty(l.totalKg)} at {inr(l.pricePerKg, { decimals: 2 })}/kg · buyers have paid <strong>{inr(l.received, { decimals: 2 })}</strong> · already paid to members {inr(l.settledGross - l.feeKept, { decimals: 2 })}{l.feeKept ? ` (fee kept ${inr(l.feeKept, { decimals: 2 })})` : ''}</p>
          {l.waitingToPay > 0 ? (
            <form className="fl-inline" onSubmit={(e) => { e.preventDefault(); if (window.confirm(`Pay members from ${inr(l.waitingToPay, { decimals: 2 })} received?${Number(fee) ? ` A ${fee}% fee stays with the FPO.` : ''}`)) act(() => api(`/fpo/lots/${l.id}/settle`, { method: 'POST', body: { feePercent: Number(fee) } }), 'Members paid.'); }}>
              <label className="fl-fee">Service fee % <input type="number" min="0" max="15" step="0.5" value={fee} onChange={(e) => setFee(e.target.value)} /></label>
              <button type="submit" className="ui-btn ui-btn-primary ui-btn-sm" disabled={busy}>Pay members {inr(l.waitingToPay, { decimals: 2 })}</button>
            </form>
          ) : <p className="proc-hint">Nothing waiting to be paid out. Pay members again after more orders are paid.</p>}
        </div>
      )}
    </article>
  );
};

const TraceLabel = ({ lot, busy, act }) => {
  const url = lot.traceToken ? `${window.location.origin}/?lot=${lot.traceToken}` : '';
  const [qr, setQr] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setQr(null);
    setError('');
    if (!url) return;
    let active = true;
    import('qrcode').then(({ default: QRCode }) => QRCode.toDataURL(url, { width: 180 }))
      .then((data) => { if (active) setQr(data); })
      .catch(() => { if (active) setError('Could not generate the QR code. The share link is available.'); });
    return () => { active = false; };
  }, [url]);
  return <div className="expansion-trace">
    <p><strong>Lot ID</strong> LOT-{lot.id}</p>
    {url ? <>
      {qr && <img width="180" height="180" src={qr} alt="QR code for the public lot trace" />}
      {error && <p role="alert">{error}</p>}
      <p><a href={url} target="_blank" rel="noreferrer">Open public lot trace</a></p>
      {qr && <a className="ui-btn ui-btn-outline ui-btn-sm" href={qr} download={`LOT-${lot.id}.png`}>Download QR label</a>}{' '}
      <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" disabled={busy} onClick={() => act(() => api(`/fpo/lots/${lot.id}/trace-link`, { method: 'DELETE' }), 'Trace link revoked.')}>Revoke trace link</button>
    </> : <button type="button" className="ui-btn ui-btn-outline ui-btn-sm" disabled={busy} onClick={() => act(() => api(`/fpo/lots/${lot.id}/trace-link`, { method: 'POST' }), 'Trace link ready.')}>Create trace link and QR</button>}
  </div>;
};
