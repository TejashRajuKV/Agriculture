import Listing from '../models/Listing.js';
import Order from '../models/Order.js';
import { conflict, notFound } from '../utils/httpError.js';
import * as v from '../utils/validate.js';

export const reorder = async (user, id) => {
  const previous = await Order.findOne({ _id: v.objectId(id, 'order'), buyer: user._id }).lean();
  if (!previous) throw notFound('Order not found');
  const filter = { kind: 'PRODUCE', status: 'ACTIVE', quantityAvailable: { $gt: 0 }, seller: { $ne: user._id } };
  const current = await Listing.findOne({ ...filter, _id: previous.listing }).lean();
  const alternatives = current || !previous.item.crop ? [] : await Listing.find({ ...filter, crop: previous.item.crop }).sort({ updatedAt: -1 }).limit(12).lean();
  const view = (listing) => ({ id: listing._id, title: listing.title, unit: listing.unit, pricePerUnit: listing.pricePerUnit, available: listing.quantityAvailable, minimum: listing.minOrderQuantity });
  return { current: current ? view(current) : null, alternatives: alternatives.map(view), quantity: previous.quantity, unit: previous.item.unit, address: previous.deliveryAddress, notes: previous.notes };
};

export const openIssue = async (user, id, body) => {
  const filter = { _id: v.objectId(id, 'order'), $or: [{ buyer: user._id }, { seller: user._id }] };
  if (!await Order.exists(filter)) throw notFound('Order not found');
  const issue = {
    kind: v.oneOf(body.kind, 'Issue type', ['LATE_DELIVERY', 'SHORT_QUANTITY', 'QUALITY']),
    description: v.requiredString(body.description, 'Issue description', { max: 500 }),
    status: 'OPEN',
    openedAt: new Date()
  };
  const order = await Order.findOneAndUpdate({ ...filter, 'issue.status': { $exists: false } }, { $set: { issue } }, { new: true });
  if (!order) throw conflict('This order already has an issue record');
  return order.issue;
};

export const listIssues = async () => {
  const orders = await Order.find({ 'issue.status': { $exists: true } }).select('orderNumber item.title issue').sort({ 'issue.openedAt': -1 }).limit(100).lean();
  return orders.map((order) => ({ id: order._id, number: order.orderNumber, title: order.item.title, issue: order.issue }));
};

export const resolveIssue = async (id, body) => {
  const resolution = v.requiredString(body.resolution, 'Resolution', { max: 500 });
  const order = await Order.findOneAndUpdate({ _id: v.objectId(id, 'order'), 'issue.status': 'OPEN' }, { $set: { 'issue.status': 'RESOLVED', 'issue.resolution': resolution, 'issue.resolvedAt': new Date() } }, { new: true });
  if (!order) throw notFound('Open issue not found');
  return order.issue;
};
