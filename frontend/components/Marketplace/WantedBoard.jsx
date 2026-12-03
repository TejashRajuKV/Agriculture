import React, { useEffect, useState } from 'react';
import { Megaphone, Plus, CalendarClock } from 'lucide-react';
import { api, qs } from '../../utils/apiClient.js';
import { useApi, useAction } from '../../utils/hooks.js';
import { fmtDate, inr, qty, todayIST, addDaysIso } from '../../utils/format.js';
import { StatusBadge, EmptyState, LoadingState, ErrorState } from '../Common/UI.jsx';
import { useToast } from '../Common/Toast.jsx';
import { useI18n } from '../../utils/i18n.jsx';
import './WantedBoard.css';

const SELLERS = ['FARMER', 'FPO'];

// Buyers say what they need; farmers answer with one of their own listings. Accepting places a normal order.
export const WantedBoard = ({ user, onOrdersRequest, initialId }) => {
  const { t } = useI18n();
  const isBuyer = user.role === 'BUYER';
  const [view, setView] = useState(isBuyer ? 'mine' : 'board');
  const [adding, setAdding] = useState(false);
  const [copied, setCopied] = useState(null);
  const [requestId, setRequestId] = useState(initialId);
  const { data, error, loading, reload } = useApi(async () => {
    if (requestId) return [await api(`/wanted/${requestId}`)];
    return api(`/wanted${qs({ mine: view === 'mine' ? 'true' : '' })}`);
  }, [view, requestId], { pollMs: 20000 });
  useEffect(() => {
    if (initialId && data) document.getElementById(`wanted-${initialId}`)?.scrollIntoView({ block: 'center' });
  }, [initialId, Boolean(data)]);

  return (
    <div className="wanted">
      <div className="wanted-top">
        <p className="ui-page-sub">
          {isBuyer ? t('wanted.subBuyer') : t('wanted.subSeller')}
        </p>
        <div className="wanted-actions">
          {isBuyer && (
            <div className="ui-tabs" role="tablist" aria-label="Requests">
              <button role="tab" aria-selected={view === 'mine'} className={`ui-tab ${view === 'mine' ? 'active' : ''}`} onClick={() => setView('mine')}>{t('wanted.mine')}</button>
              <button role="tab" aria-selected={view === 'board'} className={`ui-tab ${view === 'board' ? 'active' : ''}`} onClick={() => setView('board')}>{t('wanted.all')}</button>
            </div>
          )}
          {isBuyer && <button type="button" className="ui-btn ui-btn-primary" onClick={() => { setCopied(null); setAdding((a) => !a); }}><Plus size={16} /> {t('wanted.post')}</button>}
        </div>
      </div>
      {requestId && <button type="button" className="ui-btn ui-btn-outline" onClick={() => setRequestId(null)}>View all buyer requests</button>}
      {adding && <NewRequest key={copied?.id || 'new'} copied={copied} user={user} onDone={() => { setAdding(false); setCopied(null); setView('mine'); reload({ quiet: true }); }} />}
      {loading && !data && <LoadingState text="Loading requests…" />}
      {error && !data && <ErrorState error={error} onRetry={reload} />}
      {data && !data.length && <EmptyState icon={Megaphone} title={view === 'mine' ? t('wanted.emptyTitle') : t('wanted.emptyBoardTitle')} text={view === 'mine' ? t('wanted.emptyText') : t('wanted.emptyBoardText')} />}
      <div className="wanted-grid">
        {data?.map((w) => <Card key={w.id} w={w} user={user} onCopy={() => { setCopied(w); setAdding(true); document.querySelector('.wanted-top')?.scrollIntoView({ block: 'start' }); }} onChange={() => reload({ quiet: true })} onOrdersRequest={onOrdersRequest} />)}
      </div>
    </div>
  );
};

const NewRequest = ({ user, onDone, copied }) => {
  const { t } = useI18n();
  const toast = useToast();
  const [busy, run] = useAction();
  const crops = useApi(() => api('/crops'), []);
  const [f, setF] = useState({ cropId: copied?.crop.id || '', quantityKg: copied?.quantityKg || '', maxPricePerKg: copied?.maxPricePerKg ?? '', neededBy: addDaysIso(todayIST(), 7), deliveryAddress: copied?.deliveryAddress || '', place: copied?.place || '', notes: copied?.notes || '' });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      try {
        await api('/wanted', { method: 'POST', body: { ...f, cropId: f.cropId || crops.data?.[0]?.id, quantityKg: Number(f.quantityKg), maxPricePerKg: f.maxPricePerKg === '' ? undefined : Number(f.maxPricePerKg) } });
        toast.success('Request posted.');
        onDone();
      } catch (err) { toast.error(err.message); }
    });
  };
  return (
    <form className="ui-card ui-form-grid" onSubmit={submit} noValidate>
      <label className="ui-field"><span>{t('ledger.crop')}</span><select value={f.cropId || crops.data?.[0]?.id || ''} onChange={set('cropId')}>{crops.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label className="ui-field"><span>{t('wanted.form.kg')}</span><input type="number" min="1" inputMode="numeric" value={f.quantityKg} onChange={set('quantityKg')} /></label>
      <label className="ui-field"><span>{t('wanted.form.price')}</span><input type="number" min="0" step="0.5" inputMode="decimal" value={f.maxPricePerKg} onChange={set('maxPricePerKg')} /></label>
      <label className="ui-field"><span>{t('wanted.form.date')}</span><input type="date" min={todayIST()} value={f.neededBy} onChange={set('neededBy')} /></label>
      <label className="ui-field ui-span-2"><span>{t('wanted.form.address')}</span><input value={f.deliveryAddress} onChange={set('deliveryAddress')} placeholder={user.location || 'Where should it be delivered?'} /></label>
      <label className="ui-field ui-span-2"><span>Delivery district and state</span><input maxLength={100} value={f.place} onChange={set('place')} placeholder="Mandya, Karnataka" /></label>
      <label className="ui-field ui-span-2"><span>{t('wanted.form.notes')}</span><input maxLength={300} value={f.notes} onChange={set('notes')} /></label>
      <div className="ui-span-2"><button type="submit" className="ui-btn ui-btn-primary" disabled={busy || !f.quantityKg || !f.deliveryAddress}>{t('wanted.form.submit')}</button></div>
    </form>
  );
};

const Card = ({ w, user, onChange, onOrdersRequest, onCopy }) => {
  const { t } = useI18n();
  const toast = useToast();
  const [busy, run] = useAction();
  const [offering, setOffering] = useState(false);
  const isSeller = SELLERS.includes(user.role);
  const open = w.status === 'OPEN' && !w.expired;
  const myOffer = w.offers.find((o) => o.status === 'PENDING' && o.seller.id === user.id);

  const act = (fn, msg) => run(async () => {
    try { const r = await fn(); if (msg) toast.success(msg); onChange(); return r; } catch (err) { toast.error(err.message); return null; }
  });

  return (
    <article className="ui-card wanted-card" id={`wanted-${w.id}`}>
      <div className="wanted-head">
        <div>
          <h3>{w.remainingKg !== w.quantityKg ? t('wanted.linePartial', { crop: w.crop.name, left: w.remainingKg, total: w.quantityKg }) : t('wanted.line', { crop: w.crop.name, kg: w.remainingKg })}</h3>
          <p className="proc-hint">{w.buyer.name}{w.place ? ` · ${w.place}` : ''}</p>
        </div>
        <StatusBadge status={w.status === 'OPEN' && w.expired ? 'CANCELLED' : w.status} label={w.expired ? t('wanted.status.passed') : t(`wanted.status.${w.status.toLowerCase()}`)} />
      </div>
      <p className="wanted-meta"><CalendarClock size={14} /> {t('wanted.neededBy', { date: fmtDate(w.neededBy) })}{w.maxPricePerKg != null ? ` · ${t('wanted.upTo', { price: inr(w.maxPricePerKg, { decimals: 2 }) })}` : ''}</p>
      {w.notes && <p className="proc-hint">{w.notes}</p>}
      {w.mine && <button type="button" className="ui-btn ui-btn-outline ui-btn-sm" onClick={onCopy}>Copy request</button>}

      {/* Seller: their own offer */}
      {myOffer && (
        <p className="wanted-offer">{t('wanted.yourOffer', { kg: myOffer.quantityKg, price: inr(myOffer.pricePerKg, { decimals: 2 }) })}{' '}
          <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" disabled={busy} onClick={() => act(() => api(`/wanted/${w.id}/offers/mine`, { method: 'DELETE' }), 'Offer withdrawn.')}>{t('wanted.withdraw')}</button>
        </p>
      )}
      {isSeller && open && !myOffer && !w.mine && (
        offering
          ? <OfferForm w={w} onDone={() => { setOffering(false); onChange(); }} onCancel={() => setOffering(false)} />
          : <button type="button" className="ui-btn ui-btn-primary ui-btn-sm" onClick={() => setOffering(true)}>{t('wanted.offer')}</button>
      )}

      {/* Buyer: offers received */}
      {w.mine && w.offers.length > 0 && (
        <ul className="wanted-offers">
          {w.offers.map((o) => (
            <li key={o.id}>
              <span><strong>{o.seller.name}</strong> · {qty(o.quantityKg)} at {inr(o.pricePerKg, { decimals: 2 })}/kg = {inr(o.quantityKg * o.pricePerKg)}{o.message ? ` · "${o.message}"` : ''}</span>
              {o.status === 'PENDING' && open ? (
                <span className="wanted-actions">
                  <button type="button" className="ui-btn ui-btn-primary ui-btn-sm" disabled={busy || o.quantityKg > w.remainingKg} title={o.quantityKg > w.remainingKg ? 'More than you still need' : ''}
                    onClick={() => window.confirm(`Order ${qty(o.quantityKg)} from ${o.seller.name} for ${inr(o.quantityKg * o.pricePerKg)}? Payment is on delivery.`) && act(() => api(`/wanted/${w.id}/offers/${o.id}/accept`, { method: 'POST' }), 'Order placed. See Orders.')}>{t('wanted.accept')}</button>
                  <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" disabled={busy} onClick={() => act(() => api(`/wanted/${w.id}/offers/${o.id}/reject`, { method: 'POST' }), 'Offer declined.')}>{t('wanted.decline')}</button>
                </span>
              ) : (
                <span>{o.status === 'ACCEPTED' ? <button type="button" className="ui-btn ui-btn-outline ui-btn-sm" onClick={onOrdersRequest}>Ordered · view</button> : <StatusBadge status={o.status === 'REJECTED' ? 'CANCELLED' : 'PENDING'} label={o.status.toLowerCase()} />}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {w.mine && w.offers.length === 0 && open && <p className="proc-hint">{t('wanted.noOffers')}</p>}
      {w.mine && open && (
        <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" disabled={busy} onClick={() => window.confirm('Close this request?') && act(() => api(`/wanted/${w.id}/cancel`, { method: 'POST' }), 'Request closed.')}>{t('wanted.close')}</button>
      )}
    </article>
  );
};

const KG = { kg: 1, quintal: 100, ton: 1000 };

const OfferForm = ({ w, onDone, onCancel }) => {
  const { t } = useI18n();
  const toast = useToast();
  const [busy, run] = useAction();
  const mine = useApi(() => api('/marketplace/listings?mine=true&kind=PRODUCE'), []);
  const fits = (mine.data || []).filter((l) => l.status === 'ACTIVE' && l.crop?.id === w.crop.id);
  const [listingId, setListingId] = useState('');
  const [quantityKg, setQuantityKg] = useState('');
  const [message, setMessage] = useState('');
  const chosen = fits.find((l) => l.id === (listingId || fits[0]?.id));
  const perKg = chosen ? chosen.pricePerUnit / (KG[chosen.unit] || 1) : null;
  const tooPricey = perKg != null && w.maxPricePerKg != null && perKg > w.maxPricePerKg;

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      try {
        await api(`/wanted/${w.id}/offers`, { method: 'POST', body: { listingId: chosen.id, quantityKg: Number(quantityKg), message } });
        toast.success('Offer sent.');
        onDone();
      } catch (err) { toast.error(err.message); }
    });
  };

  if (mine.loading && !mine.data) return <p className="proc-hint">Loading your listings…</p>;
  if (!fits.length) return <p className="proc-hint">You have no active {w.crop.name} listing. List it in Fresh produce first, then offer it here. <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={onCancel}>Close</button></p>;
  return (
    <form className="wanted-offer-form" onSubmit={submit}>
      <label className="ui-field"><span>Your listing</span>
        <select value={chosen.id} onChange={(e) => setListingId(e.target.value)}>
          {fits.map((l) => <option key={l.id} value={l.id}>{l.title} · {inr(l.pricePerUnit, { decimals: 2 })}/{l.unit} · {qty(l.quantityAvailable, l.unit)} left</option>)}
        </select>
      </label>
      <label className="ui-field"><span>How many kg (up to {qty(w.remainingKg)})</span><input type="number" min="1" max={w.remainingKg} value={quantityKg} onChange={(e) => setQuantityKg(e.target.value)} /></label>
      <label className="ui-field"><span>Message (optional)</span><input maxLength={200} value={message} onChange={(e) => setMessage(e.target.value)} /></label>
      {tooPricey && <p className="ui-field-error">Your listing is {inr(perKg, { decimals: 2 })}/kg; the buyer pays at most {inr(w.maxPricePerKg, { decimals: 2 })}/kg. Lower the listing price first.</p>}
      <p className="proc-hint">The offer uses your listing's price. If the buyer accepts, a normal order is placed and payment is on delivery.</p>
      <div className="wanted-actions">
        <button type="submit" className="ui-btn ui-btn-primary ui-btn-sm" disabled={busy || !quantityKg || tooPricey}>{t('wanted.send')}</button>
        <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={onCancel}>{t('wanted.cancel')}</button>
      </div>
    </form>
  );
};
