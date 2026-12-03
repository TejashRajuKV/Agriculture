import React, { useState } from 'react';
import { api } from '../../utils/apiClient.js';
import { useApi } from '../../utils/hooks.js';
import { addDaysIso, fmtDate, fmtDateTime, qty, todayIST } from '../../utils/format.js';

export const PickupPanel = ({ pool, bid, user, busy, act }) => {
  const pickup = pool.pickup;
  const active = pool.status === 'RESERVED';
  const [editing, setEditing] = useState(false);
  const [kg, setKg] = useState('');
  const [destination, setDestination] = useState('');
  const endpoint = `/pools/${pool.id}/pickup`;
  const { data: weather } = useApi(() => pickup?.date && active ? api(`${endpoint}/weather`) : null, [pickup?.date, active]);
  return <section className="pickup-panel">
    {pickup && <>
      <h4>Residue pickup</h4>
      <p>{fmtDate(pickup.date)} · {pickup.from}–{pickup.to} IST · Collector: {pickup.collector === pool.coordinator.id ? pool.coordinator.name : bid.buyerName}</p>
      {pickup.balerBooking && <p>Accepted baler booking linked.</p>}
      {active && <p>{weather?.forecast ? `${weather.forecast.rainChancePercent}% chance of rain. Updated ${fmtDateTime(weather.forecast.fetchedAt)}.${weather.forecast.rainChancePercent >= 50 ? ' Consider rescheduling.' : ''}` : 'Pickup forecast unavailable.'}{weather?.advisoryUrl && <> <a href={weather.advisoryUrl} target="_blank" rel="noreferrer">Find your IMD district advisory</a></>}</p>}
      {pickup.weighedAt && <p>Pledged {qty(pool.totalTonnes * 1000)} · Measured {qty(pickup.measuredKg)} · {pickup.destination} · {pickup.confirmedAt ? 'Weight confirmed' : 'Awaiting weight confirmation'}</p>}
    </>}
    {active && !pickup?.weighedAt && <>
      <button type="button" className="ui-btn ui-btn-outline ui-btn-sm" onClick={() => setEditing(!editing)}>{editing ? 'Close scheduling form' : pickup ? 'Reschedule pickup' : 'Schedule measured pickup'}</button>
      {editing && <ScheduleForm pool={pool} bid={bid} endpoint={endpoint} act={act} busy={busy} onSaved={() => setEditing(false)} />}
    </>}
    {active && pickup?.collector === user.id && !pickup.weighedAt && <form className="ui-form-grid" onSubmit={(e) => { e.preventDefault(); act(`${endpoint}/weigh`, { method: 'POST', body: { measuredKg: kg, destination } }, 'Pickup weight recorded.'); }}>
      <label className="ui-field"><span>Measured kilograms</span><input required type="number" min="0.1" step="0.1" value={kg} onChange={(e) => setKg(e.target.value)} /></label>
      <label className="ui-field"><span>Collection destination</span><input required maxLength={100} value={destination} onChange={(e) => setDestination(e.target.value)} /></label>
      <button className="ui-btn ui-btn-primary ui-btn-sm" disabled={busy || pickup.date > todayIST()}>Record measured weight</button>
    </form>}
    {active && pool.isCoordinator && pickup?.weighedAt && !pickup.confirmedAt && <button type="button" className="ui-btn ui-btn-primary ui-btn-sm" disabled={busy} onClick={() => act(`${endpoint}/confirm`, { method: 'POST' }, 'Collection weight confirmed.')}>Confirm measured weight</button>}
  </section>;
};

const ScheduleForm = ({ pool, bid, endpoint, act, busy, onSaved }) => {
  const pickup = pool.pickup;
  const [form, setForm] = useState({ date: pickup?.date || (bid.pickupDate >= todayIST() ? bid.pickupDate : todayIST()), from: pickup?.from || '09:00', to: pickup?.to || '12:00', collector: pickup?.collector === pool.coordinator.id ? 'COORDINATOR' : 'BIDDER', balerBookingId: pickup?.balerBooking || '' });
  const { data: balers } = useApi(async () => {
    if (!pool.isCoordinator) return [];
    const [bookings, machines] = await Promise.all([api('/machines/bookings?as=renter'), api('/machines?type=BALER')]);
    return bookings.filter((booking) => booking.status === 'ACCEPTED' && machines.some((machine) => machine.id === booking.machineId));
  });
  const set = (field) => (e) => setForm((current) => ({ ...current, [field]: e.target.value, ...(field === 'date' ? { balerBookingId: '' } : {}) }));
  return <form className="ui-form-grid" onSubmit={async (e) => {
    e.preventDefault();
    if (await act(endpoint, { method: 'PUT', body: form }, 'Pickup window saved.')) onSaved();
  }}>
    <label className="ui-field"><span>Pickup day</span><input type="date" required min={todayIST()} max={addDaysIso(todayIST(), 60)} value={form.date} onChange={set('date')} /></label>
    <label className="ui-field"><span>Window start</span><input type="time" required value={form.from} onChange={set('from')} /></label>
    <label className="ui-field"><span>Window end</span><input type="time" required value={form.to} onChange={set('to')} /></label>
    <label className="ui-field"><span>Assigned collector</span><select value={form.collector} onChange={set('collector')}><option value="BIDDER">{bid.buyerName}</option><option value="COORDINATOR">{pool.coordinator.name}</option></select></label>
    {pool.isCoordinator && <label className="ui-field"><span>Accepted baler booking</span><select value={form.balerBookingId} onChange={set('balerBookingId')}><option value="">No linked booking</option>{balers?.filter((booking) => booking.date === form.date).map((booking) => <option value={booking.id} key={booking.id}>{booking.machineName}</option>)}</select></label>}
    <button className="ui-btn ui-btn-primary ui-btn-sm" disabled={busy}>Save pickup window</button>
  </form>;
};
