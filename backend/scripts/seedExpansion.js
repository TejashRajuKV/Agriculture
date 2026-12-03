import '../config/env.js';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import Crop from '../models/Crop.js';
import Fpo from '../models/Fpo.js';
import FpoLot from '../models/FpoLot.js';
import HarvestPlan from '../models/HarvestPlan.js';
import { FarmSeason } from '../models/Ledger.js';
import ResiduePool from '../models/ResiduePool.js';
import User from '../models/User.js';
import Wanted from '../models/Wanted.js';
import { listLot } from '../services/fpoLotService.js';
import { addDays, todayIST } from '../utils/dates.js';

export const seedExpansion = async () => {
  if (!['agriloop', 'agriloop_test'].includes(mongoose.connection.name)) throw new Error('Use the AgriLoop demo database');
  const [ravi, buyer, coordinator, tomato] = await Promise.all([
    User.findOne({ email: 'ravi@agriloop.demo' }),
    User.findOne({ email: 'buyer.hotel@agriloop.demo' }),
    User.findOne({ email: 'fpo.mandya@agriloop.demo' }),
    Crop.findOne({ name: 'Tomato' })
  ]);
  if (!ravi || !buyer || !coordinator?.fpo || !tomato) throw new Error('Run the base demo seed first');
  const fpo = await Fpo.findById(coordinator.fpo);
  const season = await FarmSeason.findOne({ user: ravi._id, crop: tomato._id });
  const today = todayIST();
  const names = { harvest: 'demo-mandya-tomato', demand: 'Expansion demo: firm tomatoes in reusable crates.' };
  await HarvestPlan.updateOne({ owner: ravi._id, creationKey: names.harvest }, {
    $setOnInsert: { crop: tomato._id, season: season?._id, expectedKg: 350, startsOn: addDays(today, 1), endsOn: addDays(today, 3), district: 'Mandya' }
  }, { upsert: true });
  await Wanted.updateOne({ buyer: buyer._id, notes: names.demand }, {
    $setOnInsert: {
      crop: tomato._id, cropName: tomato.name, buyerName: buyer.name, buyerType: buyer.buyerType, quantityKg: 450,
      remainingKg: 450, maxPricePerKg: 28, neededBy: addDays(today, 3), place: 'Mandya, Karnataka', deliveryAddress: 'Demo produce collection desk, Mandya, Karnataka'
    }
  }, { upsert: true });
  const lot = await FpoLot.findOneAndUpdate({ fpo: fpo._id, notes: 'Expansion demo: market-ready tomatoes' }, {
    $setOnInsert: { admin: coordinator._id, crop: tomato._id, cropName: tomato.name, contributions: [{ farmer: ravi._id, name: ravi.name, kg: 350, grade: 'A' }] }
  }, { upsert: true, new: true });
  if (lot.status === 'DRAFT') await listLot(coordinator, String(lot._id), { pricePerKg: 25, minOrderKg: 20 });
  const members = [{ farmer: coordinator._id, name: coordinator.name, tonnes: 4 }];
  for (const scenario of [
    { name: 'Mandya weighed residue demo', date: today, proof: { measuredKg: 3880, destination: 'Demo biomass collection hub', weighedAt: new Date(), confirmedAt: new Date() } },
    { name: 'Mandya reschedule pickup demo', date: addDays(today, 1), proof: {} }
  ]) {
    const bid = { _id: new mongoose.Types.ObjectId(), buyer: buyer._id, buyerName: buyer.name, pricePerTon: 1400, pickupDate: scenario.date, status: 'ACCEPTED' };
    await ResiduePool.updateOne({ coordinator: coordinator._id, name: scenario.name }, {
      $setOnInsert: {
        coordinatorName: coordinator.name, residue: 'Paddy straw', district: 'Mandya', state: 'Karnataka', village: 'Kikkeri', minTonnes: 4,
        deadline: today, members, lockedMembers: members, bids: [bid], acceptedBid: bid._id, status: 'RESERVED',
        pickup: { date: scenario.date, from: '09:00', to: '12:00', scheduledAt: new Date(), collector: buyer._id, ...scenario.proof }
      }
    }, { upsert: true });
  }
};

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await mongoose.connect(process.env.MONGODB_URI);
  try {
    await seedExpansion();
    console.log('Harvest, buyer demand, FPO lot, and residue pickup demo records are ready.');
  } finally {
    await mongoose.disconnect();
  }
}
