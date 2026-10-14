import express from 'express';
import { asyncHandler } from '../utils/httpError.js';
import { requireAuth } from '../middleware/auth.js';
import * as ledger from '../services/ledgerService.js';

// Every season and entry belongs to one user; the service checks ownership
const router = express.Router();
router.use(requireAuth);

router.get('/seasons', asyncHandler(async (req, res) => res.json(await ledger.listSeasons(req.user))));
router.post('/seasons', asyncHandler(async (req, res) => res.status(201).json(await ledger.createSeason(req.user, req.body))));
router.post('/seasons/:id/close', asyncHandler(async (req, res) => res.json(await ledger.closeSeason(req.user, req.params.id, req.body))));
router.delete('/seasons/:id', asyncHandler(async (req, res) => res.json(await ledger.deleteSeason(req.user, req.params.id))));
router.post('/seasons/:id/entries', asyncHandler(async (req, res) => res.status(201).json(await ledger.addEntry(req.user, req.params.id, req.body))));
router.delete('/seasons/:id/entries/:entryId', asyncHandler(async (req, res) => res.json(await ledger.deleteEntry(req.user, req.params.id, req.params.entryId))));

export default router;
