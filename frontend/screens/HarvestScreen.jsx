import React, { useState } from 'react';
import { Sprout } from 'lucide-react';
import { api } from '../utils/apiClient.js';
import { draftKey, readDraft, removeDraft, saveDraft } from '../utils/drafts.js';
import { useApi } from '../utils/hooks.js';
import { fmtDate, inr, todayIST } from '../utils/format.js';
import { EmptyState, ErrorState, LoadingState } from '../components/Common/UI.jsx';

const blank = (user) => ({ cropId: '', expectedKg: '', startsOn: todayIST(), endsOn: todayIST(), district: user.location?.split(',')[0] || '', seasonId: '', creationKey: crypto.randomUUID() });
const formFor = (plan) => ({ harvestPlanId: plan._id, cropId: plan.crop._id, expectedKg: plan.expectedKg, startsOn: plan.startsOn, endsOn: plan.endsOn, district: plan.district, seasonId: plan.season || '' });

export const HarvestScreen = ({ user, initialId, onNavigate }) => {
  const plans = useApi(() => api('/harvest'), [], { cacheKey: 'harvest' });
  const crops = useApi(() => api('/crops'), [], { cacheKey: 'crops' });
  const seasons = useApi(() => api('/ledger/seasons'));
  const key = draftKey(user, 'harvest');
  const [startDraft] = useState(() => readDraft(key));
  const [selected, setSelected] = useState(initialId || '');
  const [editing, setEditing] = useState('');
  const [form, setForm] = useState(startDraft || blank(user));
  const [notice, setNotice] = useState(startDraft ? 'Unsent draft restored.' : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const plan = plans.data?.find((item) => item._id === selected);
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (!editing) saveDraft(key, form);
      const saved = await api(editing ? `/harvest/${editing}` : '/harvest', { method: editing ? 'PUT' : 'POST', body: form });
      if (!editing) removeDraft(key);
      setEditing('');
      setForm(blank(user));
      setSelected(saved._id);
      setNotice('Harvest plan saved.');
      await plans.reload();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm('Delete this harvest plan?')) return;
    try {
      await api(`/harvest/${selected}`, { method: 'DELETE' });
      setSelected('');
      setEditing('');
      setForm(blank(user));
      await plans.reload();
    } catch (err) { setError(err.message); }
  };
  return (
    <div className="expansion-page">
      <h1 className="ui-page-title"><Sprout /> Harvest planner</h1>
      <p className="ui-page-sub">Plan a harvest, compare sale options, and find matching buyer requests.</p>
      <form className="ui-card ui-form-grid" onSubmit={submit}>
        <label className="ui-field"><span>Crop</span><select required value={form.cropId} onChange={set('cropId')}><option value="">Choose crop</option>{crops.data?.map((crop) => <option key={crop.id} value={crop.id}>{crop.name}</option>)}</select></label>
        <label className="ui-field"><span>Expected kg</span><input required type="number" min="0.1" step="0.1" value={form.expectedKg} onChange={set('expectedKg')} /></label>
        <label className="ui-field"><span>Harvest start</span><input required type="date" value={form.startsOn} onChange={set('startsOn')} /></label>
        <label className="ui-field"><span>Harvest end</span><input required type="date" min={form.startsOn} value={form.endsOn} onChange={set('endsOn')} /></label>
        <label className="ui-field"><span>District</span><input required maxLength="80" value={form.district} onChange={set('district')} /></label>
        <label className="ui-field"><span>Farm notebook season</span><select value={form.seasonId} onChange={set('seasonId')}><option value="">No season</option>{seasons.data?.filter((season) => season.crop?.id === form.cropId).map((season) => <option key={season.id} value={season.id}>{season.name}</option>)}</select></label>
        <div className="ui-span-2">
          <button className="ui-btn ui-btn-primary" disabled={busy}>{editing ? 'Update harvest plan' : 'Save harvest plan'}</button>{' '}
          {!editing && <button type="button" className="ui-btn ui-btn-outline" onClick={() => setNotice(saveDraft(key, form) ? 'Unsent draft saved on this device.' : 'This device could not save the draft.')}>Save offline draft</button>}
          {editing && <button type="button" className="ui-btn ui-btn-outline" onClick={() => { setEditing(''); setForm(readDraft(key) || blank(user)); }}>Cancel edit</button>}
          {notice && <p role="status">{notice}</p>}
          {error && <p role="alert">{error}</p>}
        </div>
      </form>
      {plans.loading && <LoadingState />}
      {plans.error && <ErrorState error={plans.error} onRetry={plans.reload} />}
      {plans.data?.length === 0 && <EmptyState title="No harvest plans yet" />}
      {plans.data?.length > 0 && <section className="ui-card">
        <label className="ui-field"><span>Your harvest plans</span><select value={selected} onChange={(e) => setSelected(e.target.value)}><option value="">Choose a plan to compare</option>{plans.data.map((item) => <option key={item._id} value={item._id}>{item.crop.name} · {item.district} · {fmtDate(item.startsOn)}</option>)}</select></label>
        {plan && <div>
          <button className="ui-btn ui-btn-ghost" onClick={() => { setEditing(plan._id); setForm(formFor(plan)); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Edit plan</button>
          <button className="ui-btn ui-btn-ghost" onClick={remove}>Delete plan</button>
          <button className="ui-btn ui-btn-outline" onClick={() => onNavigate('marketplace', { kind: 'PRODUCE', harvest: formFor(plan) })}>Prepare produce listing</button>
        </div>}
      </section>}
      {plan && <Comparison key={plan._id + plan.updatedAt} plan={plan} onNavigate={onNavigate} />}
    </div>
  );
};

const Comparison = ({ plan, onNavigate }) => {
  const [costs, setCosts] = useState({});
  const comparison = useApi(() => api(`/harvest/${plan._id}/compare`, { method: 'POST', body: { costs } }));
  const update = (id, field, value) => setCosts((current) => ({ ...current, [id]: { ...current[id], [field]: value } }));
  if (comparison.loading && !comparison.data) return <LoadingState />;
  if (!comparison.data) return <ErrorState error={comparison.error} onRetry={comparison.reload} />;
  const { options, matches, forecast, forecastDate, advisoryUrl } = comparison.data;
  return <>
    <form className="ui-card" onSubmit={(e) => { e.preventDefault(); comparison.reload(); }}>
      <h2 className="ui-card-title">Estimated sale proceeds</h2>
      <p className="ui-page-sub">Enter transport and fees per option. Enter zero when there is no cost.</p>
      {options.map((option) => <div className="ui-form-grid expansion-option" key={option.id}>
        <div className="ui-span-2"><strong>{option.name}</strong> · {option.type} · {option.source} · {option.date ? fmtDate(option.date) : 'Date unavailable'}<br />{option.pricePerKg == null ? 'Price unavailable' : `${inr(option.pricePerKg, { decimals: 2 })}/kg`} · {option.net == null ? 'Proceeds unavailable' : `${inr(option.net)} estimated net`}</div>
        {['transport', 'fees'].map((field) => <label className="ui-field" key={field}><span>{field === 'fees' ? 'Fees' : 'Transport'} (₹)</span><input type="number" min="0" step="0.01" value={costs[option.id]?.[field] ?? ''} onChange={(e) => update(option.id, field, e.target.value)} /></label>)}
        {option.book && <button type="button" className="ui-btn ui-btn-outline" onClick={() => onNavigate('procurement', { centerId: option.id, harvest: formFor(plan) })}>Prepare booking at {option.name}</button>}
      </div>)}
      {comparison.error && <p role="alert">{comparison.error.message}</p>}
      <button className="ui-btn ui-btn-primary" disabled={comparison.loading}>Compare proceeds</button>
    </form>
    <section className="ui-card">
      <h2 className="ui-card-title">Matching buyer requests</h2>
      {!matches.length && <p>No open requests match this crop, district, and harvest timing.</p>}
      {matches.map((match) => <p key={match.id}>{match.remainingKg} kg · {match.place} · needed by {fmtDate(match.neededBy)}{' '}<button className="ui-btn ui-btn-outline" onClick={() => onNavigate('marketplace', { kind: 'WANTED', wantedId: match.id })}>Open buyer request</button></p>)}
    </section>
    <section className="ui-card">
      <h2 className="ui-card-title">Harvest weather</h2>
      <p>{forecast ? `${forecast.rainChancePercent}% chance of rain on ${fmtDate(forecastDate)}. Updated ${new Date(forecast.fetchedAt).toLocaleString('en-IN')}.${forecast.rainChancePercent >= 50 ? ' Rain is likely during this window.' : ''}` : 'Forecast unavailable for this district and harvest date.'}</p>
      <a href={advisoryUrl} target="_blank" rel="noreferrer">Find your official IMD district advisory</a>
    </section>
  </>;
};
