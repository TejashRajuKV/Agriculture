import FpoLot from '../models/FpoLot.js';
import { randomBytes } from 'node:crypto';
import Wanted from '../models/Wanted.js';
import { addDays, daysBetween, todayIST } from '../utils/dates.js';
import Fpo from '../models/Fpo.js';
import Order from '../models/Order.js';
import Listing from '../models/Listing.js';
import Crop from '../models/Crop.js';
import User, { Roles } from '../models/User.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/httpError.js';
import * as v from '../utils/validate.js';
import { notify } from './notificationService.js';
import { createProduceListing } from './marketplaceService.js';

const round2 = (n) => Math.round(n * 100) / 100;
const inr = (n) => `₹${Math.round(n * 100) / 100}`;
const GRADES = ['A', 'B', 'C', 'UNGRADED'];
const MAX_FEE = 15;
const same = (a, b) => String(a?._id || a) === String(b?._id || b);

const myFpo = async (user) => {
  if (user.role !== Roles.FPO) throw forbidden('Only an FPO account can manage lots');
  const fpo = user.fpo ? await Fpo.findById(user.fpo) : null;
  if (!fpo || !same(fpo.admin, user._id)) throw forbidden('You are not the administrator of an FPO');
  return fpo;
};

const loadLot = async (user, id) => {
  const fpo = await myFpo(user);
  const lot = await FpoLot.findById(v.objectId(id, 'lot id'));
  if (!lot || !same(lot.fpo, fpo._id)) throw notFound('Lot not found');
  return { lot, fpo };
};

const totalKg = (lot) => round2(lot.contributions.reduce((s, c) => s + c.kg, 0));
const topGrade = (lot) => {
  const by = {};
  lot.contributions.forEach((c) => { by[c.grade] = (by[c.grade] || 0) + c.kg; });
  return Object.entries(by).sort((a, b) => b[1] - a[1])[0]?.[0] || 'UNGRADED';
};

export const supplyBoard = async (user) => {
  const fpo = await myFpo(user);
  const today = todayIST();
  const firstWeek = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  const [lots, demand] = await Promise.all([
    FpoLot.find({ fpo: fpo._id, status: { $in: ['DRAFT', 'LISTED'] } }).select('crop cropName contributions.kg listing').lean(),
    Wanted.find({ status: 'OPEN', remainingKg: { $gt: 0 }, neededBy: { $gte: today, $lt: addDays(firstWeek, 28) } }).select('crop cropName remainingKg neededBy').lean()
  ]);
  const listings = await Listing.find({ _id: { $in: lots.map((lot) => lot.listing).filter(Boolean) }, status: 'ACTIVE' }).select('quantityAvailable').lean();
  const available = new Map(listings.map((listing) => [String(listing._id), listing.quantityAvailable]));
  const rows = new Map();
  const rowFor = (crop, name, week) => {
    const key = `${crop}:${week}`;
    if (!rows.has(key)) rows.set(key, { cropId: crop, crop: name, week, supplyKg: 0, demandKg: 0 });
    return rows.get(key);
  };
  for (const lot of lots) {
    const kg = lot.listing ? available.get(String(lot.listing)) || 0 : totalKg(lot);
    if (kg) rowFor(lot.crop, lot.cropName, firstWeek).supplyKg += kg;
  }
  for (const request of demand) {
    const week = addDays(firstWeek, Math.floor(daysBetween(firstWeek, request.neededBy) / 7) * 7);
    rowFor(request.crop, request.cropName, week).demandKg += request.remainingKg;
  }
  return [...rows.values()].map((row) => ({ ...row, remainingKg: Math.max(0, round2(row.demandKg - row.supplyKg)) }))
    .sort((a, b) => a.week.localeCompare(b.week) || a.crop.localeCompare(b.crop));
};

export const setTraceLink = async (user, id, enabled) => {
  const { lot } = await loadLot(user, id);
  if (!enabled) {
    await FpoLot.updateOne({ _id: lot._id }, { $unset: { traceToken: '' } });
    return { token: null };
  }
  if (lot.status !== 'LISTED' || !lot.listing) throw conflict('Publish this lot before sharing its trace');
  const updated = await FpoLot.findOneAndUpdate({ _id: lot._id, status: 'LISTED', traceToken: { $exists: false } }, { $set: { traceToken: randomBytes(24).toString('hex') } }, { new: true });
  const shared = updated || await FpoLot.findOne({ _id: lot._id, status: 'LISTED' });
  if (!shared?.traceToken) throw notFound('Lot trace unavailable');
  return { token: shared.traceToken };
};

export const publicTrace = async (token) => {
  if (!/^[a-f0-9]{48}$/.test(token)) throw notFound('Lot trace unavailable');
  const lot = await FpoLot.findOne({ traceToken: token, status: 'LISTED' }).lean();
  if (!lot) throw notFound('Lot trace unavailable');
  const [fpo, orders, listing] = await Promise.all([
    Fpo.findById(lot.fpo).select('location').lean(),
    Order.find({ listing: lot.listing }).select('history.status history.at').lean(),
    Listing.findById(lot.listing).select('createdAt qualityGrade').lean()
  ]);
  const events = orders.flatMap((order) => order.history)
    .filter((event) => ['PICKED_UP', 'DELIVERED'].includes(event.status))
    .map((event) => ({ label: event.status === 'PICKED_UP' ? 'Dispatched' : 'Delivered', at: event.at }));
  if (listing?.createdAt) events.push({ label: 'Published', at: listing.createdAt });
  events.sort((a, b) => a.at - b.at);
  return { lotId: `LOT-${lot._id}`, crop: lot.cropName, district: fpo?.location?.split(',').at(-2)?.trim() || null, grade: listing?.qualityGrade || topGrade(lot), events };
};

// What buyers have actually paid for this lot (delivered and paid orders), counted when the lot is read
const salesOf = async (lot) => {
  if (!lot.listing) return { soldKg: 0, received: 0, orders: 0 };
  const orders = await Order.find({ listing: lot.listing, status: 'DELIVERED', paymentStatus: 'PAID' }).select('quantity item.unit totalAmount');
  const KG = { kg: 1, quintal: 100, ton: 1000 };
  return {
    soldKg: round2(orders.reduce((s, o) => s + o.quantity * (KG[o.item?.unit] || 1), 0)),
    received: round2(orders.reduce((s, o) => s + o.totalAmount, 0)),
    orders: orders.length
  };
};

export const lotView = async (lot, user) => {
  const sales = await salesOf(lot);
  const listing = lot.listing ? await Listing.findById(lot.listing).select('status quantityAvailable quantityListed') : null;
  const total = totalKg(lot);
  const mine = user ? lot.contributions.find((c) => same(c.farmer, user._id)) : null;
  const payable = round2(Math.max(0, sales.received - lot.settledGross));
  return {
    id: String(lot._id),
    traceToken: lot.traceToken || null,
    crop: { id: String(lot.crop), name: lot.cropName },
    status: lot.status,
    totalKg: total,
    grade: topGrade(lot),
    contributions: lot.contributions.map((c) => ({ farmerId: String(c.farmer), name: c.name, kg: c.kg, grade: c.grade, note: c.note || '', sharePercent: total ? round2((c.kg / total) * 100) : 0 })),
    listingId: lot.listing ? String(lot.listing) : null,
    listingStatus: listing?.status || null,
    stockLeftKg: listing ? listing.quantityAvailable : null,
    pricePerKg: lot.pricePerKg ?? null,
    soldKg: sales.soldKg,
    ordersPaid: sales.orders,
    received: sales.received,
    settledGross: round2(lot.settledGross),
    waitingToPay: payable,
    feeKept: round2(lot.feeKept),
    rounds: lot.rounds,
    payouts: lot.payouts.map((p) => ({ farmerId: String(p.farmer), name: p.name, kg: p.kg, amount: p.amount, round: p.round, at: p.at })),
    // A member only sees their own line
    mine: mine ? { kg: mine.kg, grade: mine.grade, sharePercent: total ? round2((mine.kg / total) * 100) : 0, paid: round2(lot.payouts.filter((p) => same(p.farmer, user._id)).reduce((s, p) => s + p.amount, 0)) } : null,
    notes: lot.notes || '',
    createdAt: lot.createdAt
  };
};

// ---------------------------------------------------------------------------
export const listLots = async (user) => {
  const fpo = await myFpo(user);
  const lots = await FpoLot.find({ fpo: fpo._id }).sort({ createdAt: -1 }).limit(50);
  return Promise.all(lots.map((l) => lotView(l, user)));
};

// For a member: the lots they put produce into, with only their own line of the money
export const myLots = async (user) => {
  const lots = await FpoLot.find({ 'contributions.farmer': user._id }).sort({ createdAt: -1 }).limit(50);
  return Promise.all(lots.map(async (l) => {
    const view = await lotView(l, user);
    return { id: view.id, crop: view.crop, status: view.status, totalKg: view.totalKg, soldKg: view.soldKg, pricePerKg: view.pricePerKg, mine: view.mine, fpoName: (await Fpo.findById(l.fpo).select('name'))?.name };
  }));
};

export const createLot = async (user, body = {}) => {
  const fpo = await myFpo(user);
  const crop = await Crop.findById(v.objectId(body.cropId, 'crop id'));
  if (!crop) throw notFound('Crop not found');
  if ((await FpoLot.countDocuments({ fpo: fpo._id, status: 'DRAFT' })) >= 20) throw conflict('Too many draft lots. List or cancel some first.');
  const lot = await FpoLot.create({ fpo: fpo._id, admin: user._id, crop: crop._id, cropName: crop.name, notes: v.optionalString(body.notes, 'Notes', { max: 200 }) });
  return lotView(lot, user);
};

export const addContribution = async (user, id, body = {}) => {
  const { lot, fpo } = await loadLot(user, id);
  if (lot.status !== 'DRAFT') throw conflict('This lot is already listed. Contributions are locked.');
  const farmerId = v.objectId(body.farmerId, 'farmer id');
  if (!fpo.members.some((m) => same(m.farmer, farmerId))) throw badRequest('That farmer is not a member of your FPO');
  const farmer = await User.findById(farmerId).select('name');
  const kg = v.number(body.kg, 'Weight (kg)', { min: 0.1, max: 10000000 });
  const grade = v.oneOf(body.grade || 'UNGRADED', 'Grade', GRADES);
  const entry = { farmer: farmerId, name: farmer?.name, kg, grade, note: v.optionalString(body.note, 'Note', { max: 100 }) };
  // One line per member: adding again replaces it
  const replaced = await FpoLot.findOneAndUpdate({ _id: lot._id, status: 'DRAFT', 'contributions.farmer': farmerId }, { $set: { 'contributions.$': entry } }, { new: true });
  const updated = replaced || (await FpoLot.findOneAndUpdate({ _id: lot._id, status: 'DRAFT', 'contributions.farmer': { $ne: farmerId } }, { $push: { contributions: entry } }, { new: true }));
  if (!updated) throw conflict('This lot just changed. Reload and try again.');
  return lotView(updated, user);
};

export const removeContribution = async (user, id, farmerId) => {
  const { lot } = await loadLot(user, id);
  const updated = await FpoLot.findOneAndUpdate({ _id: lot._id, status: 'DRAFT' }, { $pull: { contributions: { farmer: v.objectId(farmerId, 'farmer id') } } }, { new: true });
  if (!updated) throw conflict('Contributions are locked once a lot is listed');
  return lotView(updated, user);
};

// Turns the lot into one marketplace listing under the FPO's name. Buyers order from it as usual.
export const listLot = async (user, id, body = {}) => {
  const { lot } = await loadLot(user, id);
  if (lot.status !== 'DRAFT') throw conflict('This lot is already listed');
  if (!lot.contributions.length) throw badRequest('Add at least one member contribution first');
  const pricePerKg = v.number(body.pricePerKg, 'Price per kg (₹)', { min: 0.1, max: 100000 });
  const total = totalKg(lot);
  const minOrder = body.minOrderKg === undefined || body.minOrderKg === '' ? Math.min(25, total) : v.number(body.minOrderKg, 'Minimum order (kg)', { min: 1, max: total });

  // Claim the lot first, so two clicks cannot create two listings
  const claimed = await FpoLot.findOneAndUpdate({ _id: lot._id, status: 'DRAFT' }, { $set: { status: 'LISTED', pricePerKg } }, { new: true });
  if (!claimed) throw conflict('This lot is already listed');
  try {
    const listing = await createProduceListing(user, {
      cropId: String(lot.crop),
      quantity: total,
      unit: 'kg',
      pricePerUnit: pricePerKg,
      minOrderQuantity: minOrder,
      qualityGrade: topGrade(lot),
      harvestDate: body.harvestDate,
      title: `${lot.cropName} · FPO lot`,
      description: `Pooled from ${lot.contributions.length} member farmer${lot.contributions.length === 1 ? '' : 's'}. ${v.optionalString(body.description, 'Description', { max: 300 }) || ''}`.trim()
    });
    const done = await FpoLot.findOneAndUpdate({ _id: lot._id }, { $set: { listing: listing.id } }, { new: true });
    for (const c of lot.contributions) {
      notify({ userId: c.farmer, type: 'ORDER_UPDATE', title: `Your ${lot.cropName} is listed for sale`, message: `${c.kg} kg of the FPO's ${total} kg lot, at ${inr(pricePerKg)}/kg. You are paid by your share when buyers pay.`, referenceType: 'fpo', referenceId: lot._id });
    }
    return lotView(done, user);
  } catch (err) {
    await FpoLot.updateOne({ _id: lot._id }, { $set: { status: 'DRAFT' }, $unset: { pricePerKg: 1 } }); // undo the claim
    throw err;
  }
};

export const cancelLot = async (user, id) => {
  const { lot } = await loadLot(user, id);
  if (lot.status === 'LISTED') {
    const sales = await salesOf(lot);
    if (sales.received > 0 || sales.orders > 0) throw conflict('Buyers have already paid for part of this lot. Settle it instead of cancelling.');
    const open = await Order.exists({ listing: lot.listing, status: { $nin: ['CANCELLED', 'DELIVERED'] } });
    if (open) throw conflict('There are open orders on this lot. Finish or cancel them first.');
    await Listing.updateOne({ _id: lot.listing }, { $set: { status: 'CANCELLED' } });
  }
  const updated = await FpoLot.findOneAndUpdate({ _id: lot._id, status: { $in: ['DRAFT', 'LISTED'] } }, { $set: { status: 'CANCELLED' } }, { new: true });
  if (!updated) throw conflict('This lot is already cancelled');
  return lotView(updated, user);
};

// ---------------------------------------------------------------------------
// Paying members. Everything buyers have paid and not yet handed out is split by kilograms contributed,
// after the FPO's service fee (if any). Grade does not change the split. Can be run again as more orders are paid.
// ---------------------------------------------------------------------------
export const settleLot = async (user, id, body = {}) => {
  const { lot } = await loadLot(user, id);
  if (lot.status !== 'LISTED') throw conflict('Only a listed lot can be settled');
  const feePercent = body.feePercent === undefined || body.feePercent === '' ? 0 : v.number(body.feePercent, 'Service fee (%)', { min: 0, max: MAX_FEE });
  const sales = await salesOf(lot);
  const payableGross = round2(sales.received - lot.settledGross);
  if (payableGross <= 0) throw conflict('Nothing new to pay out. Buyers have not paid anything beyond what members already received.');

  const fee = round2((payableGross * feePercent) / 100);
  const distributable = round2(payableGross - fee);
  const total = totalKg(lot);
  // Shares by kg; the rounding remainder goes to the biggest contributor so the shares add up exactly
  const shares = lot.contributions.map((c) => ({ farmer: c.farmer, name: c.name, kg: c.kg, amount: Math.floor(((distributable * c.kg) / total) * 100) / 100 }));
  const remainder = round2(distributable - shares.reduce((s, x) => s + x.amount, 0));
  shares.sort((a, b) => b.kg - a.kg)[0].amount = round2(shares[0].amount + remainder);
  const round = lot.rounds + 1;

  // Claim this settlement: only succeeds if nobody settled meanwhile
  const claimed = await FpoLot.findOneAndUpdate(
    { _id: lot._id, status: 'LISTED', settledGross: lot.settledGross },
    { $set: { settledGross: round2(lot.settledGross + payableGross), feePercent }, $inc: { feeKept: fee, rounds: 1 }, $push: { payouts: { $each: shares.map((s) => ({ ...s, round })) } } },
    { new: true }
  );
  if (!claimed) throw conflict('This lot was just settled by another request. Reload to see the latest.');

  // The FPO's wallet holds what buyers paid (orders credit the seller); move the members' share out of it
  const debited = await User.updateOne({ _id: user._id, walletBalance: { $gte: distributable } }, { $inc: { walletBalance: -distributable } });
  if (!debited.modifiedCount) {
    await FpoLot.updateOne({ _id: lot._id }, { $set: { settledGross: lot.settledGross, feePercent: lot.feePercent }, $inc: { feeKept: -fee, rounds: -1 }, $pull: { payouts: { round } } });
    throw conflict(`The FPO wallet does not hold ${inr(distributable)} to pay out`);
  }
  for (const s of shares) {
    await User.updateOne({ _id: s.farmer }, { $inc: { walletBalance: s.amount } });
    notify({ userId: s.farmer, type: 'PAYMENT_UPDATE', title: `FPO payout · ${inr(s.amount)}`, message: `Your share of the ${lot.cropName} lot (${s.kg} kg of ${total} kg)${fee ? `, after a ${feePercent}% service fee` : ''}.`, referenceType: 'fpo', referenceId: lot._id });
  }
  return { lot: await lotView(claimed, user), paidOut: distributable, feeKept: fee, round };
};
