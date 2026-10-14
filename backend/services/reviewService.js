import mongoose from 'mongoose';
import Review from '../models/Review.js';
import Order from '../models/Order.js';
import { Roles } from '../models/User.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/httpError.js';
import * as v from '../utils/validate.js';
import { notify } from './notificationService.js';

const round1 = (n) => Math.round(n * 10) / 10;

// { average, count } per seller; sellers with no reviews are simply absent
export const sellerRatings = async (sellerIds) => {
  if (!sellerIds.length) return new Map();
  const rows = await Review.aggregate([
    // Aggregations do not cast ids the way find() does, so make sure they are ObjectIds
    { $match: { seller: { $in: sellerIds.map((id) => new mongoose.Types.ObjectId(String(id))) }, hidden: { $ne: true } } },
    { $group: { _id: '$seller', avg: { $avg: '$rating' }, count: { $sum: 1 } } }
  ]);
  return new Map(rows.map((r) => [String(r._id), { average: round1(r.avg), count: r.count }]));
};

export const ratingFor = async (sellerId) => (await sellerRatings([sellerId])).get(String(sellerId)) || { average: null, count: 0 };

export const reviewOrder = async (user, orderId, body = {}) => {
  if (user.role !== Roles.BUYER) throw forbidden('Only the buyer can review an order');
  const order = await Order.findById(v.objectId(orderId, 'order id'));
  if (!order || String(order.buyer) !== String(user._id)) throw notFound('Order not found');
  if (order.status !== 'DELIVERED' || order.paymentStatus !== 'PAID') throw conflict('You can review an order once it has been delivered and paid');
  const rating = v.number(body.rating, 'Rating', { min: 1, max: 5, integer: true });
  const comment = v.optionalString(body.comment, 'Comment', { max: 200 });
  let review;
  try {
    review = await Review.create({ order: order._id, seller: order.seller, buyer: user._id, buyerFirstName: String(user.name).split(' ')[0], crop: order.item?.title, rating, comment });
  } catch (err) {
    if (err?.code === 11000) throw conflict('You already reviewed this order');
    throw err;
  }
  notify({ userId: order.seller, type: 'ORDER_UPDATE', title: `New rating: ${rating} of 5`, message: `${review.buyerFirstName} rated order ${order.orderNumber}.${comment ? ` "${comment}"` : ''}`, referenceType: 'order', referenceId: order._id });
  return { id: String(review._id), rating, comment: comment || '', seller: await ratingFor(order.seller) };
};

export const reviewsForOrders = async (orderIds) => {
  const rows = await Review.find({ order: { $in: orderIds } });
  return new Map(rows.map((r) => [String(r.order), { rating: r.rating, comment: r.comment || '' }]));
};

// Recent public reviews of a seller (first names only)
export const sellerReviews = async (sellerId) => {
  const id = v.objectId(sellerId, 'seller id');
  const rows = await Review.find({ seller: id, hidden: { $ne: true } }).sort({ createdAt: -1 }).limit(10);
  return { ...(await ratingFor(id)), reviews: rows.map((r) => ({ rating: r.rating, comment: r.comment || '', buyer: r.buyerFirstName, item: r.crop, at: r.createdAt })) };
};
