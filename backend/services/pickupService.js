import ResiduePool from '../models/ResiduePool.js';
import User, { Roles } from '../models/User.js';
import { Machine, MachineBooking } from '../models/Machine.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/httpError.js';
import { addDays, todayIST } from '../utils/dates.js';
import * as v from '../utils/validate.js';
import { notify } from './notificationService.js';
import { advisoryUrl, rainForecast } from './weatherService.js';

const same = (a, b) => String(a) === String(b);
const detail = async (user, id) => {
  const pool = await ResiduePool.findById(v.objectId(id, 'pool'));
  if (!pool) throw notFound('Pool not found');
  const bid = pool.acceptedBid && pool.bids.id(pool.acceptedBid);
  const coordinator = same(user._id, pool.coordinator);
  if (!bid || (!coordinator && !same(user._id, bid.buyer))) throw notFound('Pickup not found');
  return { pool, bid, coordinator };
};
const windowTime = (value) => {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw badRequest('Enter a time in HH:MM format');
  return value;
};

export const schedulePickup = async (user, id, body) => {
  const { pool, bid } = await detail(user, id);
  const date = v.isoDate(body.date, 'Pickup date');
  if (date < todayIST() || date > addDays(todayIST(), 60)) throw badRequest('Choose a pickup date in the next 60 days');
  const from = windowTime(body.from);
  const to = windowTime(body.to);
  if (from >= to) throw badRequest('Pickup end must be after pickup start');
  const collector = v.oneOf(body.collector, 'Collector', ['BIDDER', 'COORDINATOR']) === 'BIDDER' ? bid.buyer : pool.coordinator;
  let balerBooking;
  if (body.balerBookingId) {
    const booking = await MachineBooking.findOne({ _id: v.objectId(body.balerBookingId, 'Baler booking'), renter: pool.coordinator, date, status: 'ACCEPTED' });
    if (!booking || !await Machine.exists({ _id: booking.machine, type: 'BALER' })) throw badRequest('Choose an accepted baler booking for this pickup date');
    balerBooking = booking._id;
  }
  const pickup = { date, from, to, collector, balerBooking, scheduledAt: new Date() };
  const updated = await ResiduePool.findOneAndUpdate({ _id: pool._id, status: 'RESERVED', 'pickup.weighedAt': { $exists: false } }, { $set: { pickup } }, { new: true });
  if (!updated) throw conflict('Only reserved pickups without a weigh record can be scheduled');
  const action = pool.pickup?.date ? 'rescheduled' : 'scheduled';
  await Promise.all([pool.coordinator, bid.buyer].map((userId) => notify({ userId, type: 'SYSTEM', title: `Pickup ${action}: ${pool.name}`, message: `${date}, ${from}–${to} IST`, referenceType: 'pool', referenceId: pool._id })));
  return updated.pickup;
};

export const weighPickup = async (user, id, body) => {
  const { pool } = await detail(user, id);
  if (!same(pool.pickup?.collector, user._id)) throw forbidden('Only the assigned collector can record the weight');
  if (pool.pickup.date > todayIST()) throw conflict('Record weight on or after the scheduled pickup day');
  const measuredKg = v.number(body.measuredKg, 'Measured kilograms', { min: 0.1, max: 10000000 });
  const destination = v.requiredString(body.destination, 'Destination', { max: 100 });
  const updated = await ResiduePool.findOneAndUpdate({ _id: pool._id, status: 'RESERVED', 'pickup.scheduledAt': pool.pickup.scheduledAt, 'pickup.weighedAt': { $exists: false } }, { $set: { 'pickup.measuredKg': measuredKg, 'pickup.destination': destination, 'pickup.weighedAt': new Date() } }, { new: true });
  if (!updated) throw conflict('Pickup has changed or already been weighed');
  await notify({ userId: pool.coordinator, title: `Confirm collected weight: ${pool.name}`, message: `${measuredKg} kg recorded at pickup.`, referenceType: 'pool', referenceId: pool._id });
  return updated.pickup;
};

export const confirmPickup = async (user, id) => {
  const { pool, coordinator } = await detail(user, id);
  if (!coordinator) throw forbidden('Only the coordinator can confirm weight');
  const updated = await ResiduePool.findOneAndUpdate({ _id: pool._id, status: 'RESERVED', 'pickup.weighedAt': { $type: 'date' }, 'pickup.confirmedAt': { $exists: false } }, { $set: { 'pickup.confirmedAt': new Date() } }, { new: true });
  if (!updated) throw conflict('No new weigh record to confirm');
  return updated.pickup;
};

export const pickupWeather = async (user, id) => {
  const { pool } = await detail(user, id);
  const date = pool.pickup?.date;
  const coordinator = await User.findById(pool.coordinator).select('location').lean();
  const location = coordinator?.location;
  const sameDistrict = location?.label?.split(',').some((part) => part.trim().toLowerCase() === pool.district.toLowerCase());
  const forecast = date && date >= todayIST() && date <= addDays(todayIST(), 3) && sameDistrict ? await rainForecast(location.lat, location.lng, date) : null;
  return { date, forecast, advisoryUrl };
};

export const circularity = async (user) => {
  if (![Roles.ADMIN, Roles.FPO].includes(user.role)) throw forbidden('Only FPOs and admins can see circularity reporting');
  const access = user.role === Roles.ADMIN ? {} : { coordinator: user._id };
  const groups = await ResiduePool.aggregate([
    { $match: { ...access, status: { $ne: 'CANCELLED' }, 'pickup.date': { $exists: true } } },
    { $group: {
      _id: { district: '$district', residue: '$residue', destination: { $ifNull: ['$pickup.destination', 'Pending'] } },
      confirmedKg: { $sum: { $cond: [{ $ifNull: ['$pickup.confirmedAt', false] }, '$pickup.measuredKg', 0] } },
      overdue: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'RESERVED'] }, { $lt: ['$pickup.date', todayIST()] }, { $not: [{ $ifNull: ['$pickup.weighedAt', false] }] }] }, 1, 0] } },
      paid: { $sum: { $cond: [{ $eq: ['$status', 'COLLECTED'] }, 1, 0] } },
      pendingPayment: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'RESERVED'] }, { $ifNull: ['$pickup.confirmedAt', false] }] }, 1, 0] } }
    } },
    { $sort: { '_id.district': 1, '_id.residue': 1, '_id.destination': 1 } }
  ]);
  return groups.map(({ _id, ...metrics }) => ({ ..._id, ...metrics }));
};

export const reportCsv = (rows) => {
  const cell = (value) => {
    const text = String(value ?? '');
    return `"${(/^[\s]*[=+@-]/.test(text) ? "'" + text : text).replaceAll('"', '""')}"`;
  };
  const fields = ['district', 'residue', 'destination', 'confirmedKg', 'overdue', 'paid', 'pendingPayment'];
  return [fields.join(','), ...rows.map((row) => fields.map((field) => cell(row[field])).join(','))].join('\r\n');
};
