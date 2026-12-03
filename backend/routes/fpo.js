import express from 'express';
import { asyncHandler } from '../utils/httpError.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { Roles } from '../models/User.js';
import * as fpo from '../services/fpoService.js';
import * as lots from '../services/fpoLotService.js';

const router = express.Router();
router.use(requireAuth);
const admin = requireRole(Roles.FPO);

router.get('/overview', admin, asyncHandler(async (req, res) => res.json(await fpo.overview(req.user))));
router.post('/members', admin, asyncHandler(async (req, res) => res.status(201).json(await fpo.addMember(req.user, req.body))));
router.delete('/members/:farmerId', admin, asyncHandler(async (req, res) => res.json(await fpo.removeMember(req.user, req.params.farmerId))));

// Collective lots: members pool produce, the FPO sells it as one listing, money is split back by kilograms
router.get('/lots', admin, asyncHandler(async (req, res) => res.json(await lots.listLots(req.user))));
router.get('/supply-board', admin, asyncHandler(async (req, res) => res.json(await lots.supplyBoard(req.user))));
router.post('/lots/:id/trace-link', admin, asyncHandler(async (req, res) => res.json(await lots.setTraceLink(req.user, req.params.id, true))));
router.delete('/lots/:id/trace-link', admin, asyncHandler(async (req, res) => res.json(await lots.setTraceLink(req.user, req.params.id, false))));
router.post('/lots', admin, asyncHandler(async (req, res) => res.status(201).json(await lots.createLot(req.user, req.body))));
router.post('/lots/:id/contributions', admin, asyncHandler(async (req, res) => res.json(await lots.addContribution(req.user, req.params.id, req.body))));
router.delete('/lots/:id/contributions/:farmerId', admin, asyncHandler(async (req, res) => res.json(await lots.removeContribution(req.user, req.params.id, req.params.farmerId))));
router.post('/lots/:id/list', admin, asyncHandler(async (req, res) => res.json(await lots.listLot(req.user, req.params.id, req.body))));
router.post('/lots/:id/settle', admin, asyncHandler(async (req, res) => res.json(await lots.settleLot(req.user, req.params.id, req.body))));
router.post('/lots/:id/cancel', admin, asyncHandler(async (req, res) => res.json(await lots.cancelLot(req.user, req.params.id))));
// A member's own view
router.get('/my-lots', requireRole(Roles.FARMER), asyncHandler(async (req, res) => res.json(await lots.myLots(req.user))));

export default router;
