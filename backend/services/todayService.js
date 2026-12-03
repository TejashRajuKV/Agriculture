import ProcurementBooking from '../models/ProcurementBooking.js';
import Payment from '../models/Payment.js';
import Order from '../models/Order.js';
import Listing from '../models/Listing.js';
import ResiduePool from '../models/ResiduePool.js';
import WantedRequest from '../models/Wanted.js';
import SchemeReminder from '../models/SchemeReminder.js';
import HarvestPlan from '../models/HarvestPlan.js';
import { MachineBooking } from '../models/Machine.js';
import { DELAY_REASONS } from './paymentDelays.js';
import { getGlutAlerts } from './glutService.js';
import { rainForecast } from './weatherService.js';
import { SCHEMES } from './schemeCatalog.js';
import { todayIST, addDays, daysBetween } from '../utils/dates.js';

const HOURS = 3600000;
const inr = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const RANK = { HIGH: 0, MEDIUM: 1, INFO: 2 };
const dayWord = (date, today) => {
  const d = daysBetween(today, date);
  return d === 0 ? 'today' : d === 1 ? 'tomorrow' : `on ${date}`;
};

// One place that answers "what needs me today?", built from the same data the other screens use.
// Each item names the tab where it can be dealt with. Nothing here is invented: no data, no item.
export const getToday = async (user) => {
  const today = todayIST();
  const now = Date.now();
  const items = [];
  const add = (item) => items.push(item);

  const [bookings, payments, orders, reminders, machineOwner, machineRenter, myListings, pools, glut, harvests] = await Promise.all([
    ProcurementBooking.find({ farmer: user._id, active: true, date: { $gte: today } }).sort({ date: 1, slotStart: 1 }).limit(5).populate('center', 'name lat lng').populate('crop', 'name'),
    Payment.find({ farmer: user._id, status: { $ne: 'PAID' } }).populate({ path: 'procurement', select: 'recordNumber' }).limit(20),
    Order.find({ seller: user._id, status: { $in: ['PENDING', 'READY_FOR_PICKUP'] } }).select('orderNumber status item quantity').limit(20),
    SchemeReminder.find({ user: user._id, sentAt: null, remindOn: { $lte: addDays(today, 7) } }).sort({ remindOn: 1 }).limit(5),
    MachineBooking.find({ owner: user._id, status: 'REQUESTED', date: { $gte: today } }).select('machineName renterName date').limit(10),
    MachineBooking.find({ renter: user._id, status: 'ACCEPTED', date: { $gte: today, $lte: addDays(today, 2) } }).select('machineName date').limit(5),
    Listing.find({ seller: user._id, kind: 'PRODUCE', status: 'ACTIVE' }).select('crop').limit(100),
    ResiduePool.find({ status: { $in: ['OPEN', 'RESERVED'] }, $or: [{ coordinator: user._id }, { 'members.farmer': user._id }] }).limit(10),
    getGlutAlerts(user).catch(() => ({ alerts: [] })),
    HarvestPlan.find({ owner: user._id, endsOn: { $gte: today }, startsOn: { $lte: addDays(today, 7) } }).sort({ startsOn: 1 }).limit(3).populate('crop', 'name')
  ]);

  for (const plan of harvests) {
    add({ id: `harvest-${plan.id}`, severity: 'INFO', title: `Harvest plan: ${plan.crop?.name || 'Crop'}`, detail: `${plan.expectedKg} kg in ${plan.district} · ${plan.startsOn} to ${plan.endsOn}`, tab: 'harvest', link: { harvestId: plan.id } });
  }

  // Procurement bookings
  for (const b of bookings.slice(0, 2)) {
    const isToday = b.date === today;
    add({
      id: `booking-${b._id}`,
      code: isToday ? 'slotToday' : 'slotLater',
      params: { time: b.slotStart, centre: b.center?.name, token: b.tokenNumber, kg: b.estimatedQuantity, crop: b.crop?.name, date: b.date, hint: isToday && b.queue?.status === 'NOT_JOINED' ? 1 : 0 },
      severity: isToday ? 'HIGH' : 'INFO',
      title: `${isToday ? 'Your slot is today' : `Slot ${dayWord(b.date, today)}`}: ${b.slotStart} at ${b.center?.name}`,
      detail: `Token ${b.tokenNumber} · ${b.estimatedQuantity} kg ${b.crop?.name}.${isToday && b.queue?.status === 'NOT_JOINED' ? ' Press "I\'ve arrived" when you reach the centre.' : ''}`,
      tab: 'procurement',
      link: { bookingId: String(b._id) }
    });
  }

  // Heavy-arrival alerts that hit one of my bookings
  for (const b of bookings) {
    const hit = glut.alerts.find((a) => a.centerId === String(b.center?._id) && a.cropId === String(b.crop?._id) && a.date === b.date);
    if (hit) {
      const alt = [...hit.lighterDays, ...hit.otherCentres.map((c) => c.name)].slice(0, 2).join(' or ');
      add({ id: `glut-${b._id}`, code: 'glut', params: { date: b.date, kg: hit.bookedKg, crop: hit.crop, centre: hit.centerName, ratio: hit.ratio, quieter: alt }, severity: 'MEDIUM', title: `Your ${b.date} slot is on a heavy day`, detail: `${hit.bookedKg} kg of ${hit.crop} booked at ${hit.centerName}, about ${hit.ratio}× the usual. Expect a long wait.${alt ? ` Quieter: ${alt}.` : ''}`, tab: 'procurement' });
    }
  }

  // Rain on a slot day within the next three days: wet produce can fail the moisture check
  const RAIN_LIMIT = 50;
  for (const b of bookings) {
    if (daysBetween(today, b.date) > 3) continue;
    const f = await rainForecast(b.center?.lat, b.center?.lng, b.date);
    if (f && f.rainChancePercent >= RAIN_LIMIT) {
      add({
        id: `rain-${b._id}`,
        code: 'rain',
        params: { date: b.date, pct: f.rainChancePercent, centre: b.center?.name, crop: b.crop?.name },
        severity: 'MEDIUM',
        title: `Rain is likely on ${b.date} (${f.rainChancePercent}%)`,
        detail: `You are due at ${b.center?.name} with ${b.crop?.name}. Cover your produce; wet grain and vegetables can fail the quality check.`,
        tab: 'procurement',
        link: { bookingId: String(b._id) }
      });
    }
  }

  // Payments that need a person
  for (const p of payments) {
    const ageH = (now - new Date(p.processingAt || p.createdAt).getTime()) / HOURS;
    const reason = p.delayCode && DELAY_REASONS[p.delayCode];
    if (p.status === 'FAILED' || reason) {
      add({ id: `pay-${p._id}`, code: 'payHeld', params: { amount: inr(p.amount), reasonCode: p.delayCode || '' }, severity: 'HIGH', title: `Payment of ${inr(p.amount)} is held up`, detail: reason ? `${reason.label}. ${reason.farmerAction}` : `${p.failureReason || 'The transfer failed'}. The centre will retry.`, tab: 'procurement', link: { view: 'payments' } });
    } else if (ageH > 48) {
      add({ id: `pay-${p._id}`, code: 'payStuck', params: { amount: inr(p.amount), days: Math.round(ageH / 24) }, severity: 'MEDIUM', title: `Payment of ${inr(p.amount)} is still processing`, detail: `It has been ${Math.round(ageH / 24)} days. Payments at your centre usually arrive faster; ask the centre if it does not come soon.`, tab: 'procurement', link: { view: 'payments' } });
    }
  }

  // Orders to act on
  const pending = orders.filter((o) => o.status === 'PENDING');
  if (pending.length) add({ id: 'orders-pending', code: 'ordersPending', params: { n: pending.length }, severity: 'HIGH', title: `${pending.length} new order${pending.length === 1 ? '' : 's'} to accept`, detail: pending.slice(0, 3).map((o) => `${o.orderNumber} (${o.quantity} ${o.item.unit} ${o.item.title})`).join(', '), tab: 'orders' });
  const ready = orders.filter((o) => o.status === 'READY_FOR_PICKUP');
  if (ready.length) add({ id: 'orders-ready', code: 'ordersReady', params: { n: ready.length }, severity: 'INFO', title: `${ready.length} order${ready.length === 1 ? '' : 's'} ready for pickup`, detail: 'Keep them ready for the delivery vehicle.', tab: 'orders' });

  // Machines
  if (machineOwner.length) add({ id: 'machine-req', code: 'machineReq', params: { n: machineOwner.length }, severity: 'MEDIUM', title: `${machineOwner.length} machine rental request${machineOwner.length === 1 ? '' : 's'} waiting`, detail: machineOwner.slice(0, 3).map((m) => `${m.renterName} wants ${m.machineName} ${dayWord(m.date, today)}`).join('; '), tab: 'machines' });
  for (const m of machineRenter) add({ id: `machine-${m._id}`, code: 'machineBooked', params: { machine: m.machineName, date: m.date }, severity: 'INFO', title: `${m.machineName} is booked for you ${dayWord(m.date, today)}`, detail: 'Pay the owner directly.', tab: 'machines' });

  // Buyers asking for what I have listed
  const myCrops = [...new Set(myListings.map((l) => String(l.crop)))];
  if (myCrops.length) {
    const wanted = await WantedRequest.find({ status: 'OPEN', neededBy: { $gte: today }, crop: { $in: myCrops }, 'offers.seller': { $ne: user._id } }).select('cropName quantityKg neededBy').limit(5);
    if (wanted.length) add({ id: 'wanted', code: 'wanted', params: { n: wanted.length }, severity: 'MEDIUM', title: `${wanted.length} buyer request${wanted.length === 1 ? '' : 's'} for crops you have listed`, detail: wanted.slice(0, 3).map((w) => `${w.quantityKg} kg ${w.cropName} by ${w.neededBy}`).join('; '), tab: 'marketplace', link: { kind: 'WANTED' } });
  }

  // Village pools
  for (const p of pools) {
    const mine = String(p.coordinator) === String(user._id);
    const total = p.members.reduce((s, m) => s + m.tonnes, 0);
    if (mine && p.status === 'OPEN' && p.bids.some((b) => b.status === 'PENDING') && total >= p.minTonnes) {
      add({ id: `pool-bid-${p._id}`, code: 'poolBids', params: { pool: p.name, n: p.bids.filter((b) => b.status === 'PENDING').length }, severity: 'HIGH', title: `Bids on ${p.name}`, detail: `${p.bids.filter((b) => b.status === 'PENDING').length} waiting for your decision.`, tab: 'marketplace', link: { kind: 'POOLS' } });
    } else if (p.status === 'OPEN') {
      const left = daysBetween(today, p.deadline);
      if (left >= 0 && left <= 3 && total < p.minTonnes) add({ id: `pool-${p._id}`, code: 'poolClosing', params: { pool: p.name, date: p.deadline, t: Math.round((p.minTonnes - total) * 10) / 10 }, severity: 'INFO', title: `${p.name} closes ${left === 0 ? 'today' : `in ${left} day${left === 1 ? '' : 's'}`}`, detail: `${Math.round((p.minTonnes - total) * 10) / 10} t more are needed before buyers can bid.`, tab: 'marketplace', link: { kind: 'POOLS' } });
    } else if (p.status === 'RESERVED') {
      add({ id: `pool-res-${p._id}`, code: 'poolSold', params: { pool: p.name }, severity: 'INFO', title: `${p.name} is sold`, detail: 'Keep your straw ready for the pickup.', tab: 'marketplace', link: { kind: 'POOLS' } });
    }
  }

  // Scheme reminders coming up (the server also sends them as notifications on the day)
  for (const r of reminders) {
    const scheme = SCHEMES.find((s) => s.id === r.schemeId);
    add({ id: `scheme-${r._id}`, code: r.remindOn <= today ? 'schemeDue' : 'schemeSoon', params: { scheme: scheme?.name || '', date: r.remindOn }, severity: r.remindOn <= today ? 'MEDIUM' : 'INFO', title: `${scheme?.name || 'Scheme'} ${r.remindOn <= today ? 'reminder is due' : `reminder ${dayWord(r.remindOn, today)}`}`, detail: r.note || scheme?.tip || '', tab: 'schemes' });
  }

  items.sort((a, b) => RANK[a.severity] - RANK[b.severity]);
  return { date: today, items: items.slice(0, 8), total: items.length };
};
