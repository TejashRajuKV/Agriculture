import React, { useState } from 'react';
import { BookOpen, Plus, Trash2, Download } from 'lucide-react';
import { api } from '../utils/apiClient.js';
import { useApi, useAction } from '../utils/hooks.js';
import { fmtDate, inr, qty, todayIST } from '../utils/format.js';
import { StatusBadge, EmptyState, LoadingState, ErrorState } from '../components/Common/UI.jsx';
import { useToast } from '../components/Common/Toast.jsx';
import './ProcurementScreen.css';
import './PhaseFour.css';
import './LedgerScreen.css';

const EXPENSE = { SEED: 'Seed', FERTILISER: 'Fertiliser', PESTICIDE: 'Pesticide', LABOUR: 'Labour', MACHINERY: 'Machinery rent', IRRIGATION: 'Water and diesel', TRANSPORT: 'Transport', LAND_RENT: 'Land rent', INTEREST: 'Loan interest', OTHER: 'Other' };
const INCOME = { SALE: 'Sale of produce', RESIDUE_SALE: 'Sale of residue', SUBSIDY: 'Subsidy or support', OTHER: 'Other income' };

// A simple notebook for each crop season: what you spent, what you earned, and what is left per acre.
export const LedgerScreen = () => {
  const { data, error, loading, reload } = useApi(() => api('/ledger/seasons'), [], { cacheKey: 'ledger' });
  const [adding, setAdding] = useState(false);
  return (
    <div className="proc-container">
      <div className="proc-header">
        <div>
          <h1 className="ui-page-title"><BookOpen size={30} /> My farm notebook</h1>
          <p className="ui-page-sub">Note what you spend on each crop and what you earn, and see your profit per acre. Money AgriLoop paid you is added automatically, so you do not type it twice.</p>
        </div>
        <button type="button" className="ui-btn ui-btn-primary" onClick={() => setAdding((a) => !a)}><Plus size={16} /> New season</button>
      </div>
      {adding && <NewSeason onDone={() => { setAdding(false); reload({ quiet: true }); }} />}
      {loading && !data && <LoadingState text="Opening your notebook…" />}
      {error && !data && <ErrorState error={error} onRetry={reload} />}
      {data && !data.length && !adding && <EmptyState icon={BookOpen} title="No seasons yet" text="Start one for the crop you are growing, with the number of acres." />}
      <div className="p4-stack">
        {data?.map((s) => <Season key={s.id} season={s} onChange={() => reload({ quiet: true })} />)}
      </div>
    </div>
  );
};

const NewSeason = ({ onDone }) => {
  const toast = useToast();
  const [busy, run] = useAction();
  const crops = useApi(() => api('/crops'), []);
  const [f, setF] = useState({ cropId: '', acres: '', startDate: todayIST() });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      try {
        await api('/ledger/seasons', { method: 'POST', body: { cropId: f.cropId || crops.data?.[0]?.id, acres: Number(f.acres), startDate: f.startDate } });
        toast.success('Season started.');
        onDone();
      } catch (err) { toast.error(err.message); }
    });
  };
  return (
    <form className="ui-card ui-form-grid" onSubmit={submit} noValidate>
      <label className="ui-field"><span>Crop</span><select value={f.cropId || crops.data?.[0]?.id || ''} onChange={set('cropId')}>{crops.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label className="ui-field"><span>Acres</span><input type="number" min="0.1" step="0.1" inputMode="decimal" value={f.acres} onChange={set('acres')} /></label>
      <label className="ui-field"><span>Sowing date</span><input type="date" value={f.startDate} onChange={set('startDate')} /></label>
      <div className="ui-field"><span>&nbsp;</span><button type="submit" className="ui-btn ui-btn-primary" disabled={busy || !f.acres}>Start season</button></div>
    </form>
  );
};

const csvOf = (s) => {
  const rows = [['Date', 'Type', 'Category', 'Amount (INR)', 'Kg', 'Note']];
  s.entries.forEach((e) => rows.push([e.date, e.kind, (e.kind === 'EXPENSE' ? EXPENSE : INCOME)[e.category] || e.category, e.amount, e.kg ?? '', e.note]));
  s.agriloopIncome.forEach((i) => rows.push([i.date, 'INCOME', i.label, i.amount, i.kg ?? '', 'Added automatically from AgriLoop']));
  const esc = (c) => `"${String(c).replace(/"/g, '""')}"`;
  return rows.map((r) => r.map(esc).join(',')).join('\n');
};

const Season = ({ season: s, onChange }) => {
  const toast = useToast();
  const [busy, run] = useAction();
  const [kind, setKind] = useState('EXPENSE');
  const [f, setF] = useState({ category: 'SEED', amount: '', kg: '', date: todayIST(), note: '' });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const t = s.totals;
  const maxCost = Math.max(1, ...Object.values(s.costByCategory));

  const act = (fn, msg) => run(async () => {
    try { await fn(); if (msg) toast.success(msg); onChange(); return true; } catch (err) { toast.error(err.message); return false; }
  });
  const add = (e) => {
    e.preventDefault();
    act(() => api(`/ledger/seasons/${s.id}/entries`, { method: 'POST', body: { kind, category: f.category, amount: Number(f.amount), date: f.date, note: f.note, ...(kind === 'INCOME' && f.kg ? { kg: Number(f.kg) } : {}) } }), 'Saved.').then((ok) => ok && setF((x) => ({ ...x, amount: '', kg: '', note: '' })));
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([csvOf(s)], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${s.name.replace(/[^a-z0-9]+/gi, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <article className="ui-card led-season">
      <div className="p4-row">
        <div>
          <h2 className="ui-card-title">{s.name}</h2>
          <p className="proc-hint">{s.crop.name} · {s.acres} acre{s.acres === 1 ? '' : 's'} · from {fmtDate(s.startDate)}{s.endDate ? ` to ${fmtDate(s.endDate)}` : ''}</p>
        </div>
        <div className="p4-actions">
          <StatusBadge status={s.status === 'OPEN' ? 'OPEN' : 'COMPLETED'} label={s.status === 'OPEN' ? 'open' : 'closed'} />
          <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={download}><Download size={14} /> Download</button>
        </div>
      </div>

      <div className="p4-stats">
        <div className="ui-stat"><strong>{inr(t.cost)}</strong><span>spent ({inr(t.costPerAcre)} per acre)</span></div>
        <div className="ui-stat"><strong>{inr(t.income)}</strong><span>earned{t.incomeFromAgriloop ? `, ${inr(t.incomeFromAgriloop)} paid through AgriLoop` : ''}</span></div>
        <div className={`ui-stat ${t.profit < 0 ? 'led-loss' : 'led-gain'}`}><strong>{inr(t.profit)}</strong><span>{t.profit < 0 ? 'loss' : 'profit'} so far ({inr(t.profitPerAcre)} per acre)</span></div>
        {t.realisedPricePerKg != null && <div className="ui-stat"><strong>{inr(t.realisedPricePerKg, { decimals: 2 })}/kg</strong><span>average price you got ({qty(t.soldKg)} sold). It cost about {inr(t.costPerKgSold, { decimals: 2 })}/kg</span></div>}
      </div>
      {t.income > 0 && t.realisedPricePerKg == null && <p className="proc-hint">Add the kg for your sales to see the price you got per kg.</p>}

      {Object.keys(s.costByCategory).length > 0 && (
        <ul className="led-bars" aria-label="Where the money went">
          {Object.entries(s.costByCategory).sort((a, b) => b[1] - a[1]).map(([c, amt]) => (
            <li key={c}><span>{EXPENSE[c] || c}</span><span className="led-bar"><i style={{ width: `${(amt / maxCost) * 100}%` }} /></span><span>{inr(amt)}</span></li>
          ))}
        </ul>
      )}

      {s.status === 'OPEN' && (
        <form className="led-add" onSubmit={add}>
          <div className="ui-tabs" role="tablist" aria-label="Type of entry">
            <button type="button" role="tab" aria-selected={kind === 'EXPENSE'} className={`ui-tab ${kind === 'EXPENSE' ? 'active' : ''}`} onClick={() => { setKind('EXPENSE'); setF((x) => ({ ...x, category: 'SEED' })); }}>I spent</button>
            <button type="button" role="tab" aria-selected={kind === 'INCOME'} className={`ui-tab ${kind === 'INCOME' ? 'active' : ''}`} onClick={() => { setKind('INCOME'); setF((x) => ({ ...x, category: 'SALE' })); }}>I earned</button>
          </div>
          <select value={f.category} onChange={set('category')} aria-label="Category">{Object.entries(kind === 'EXPENSE' ? EXPENSE : INCOME).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <input type="number" min="0" step="any" inputMode="decimal" placeholder="Amount ₹" value={f.amount} onChange={set('amount')} aria-label="Amount in rupees" />
          {kind === 'INCOME' && <input type="number" min="0" step="any" inputMode="decimal" placeholder="Kg sold" value={f.kg} onChange={set('kg')} aria-label="Kilograms sold" />}
          <input type="date" max={todayIST()} value={f.date} onChange={set('date')} aria-label="Date" />
          <input placeholder="Note (optional)" maxLength={140} value={f.note} onChange={set('note')} aria-label="Note" />
          <button type="submit" className="ui-btn ui-btn-primary ui-btn-sm" disabled={busy || !f.amount}>Add</button>
        </form>
      )}

      {(s.entries.length > 0 || s.agriloopIncome.length > 0) && (
        <ul className="led-list">
          {s.agriloopIncome.map((i, k) => (
            <li key={`a${k}`} className="led-auto"><span>{fmtDate(i.date)}</span><span>{i.label}{i.kg ? ` · ${qty(i.kg)}` : ''}</span><strong className="led-gain-text">+{inr(i.amount)}</strong><span className="proc-hint">automatic</span></li>
          ))}
          {s.entries.map((e) => (
            <li key={e.id}>
              <span>{fmtDate(e.date)}</span>
              <span>{(e.kind === 'EXPENSE' ? EXPENSE : INCOME)[e.category] || e.category}{e.kg ? ` · ${qty(e.kg)}` : ''}{e.note ? ` · ${e.note}` : ''}</span>
              <strong className={e.kind === 'INCOME' ? 'led-gain-text' : ''}>{e.kind === 'INCOME' ? '+' : '−'}{inr(e.amount)}</strong>
              {s.status === 'OPEN' ? <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" aria-label="Delete entry" disabled={busy} onClick={() => act(() => api(`/ledger/seasons/${s.id}/entries/${e.id}`, { method: 'DELETE' }))}><Trash2 size={13} /></button> : <span />}
            </li>
          ))}
        </ul>
      )}

      <div className="p4-actions">
        {s.status === 'OPEN' && <button type="button" className="ui-btn ui-btn-outline ui-btn-sm" disabled={busy} onClick={() => window.confirm('Close this season? You will not be able to add more entries.') && act(() => api(`/ledger/seasons/${s.id}/close`, { method: 'POST', body: {} }), 'Season closed.')}>Close season</button>}
        <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" disabled={busy} onClick={() => window.confirm(`Delete "${s.name}" and everything in it? This cannot be undone.`) && act(() => api(`/ledger/seasons/${s.id}`, { method: 'DELETE' }), 'Season deleted.')}>Delete</button>
      </div>
      <p className="proc-hint">Profit here is sales minus the costs you noted. It leaves out your own labour and anything you did not write down.</p>
    </article>
  );
};
