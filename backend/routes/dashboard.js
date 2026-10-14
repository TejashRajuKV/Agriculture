import express from 'express';
import { asyncHandler } from '../utils/httpError.js';
import { requireAuth } from '../middleware/auth.js';
import { getDashboard } from '../services/dashboardService.js';
import { getToday } from '../services/todayService.js';
import { requireRole } from '../middleware/auth.js';
import { Roles } from '../models/User.js';

const router = express.Router();
router.get('/', requireAuth, asyncHandler(async (req, res) => res.json(await getDashboard(req.user))));

router.get('/today', requireAuth, requireRole(Roles.FARMER, Roles.FPO), asyncHandler(async (req, res) => res.json(await getToday(req.user))));

export default router;
