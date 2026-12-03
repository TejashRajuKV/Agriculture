import express from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { Roles } from '../models/User.js';
import { asyncHandler } from '../utils/httpError.js';
import * as harvest from '../services/harvestService.js';

const router = express.Router();
router.use(requireAuth, requireRole(Roles.FARMER, Roles.FPO));
router.get('/', asyncHandler(async (req, res) => res.json(await harvest.listPlans(req.user))));
router.post('/', asyncHandler(async (req, res) => res.status(201).json(await harvest.createPlan(req.user, req.body))));
router.get('/:id', asyncHandler(async (req, res) => res.json(await harvest.getPlan(req.user, req.params.id))));
router.put('/:id', asyncHandler(async (req, res) => res.json(await harvest.updatePlan(req.user, req.params.id, req.body))));
router.delete('/:id', asyncHandler(async (req, res) => res.json(await harvest.deletePlan(req.user, req.params.id))));
router.post('/:id/compare', asyncHandler(async (req, res) => res.json(await harvest.opportunities(req.user, req.params.id, req.body))));
export default router;
