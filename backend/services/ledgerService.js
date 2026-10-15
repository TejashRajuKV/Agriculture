import { FarmSeason, LedgerEntry, ExpenseCategories, IncomeCategories } from '../models/Ledger.js';
import Crop from '../models/Crop.js';
import ProcurementRecord from '../models/ProcurementRecord.js';
import Payment from '../models/Payment.js';
import Order from '../models/Order.js';
import FpoLot from '../models/FpoLot.js';
import { Roles } from '../models/User.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/httpError.js';
import * as v from '../utils/validate.js';
import { todayIST, addDays } from '../utils/dates.js';

const KG_PER_UNIT = { kg: 1, quintal: 100, ton: 1000 };
const round2 = (n) => Math.round(n * 100) / 100;
const MAX_AMOUNT = 100000000;
const people = [Roles.FARMER, Roles.FPO];

const need = (user) => {
  if (!people.includes(user.role)) throw forbidden('The farm ledger is for farmers and FPOs');
};

const seasonDoc = async (user, id) => {
  const s = await FarmSeason.findOne({ _id: v.objectId(id, 'season id'), user: user._id });
  if (!s) throw notFound('Season not found');
  return s;
};

// ---------------------------------------------------------------------------
// Money that AgriLoop already knows about is added at read time, not copied into the ledger,
// so it can never be entered twice. Only money actually received counts as income.
// ---------------------------------------------------------------------------
const agriloopIncome = async (user, season) => {
  const to = season.endDate || todayIST();
  const items = [];

  const records = await ProcurementRecord.find({ farmer: user._id, crop: season.crop, date: { $gte: season.startDate, $lte: to }, acceptedQuantity: { $gt: 0 } }).select('_id date acceptedQuantity totalAmount recordNumber');
  const paid = new Set((await Payment.find({ procurement: { $in: records.map((r) => r._id) }, status: 'PAID' }).select('procurement')).map((p) => String(p.procurement)));
  for (const r of records) {
    if (!paid.has(String(r._id))) continue;
    items.push({ source: 'PROCUREMENT', label: `Sold at a procurement centre (${r.recordNumber})`, date: r.date, amount: round2(r.totalAmount), kg: r.acceptedQuantity });
  }

  const orders = await Order.find({
    seller: user._id,
    'item.crop': season.crop,
    status: 'DELIVERED',
    paymentStatus: 'PAID',
    updatedAt: { $gte: new Date(`${season.startDate}T00:00:00+05:30`), $lt: new Date(`${addDays(to, 1)}T00:00:00+05:30`) }
  }).select('orderNumber quantity item.unit totalAmount updatedAt');
  for (const o of orders) {
    items.push({
      source: 'ORDER',
      label: `Marketplace order ${o.orderNumber}`,
      date: o.updatedAt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
      amount: round2(o.totalAmount),
      kg: o.quantity * (KG_PER_UNIT[o.item.unit] || 1)
    });
  }
  // What an FPO paid out to this farmer for produce they put into a collective lot of this crop
  const lots = await FpoLot.find({ crop: season.crop, 'payouts.farmer': user._id }).select('cropName payouts');
  for (const lot of lots) {
    for (const p of lot.payouts) {
      if (String(p.farmer) !== String(user._id)) continue;
      const date = new Date(p.at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      if (date < season.startDate || date > to) continue;
      items.push({ source: 'FPO', label: 'Paid out by your FPO for the collective lot', date, amount: round2(p.amount), kg: p.kg });
    }
  }
  return items;
};

const summarise = async (user, season) => {
  const entries = await LedgerEntry.find({ season: season._id }).sort({ date: -1, createdAt: -1 });
  const auto = await agriloopIncome(user, season);

  const expenses = entries.filter((e) => e.kind === 'EXPENSE');
  const manualIncome = entries.filter((e) => e.kind === 'INCOME');
  const totalCost = expenses.reduce((s, e) => s + e.amount, 0);
  const manualIn = manualIncome.reduce((s, e) => s + e.amount, 0);
  const autoIn = auto.reduce((s, e) => s + e.amount, 0);
  const income = manualIn + autoIn;
  const soldKg = manualIncome.reduce((s, e) => s + (e.kg || 0), 0) + auto.reduce((s, e) => s + (e.kg || 0), 0);

  const byCategory = {};
  expenses.forEach((e) => { byCategory[e.category] = round2((byCategory[e.category] || 0) + e.amount); });

  return {
    id: String(season._id),
    name: season.name,
    crop: { id: String(season.crop), name: season.cropName },
    acres: season.acres,
    startDate: season.startDate,
    endDate: season.endDate || null,
    status: season.status,
    totals: {
      cost: round2(totalCost),
      income: round2(income),
      incomeFromAgriloop: round2(autoIn),
      profit: round2(income - totalCost),
      costPerAcre: round2(totalCost / season.acres),
      profitPerAcre: round2((income - totalCost) / season.acres),
      soldKg: Math.round(soldKg),
      // Only when sale weights are known for all income; otherwise a per-kg price would mislead
      realisedPricePerKg: soldKg > 0 ? round2(income / soldKg) : null,
      costPerKgSold: soldKg > 0 ? round2(totalCost / soldKg) : null
    },
    costByCategory: byCategory,
    agriloopIncome: auto,
    entries: entries.map((e) => ({ id: String(e._id), kind: e.kind, category: e.category, amount: e.amount, kg: e.kg ?? null, date: e.date, note: e.note || '' }))
  };
};

// ---------------------------------------------------------------------------
export const listSeasons = async (user) => {
  need(user);
  const seasons = await FarmSeason.find({ user: user._id }).sort({ startDate: -1 });
  return Promise.all(seasons.map((s) => summarise(user, s)));
};

export const createSeason = async (user, body = {}) => {
  need(user);
  const crop = await Crop.findById(v.objectId(body.cropId, 'crop id'));
  if (!crop) throw notFound('Crop not found');
  const startDate = v.isoDate(body.startDate || todayIST(), 'Start date');
  if (startDate > addDays(todayIST(), 30)) throw badRequest('The start date cannot be more than a month ahead');
  const acres = v.number(body.acres, 'Acres', { min: 0.1, max: 100000 });
  const name = v.optionalString(body.name, 'Name', { max: 80 }) || `${crop.name}, from ${startDate}`;
  if ((await FarmSeason.countDocuments({ user: user._id, status: 'OPEN' })) >= 12) throw conflict('Close an older season before opening more (12 open at a time)');
  const s = await FarmSeason.create({ user: user._id, name, crop: crop._id, cropName: crop.name, acres, startDate });
  return summarise(user, s);
};

export const closeSeason = async (user, id, body = {}) => {
  const s = await seasonDoc(user, id);
  const endDate = v.isoDate(body.endDate || todayIST(), 'End date');
  if (endDate < s.startDate) throw badRequest('The end date cannot be before the start');
  const updated = await FarmSeason.findOneAndUpdate({ _id: s._id, status: 'OPEN' }, { $set: { status: 'CLOSED', endDate } }, { new: true });
  if (!updated) throw conflict('This season is already closed');
  return summarise(user, updated);
};

export const deleteSeason = async (user, id) => {
  const s = await seasonDoc(user, id);
  await LedgerEntry.deleteMany({ season: s._id });
  await s.deleteOne();
  return { deleted: true };
};

export const addEntry = async (user, id, body = {}) => {
  const s = await seasonDoc(user, id);
  if (s.status === 'CLOSED') throw conflict('This season is closed. Open a new one to add more.');
  const kind = v.oneOf(body.kind, 'Type', ['EXPENSE', 'INCOME']);
  const category = v.oneOf(body.category, 'Category', kind === 'EXPENSE' ? ExpenseCategories : IncomeCategories);
  const amount = v.number(body.amount, 'Amount (₹)', { min: 0.01, max: MAX_AMOUNT });
  const date = v.isoDate(body.date || todayIST(), 'Date');
  if (date > addDays(todayIST(), 1)) throw badRequest('The date cannot be in the future');
  if (date < addDays(s.startDate, -60)) throw badRequest('That date is long before the season began');
  const kg = body.kg === undefined || body.kg === '' || body.kg === null ? undefined : v.number(body.kg, 'Weight sold (kg)', { min: 0.1, max: 100000000 });
  if (kind === 'EXPENSE' && kg !== undefined) throw badRequest('Weight only applies to sales');
  const e = await LedgerEntry.create({ user: user._id, season: s._id, kind, category, amount, kg, date, note: v.optionalString(body.note, 'Note', { max: 140 }) });
  return { id: String(e._id), season: await summarise(user, s) };
};

export const deleteEntry = async (user, id, entryId) => {
  const s = await seasonDoc(user, id);
  const res = await LedgerEntry.deleteOne({ _id: v.objectId(entryId, 'entry id'), season: s._id });
  if (!res.deletedCount) throw notFound('Entry not found');
  return { season: await summarise(user, s) };
};
