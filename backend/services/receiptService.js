import crypto from 'crypto';
import ProcurementBooking from '../models/ProcurementBooking.js';
import ProcurementRecord from '../models/ProcurementRecord.js';
import Payment from '../models/Payment.js';
import { conflict, notFound } from '../utils/httpError.js';
import * as v from '../utils/validate.js';

// A receipt for one procurement lot: what was weighed, how it graded, its moisture, the price and the payment.
// The farmer can share it as a link (for a lender or a dispute). The link holds a long random token, shows only the
// farmer's first name and code, and reads the centre's record live, so it cannot be edited by whoever holds it.
const DONE = ['ACCEPTED', 'PARTIALLY_ACCEPTED', 'REJECTED', 'COMPLETED'];

const view = (record, booking, payment) => ({
  recordNumber: record.recordNumber,
  date: record.date,
  centre: { name: booking.center.name, district: booking.center.district, state: booking.center.state },
  crop: booking.crop.name,
  farmer: { firstName: String(booking.farmer.name || '').split(' ')[0], code: booking.farmer.farmerCode || null },
  tokenNumber: booking.tokenNumber,
  declaredKg: record.declaredQuantity,
  weighedKg: record.weighedQuantity ?? null,
  acceptedKg: record.acceptedQuantity ?? null,
  rejectedKg: record.rejectedQuantity ?? null,
  grade: record.qualityGrade || null,
  moisturePct: record.moisturePct ?? null,
  moistureLimitPct: record.moistureLimitPct ?? null,
  moistureWithinLimit: record.moisturePct != null && record.moistureLimitPct != null ? record.moisturePct <= record.moistureLimitPct : null,
  notes: record.qualityNotes || '',
  pricePerKg: record.pricePerKg ?? null,
  totalAmount: record.totalAmount ?? null,
  photo: record.photo || null,
  payment: payment ? { status: payment.status, paidAt: payment.paidAt || null, reference: payment.status === 'PAID' ? payment.transactionRef || null : null, simulated: payment.provider === 'SIMULATED' } : null,
  weighedAt: record.weighedAt || null,
  decidedAt: record.qualityCheckedAt || null,
  completedAt: record.completedAt || null
});

const loadOwned = async (user, bookingId) => {
  const booking = await ProcurementBooking.findById(v.objectId(bookingId, 'booking id')).populate('center', 'name district state').populate('crop', 'name').populate('farmer', 'name farmerCode');
  if (!booking || String(booking.farmer._id) !== String(user._id)) throw notFound('Booking not found');
  const record = await ProcurementRecord.findOne({ booking: booking._id });
  if (!record || !DONE.includes(record.status)) throw conflict('The receipt is ready once the centre has recorded the quality decision');
  return { booking, record };
};

export const receiptForOwner = async (user, bookingId) => {
  const { booking, record } = await loadOwned(user, bookingId);
  const payment = await Payment.findOne({ procurement: record._id });
  return { ...view(record, booking, payment), shared: Boolean(record.receiptToken) };
};

// Makes (or returns) the share link. Only the farmer who owns the lot can.
export const createLink = async (user, bookingId) => {
  const { record } = await loadOwned(user, bookingId);
  let token = record.receiptToken;
  if (!token) {
    token = crypto.randomBytes(18).toString('base64url');
    const set = await ProcurementRecord.findOneAndUpdate({ _id: record._id, receiptToken: { $exists: false } }, { $set: { receiptToken: token, receiptSharedAt: new Date() } }, { new: true });
    if (!set) token = (await ProcurementRecord.findById(record._id)).receiptToken; // someone else made it a moment ago
  }
  return { token, path: `/?receipt=${token}` };
};

export const revokeLink = async (user, bookingId) => {
  const { record } = await loadOwned(user, bookingId);
  await ProcurementRecord.updateOne({ _id: record._id }, { $unset: { receiptToken: 1, receiptSharedAt: 1 } });
  return { shared: false };
};

// Public: anyone holding the link
export const receiptByToken = async (token) => {
  if (typeof token !== 'string' || token.length < 20 || token.length > 60) throw notFound('This receipt link is not valid');
  const record = await ProcurementRecord.findOne({ receiptToken: token });
  if (!record) throw notFound('This receipt link is not valid or sharing was stopped');
  const booking = await ProcurementBooking.findById(record.booking).populate('center', 'name district state').populate('crop', 'name').populate('farmer', 'name farmerCode');
  const payment = await Payment.findOne({ procurement: record._id });
  return view(record, booking, payment);
};
