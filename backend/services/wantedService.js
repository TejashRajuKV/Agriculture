import WantedRequest from '../models/Wanted.js';
import Listing from '../models/Listing.js';
import Crop from '../models/Crop.js';
import { Roles } from '../models/User.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/httpError.js';
import * as v from '../utils/validate.js';
import { todayIST, addDays, daysBetween } from '../utils/dates.js';
import { notify } from './notificationService.js';
import { createOrder } from './orderService.js';

const KG_PER_UNIT = { kg: 1, quintal: 100, ton: 1000 };
const sellers = [Roles.FARMER, Roles.FPO];
const inr = (n) => `₹${Math.round(n * 100) / 100}`;
const same = (a, b) => String(a?._id || a) === String(b?._id || b);
const kgOf = (listing, qty) => qty * (KG_PER_UNIT[listing.unit] || 1);

export const wantedView = (w, user) => {
  const mine = user && same(w.buyer, user._id);
  const daysLeft = daysBetween(todayIST(), w.neededBy);
  return {
    id: String(w._id),
    buyer: { id: String(w.buyer), name: w.buyerName, type: w.buyerType || null },
    crop: { id: String(w.crop), name: w.cropName },
    quantityKg: w.quantityKg,
    remainingKg: w.remainingKg,
    maxPricePerKg: w.maxPricePerKg ?? null,
    neededBy: w.neededBy,
    daysLeft,
    expired: w.status === 'OPEN' && daysLeft < 0,
    place: w.place || '',
    notes: w.notes || '',
    status: w.status,
    mine: Boolean(mine),
    ...(mine ? { deliveryAddress: w.deliveryAddress } : {}),
    // The buyer sees every offer; a seller sees only their own
    offers: w.offers
      .filter((o) => mine || (user && same(o.seller, user._id)))
      .map((o) => ({ id: String(o._id), seller: { id: String(o.seller), name: o.sellerName }, listingId: String(o.listing), quantityKg: o.quantityKg, pricePerKg: o.pricePerKg, message: o.message || '', status: o.status, orderId: o.order ? String(o.order) : null })),
    offerCount: w.offers.filter((o) => o.status === 'PENDING').length,
    createdAt: w.createdAt
  };
};

const load = async (id) => {
  const w = await WantedRequest.findById(v.objectId(id, 'request id'));
  if (!w) throw notFound('Request not found');
  return w;
};

export const getWanted = async (user, id) => {
  const request = await load(id);
  if (!same(request.buyer, user._id) && (request.status !== 'OPEN' || request.neededBy < todayIST())) throw notFound('Buyer request unavailable');
  return wantedView(request, user);
};

export const listWanted = async (user, q = {}) => {
  const filter = q.mine === 'true' ? { buyer: user._id } : { status: 'OPEN', neededBy: { $gte: todayIST() } };
  if (q.cropId) filter.crop = v.objectId(q.cropId, 'crop id');
  const rows = await WantedRequest.find(filter).sort({ neededBy: 1, createdAt: -1 }).limit(100);
  return rows.map((w) => wantedView(w, user));
};

export const createWanted = async (user, body = {}) => {
  if (user.role !== Roles.BUYER) throw forbidden('Only buyers can post requests');
  const crop = await Crop.findById(v.objectId(body.cropId, 'crop id'));
  if (!crop) throw notFound('Crop not found');
  const quantityKg = v.number(body.quantityKg, 'Quantity (kg)', { min: 1, max: 10000000 });
  const neededBy = v.isoDate(body.neededBy, 'Needed by');
  const today = todayIST();
  if (neededBy < today || neededBy > addDays(today, 120)) throw badRequest('Pick a date within the next 120 days');
  const maxPricePerKg = body.maxPricePerKg === undefined || body.maxPricePerKg === '' ? undefined : v.number(body.maxPricePerKg, 'Highest price (₹/kg)', { min: 0.1, max: 100000 });
  if ((await WantedRequest.countDocuments({ buyer: user._id, status: 'OPEN' })) >= 20) throw conflict('You have 20 open requests. Close one first.');
  const w = await WantedRequest.create({
    buyer: user._id, buyerName: user.name, buyerType: user.buyerType, crop: crop._id, cropName: crop.name,
    quantityKg, remainingKg: quantityKg, maxPricePerKg, neededBy,
    place: v.optionalString(body.place || user.location?.label, 'Place', { max: 100 }),
    deliveryAddress: v.requiredString(body.deliveryAddress, 'Delivery address', { min: 5, max: 300 }),
    notes: v.optionalString(body.notes, 'Notes', { max: 300 })
  });
  // Tell sellers who already have this crop listed (the ones who can answer right away)
  const sellerIds = await Listing.distinct('seller', { kind: 'PRODUCE', status: 'ACTIVE', crop: crop._id });
  for (const sellerId of sellerIds.slice(0, 50)) {
    notify({ userId: sellerId, type: 'ORDER_UPDATE', title: `Buyer wants ${crop.name}`, message: `${user.name} needs ${quantityKg} kg by ${neededBy}${maxPricePerKg != null ? `, up to ${inr(maxPricePerKg)}/kg` : ''}. Offer one of your listings.`, referenceType: 'wanted', referenceId: w._id });
  }
  return wantedView(w, user);
};

export const cancelWanted = async (user, id) => {
  const w = await load(id);
  if (!same(w.buyer, user._id)) throw forbidden('Only the buyer can close this request');
  const updated = await WantedRequest.findOneAndUpdate({ _id: w._id, status: 'OPEN' }, { $set: { status: 'CANCELLED' } }, { new: true });
  if (!updated) throw conflict('This request is already closed');
  for (const o of w.offers.filter((x) => x.status === 'PENDING')) {
    notify({ userId: o.seller, type: 'ORDER_UPDATE', title: `Request closed · ${w.cropName}`, message: `${w.buyerName} closed their request for ${w.cropName}.`, referenceType: 'wanted', referenceId: w._id });
  }
  return wantedView(updated, user);
};

export const makeOffer = async (user, id, body = {}) => {
  if (!sellers.includes(user.role)) throw forbidden('Only farmers and FPOs can offer produce');
  const w = await load(id);
  if (w.status !== 'OPEN' || w.neededBy < todayIST()) throw conflict('This request is no longer open');
  const listing = await Listing.findById(v.objectId(body.listingId, 'listing id'));
  if (!listing || listing.kind !== 'PRODUCE' || !same(listing.seller, user._id)) throw notFound('Choose one of your own produce listings');
  if (listing.status !== 'ACTIVE') throw conflict('That listing is not active');
  if (!same(listing.crop, w.crop)) throw badRequest(`This request is for ${w.cropName}; that listing is a different crop`);

  const availableKg = kgOf(listing, listing.quantityAvailable);
  const minKg = kgOf(listing, Math.min(listing.minOrderQuantity || 0, listing.quantityAvailable));
  const quantityKg = v.number(body.quantityKg, 'Quantity (kg)', { min: 0.1, max: w.remainingKg });
  if (quantityKg > availableKg + 1e-9) throw badRequest(`Your listing has only ${availableKg} kg left`);
  if (quantityKg < minKg) throw badRequest(`Your listing's minimum order is ${minKg} kg`);
  // Whole listing units only, so the order the buyer places later matches what was offered
  const units = quantityKg / (KG_PER_UNIT[listing.unit] || 1);
  const pricePerKg = listing.pricePerUnit / (KG_PER_UNIT[listing.unit] || 1);
  if (w.maxPricePerKg != null && pricePerKg > w.maxPricePerKg + 1e-9) throw badRequest(`The buyer will pay at most ${inr(w.maxPricePerKg)}/kg; your listing is ${inr(pricePerKg)}/kg. Lower your listing's price first.`);

  const updated = await WantedRequest.findOneAndUpdate(
    { _id: w._id, status: 'OPEN', offers: { $not: { $elemMatch: { seller: user._id, status: 'PENDING' } } } },
    { $push: { offers: { seller: user._id, sellerName: user.name, listing: listing._id, quantityKg, pricePerKg, message: v.optionalString(body.message, 'Message', { max: 200 }) } } },
    { new: true }
  );
  if (!updated) throw conflict('You already have an offer on this request, or it just closed');
  notify({ userId: w.buyer, type: 'ORDER_UPDATE', title: `Offer for your ${w.cropName} request`, message: `${user.name}: ${quantityKg} kg at ${inr(pricePerKg)}/kg (${units} ${listing.unit}).`, referenceType: 'wanted', referenceId: w._id });
  return wantedView(updated, user);
};

export const withdrawOffer = async (user, id) => {
  const w = await load(id);
  const updated = await WantedRequest.findOneAndUpdate(
    { _id: w._id, offers: { $elemMatch: { seller: user._id, status: 'PENDING' } } },
    { $set: { 'offers.$.status': 'WITHDRAWN' } },
    { new: true }
  );
  if (!updated) throw notFound('You have no pending offer on this request');
  return wantedView(updated, user);
};

export const rejectOffer = async (user, id, offerId) => {
  const w = await load(id);
  if (!same(w.buyer, user._id)) throw forbidden('Only the buyer can answer offers');
  const oid = v.objectId(offerId, 'offer id');
  const updated = await WantedRequest.findOneAndUpdate({ _id: w._id, offers: { $elemMatch: { _id: oid, status: 'PENDING' } } }, { $set: { 'offers.$.status': 'REJECTED' } }, { new: true });
  if (!updated) throw conflict('This offer can no longer be rejected');
  const o = w.offers.id(oid);
  notify({ userId: o.seller, type: 'ORDER_UPDATE', title: `Offer declined · ${w.cropName}`, message: `${w.buyerName} did not take your offer.`, referenceType: 'wanted', referenceId: w._id });
  return wantedView(updated, user);
};

// Accepting places a normal marketplace order for the offered listing, so stock, order tracking,
// delivery and payment all work exactly as they do for any other order.
export const acceptOffer = async (user, id, offerId) => {
  const w = await load(id);
  if (!same(w.buyer, user._id)) throw forbidden('Only the buyer can accept offers');
  const oid = v.objectId(offerId, 'offer id');
  const offer = w.offers.id(oid);
  if (!offer || offer.status !== 'PENDING') throw conflict('This offer can no longer be accepted');
  if (w.status !== 'OPEN') throw conflict('This request is closed');
  if (offer.quantityKg > w.remainingKg + 1e-9) throw conflict(`Only ${w.remainingKg} kg is still needed. Reject this offer or ask for a smaller amount.`);
  const listing = await Listing.findById(offer.listing);
  if (!listing) throw conflict('The listing is gone');

  // Claim the offer first so a double click cannot place two orders
  const claimed = await WantedRequest.findOneAndUpdate(
    { _id: w._id, status: 'OPEN', remainingKg: { $gte: offer.quantityKg }, offers: { $elemMatch: { _id: oid, status: 'PENDING' } } },
    { $set: { 'offers.$.status': 'ACCEPTED' }, $inc: { remainingKg: -offer.quantityKg } },
    { new: true }
  );
  if (!claimed) throw conflict('This offer was just changed. Reload and try again.');

  let order;
  try {
    order = await createOrder(user, {
      listingId: String(listing._id),
      quantity: offer.quantityKg / (KG_PER_UNIT[listing.unit] || 1),
      deliveryAddress: w.deliveryAddress,
      notes: `From your request for ${w.cropName}${w.notes ? `: ${w.notes}` : ''}`
    });
  } catch (err) {
    // The order failed (stock gone, minimum changed): undo the claim
    await WantedRequest.updateOne({ _id: w._id, 'offers._id': oid }, { $set: { 'offers.$.status': 'PENDING' }, $inc: { remainingKg: offer.quantityKg } });
    throw err;
  }
  const final = await WantedRequest.findOneAndUpdate(
    { _id: w._id, 'offers._id': oid },
    { $set: { 'offers.$.order': order.id, ...(claimed.remainingKg <= 0 ? { status: 'FULFILLED' } : {}) } },
    { new: true }
  );
  notify({ userId: offer.seller, type: 'ORDER_UPDATE', title: `Offer accepted · ${order.orderNumber}`, message: `${w.buyerName} ordered ${offer.quantityKg} kg of ${w.cropName}. See Orders.`, referenceType: 'order', referenceId: order.id });
  return { request: wantedView(final, user), order };
};
