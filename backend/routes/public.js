import express from 'express';
import User from '../models/User.js';
import ProcurementCenter from '../models/ProcurementCenter.js';
import ProcurementRecord from '../models/ProcurementRecord.js';
import Listing from '../models/Listing.js';
import mongoose from 'mongoose';
import { asyncHandler, notFound } from '../utils/httpError.js';
import { ratingFor } from '../services/reviewService.js';
import { receiptByToken } from '../services/receiptService.js';
import { publicTrace } from '../services/fpoLotService.js';

// Real, aggregate-only numbers for the landing page (no personal data)
const router = express.Router();
router.get('/lots/:token', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await publicTrace(req.params.token));
}));

router.get(
  '/stats',
  asyncHandler(async (req, res) => {
    const [farmers, centers, listings, procured] = await Promise.all([
      User.countDocuments({ role: { $in: ['FARMER', 'FPO'] } }),
      ProcurementCenter.countDocuments({ status: 'ACTIVE' }),
      Listing.countDocuments({ kind: { $in: ['PRODUCE', 'RESIDUE'] }, status: 'ACTIVE' }),
      ProcurementRecord.aggregate([{ $match: { status: 'COMPLETED' } }, { $group: { _id: null, kg: { $sum: '$acceptedQuantity' }, lots: { $sum: 1 } } }])
    ]);
    res.set('Cache-Control', 'public, max-age=60');
    res.json({
      farmers,
      procurementCenters: centers,
      activeListings: listings,
      lotsProcured: procured[0]?.lots || 0,
      tonnesProcured: Math.round(((procured[0]?.kg || 0) / 1000) * 10) / 10
    });
  })
);

// A procurement receipt the farmer chose to share (long random token, first name only)
router.get('/receipts/:token', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await receiptByToken(req.params.token));
}));

// A produce listing anyone with the link can see (this is what the WhatsApp share points to).
// Only what a shop window would show: no phone, email, address or account details, and only the seller's first name.
router.get(
  '/listings/:id',
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) throw notFound('This listing is not available');
    const l = await Listing.findOne({ _id: req.params.id, kind: 'PRODUCE', status: 'ACTIVE' }).populate('crop', 'name');
    if (!l) throw notFound('This listing is not available');
    res.set('Cache-Control', 'public, max-age=30');
    res.json({
      id: String(l._id),
      title: l.title,
      crop: l.crop?.name || null,
      description: l.description || '',
      image: l.image || null,
      quantityAvailable: l.quantityAvailable,
      unit: l.unit,
      pricePerUnit: l.pricePerUnit,
      minOrderQuantity: l.minOrderQuantity,
      qualityGrade: l.qualityGrade,
      harvestDate: l.harvestDate || null,
      place: l.location?.label || '',
      seller: { firstName: String(l.sellerName || '').split(' ')[0], type: l.sellerType, rating: await ratingFor(l.seller) }
    });
  })
);

export default router;
