import express from 'express';
import { asyncHandler } from '../utils/httpError.js';
import { requireAuth } from '../middleware/auth.js';
import * as wanted from '../services/wantedService.js';

// Role checks live in the service
const router = express.Router();
router.use(requireAuth);

router.get('/', asyncHandler(async (req, res) => res.json(await wanted.listWanted(req.user, req.query))));
router.get('/:id', asyncHandler(async (req, res) => res.json(await wanted.getWanted(req.user, req.params.id))));
router.post('/', asyncHandler(async (req, res) => res.status(201).json(await wanted.createWanted(req.user, req.body))));
router.post('/:id/cancel', asyncHandler(async (req, res) => res.json(await wanted.cancelWanted(req.user, req.params.id))));
router.post('/:id/offers', asyncHandler(async (req, res) => res.status(201).json(await wanted.makeOffer(req.user, req.params.id, req.body))));
router.delete('/:id/offers/mine', asyncHandler(async (req, res) => res.json(await wanted.withdrawOffer(req.user, req.params.id))));
router.post('/:id/offers/:offerId/accept', asyncHandler(async (req, res) => res.json(await wanted.acceptOffer(req.user, req.params.id, req.params.offerId))));
router.post('/:id/offers/:offerId/reject', asyncHandler(async (req, res) => res.json(await wanted.rejectOffer(req.user, req.params.id, req.params.offerId))));

export default router;
