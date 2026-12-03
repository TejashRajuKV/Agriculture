import Crop from '../models/Crop.js';
import HarvestPlan from '../models/HarvestPlan.js';
import Listing from '../models/Listing.js';
import ProcurementCenter from '../models/ProcurementCenter.js';
import Wanted from '../models/Wanted.js';
import { FarmSeason } from '../models/Ledger.js';
import { csvMarket } from './agmarknetCsv.js';
import { advisoryUrl, rainForecast } from './weatherService.js';
import { addDays, todayIST } from '../utils/dates.js';
import { badRequest, notFound } from '../utils/httpError.js';
import * as v from '../utils/validate.js';

export const toPricePerKg = (price, unit) => {
  const kg = { kg: 1, quintal: 100, ton: 1000 }[unit];
  return Number.isFinite(price) && price >= 0 && kg ? price / kg : null;
};
export const netProceeds = (kg, pricePerKg, transport, fees) =>
  [kg, pricePerKg, transport, fees].every(Number.isFinite)
    ? Math.round((kg * pricePerKg - transport - fees) * 100) / 100
    : null;

export const matchesDemand = (plan, request, today) =>
  request.status === 'OPEN' && String(request.crop) === String(plan.crop) && request.remainingKg > 0 &&
  request.neededBy >= today && request.neededBy >= plan.startsOn &&
  String(request.place || '').split(',').some((part) => part.trim().toLowerCase() === plan.district.trim().toLowerCase());

const fields = async (user, body) => {
  const crop = v.objectId(body.cropId, 'crop');
  if (!await Crop.exists({ _id: crop })) throw badRequest('Choose an available crop');
  const startsOn = v.isoDate(body.startsOn, 'Harvest start');
  const endsOn = v.isoDate(body.endsOn, 'Harvest end');
  if (endsOn < startsOn) throw badRequest('Harvest end must be on or after the start');
  const season = body.seasonId ? v.objectId(body.seasonId, 'season') : null;
  if (season && !await FarmSeason.exists({ _id: season, user: user._id, crop })) throw badRequest('Choose one of your seasons for this crop');
  return { crop, season, startsOn, endsOn, expectedKg: v.number(body.expectedKg, 'Expected kg', { min: 0.1, max: 10000000 }), district: v.requiredString(body.district, 'District', { max: 80 }) };
};

const ownerFilter = (user, id) => ({ owner: user._id, _id: v.objectId(id, 'harvest plan') });
const populate = (query) => query.populate('crop', 'name agmarknetName').select('-owner -creationKey -__v');
export const listPlans = (user) => populate(HarvestPlan.find({ owner: user._id }).sort({ startsOn: 1 }).limit(100));
export const getPlan = async (user, id) => {
  const plan = await populate(HarvestPlan.findOne(ownerFilter(user, id)));
  if (!plan) throw notFound('Harvest plan not found');
  return plan;
};

export const createPlan = async (user, body) => {
  const creationKey = v.requiredString(body.creationKey, 'Creation key', { max: 80 });
  const key = { owner: user._id, creationKey };
  const existing = await HarvestPlan.findOne(key);
  if (existing) return getPlan(user, String(existing._id));
  const data = await fields(user, body);
  try {
    const plan = await HarvestPlan.findOneAndUpdate(key, { $setOnInsert: data }, { upsert: true, new: true });
    return getPlan(user, String(plan._id));
  } catch (error) {
    if (error.code !== 11000) throw error;
    const plan = await HarvestPlan.findOne(key);
    return getPlan(user, String(plan._id));
  }
};
export const updatePlan = async (user, id, body) => {
  await getPlan(user, id);
  const plan = await populate(HarvestPlan.findOneAndUpdate(ownerFilter(user, id), await fields(user, body), { new: true }));
  if (!plan) throw notFound('Harvest plan not found');
  return plan;
};
export const deletePlan = async (user, id) => {
  if (!(await HarvestPlan.deleteOne(ownerFilter(user, id))).deletedCount) throw notFound('Harvest plan not found');
  return { deleted: true };
};

export const harvestReference = async (user, id, crop) => {
  if (!id) return undefined;
  const plan = await HarvestPlan.exists({ ...ownerFilter(user, id), crop });
  if (!plan) throw badRequest('Choose one of your harvest plans for this crop');
  return plan._id;
};

export const opportunities = async (user, id, body = {}) => {
  const plan = await getPlan(user, id);
  const crop = plan.crop._id;
  const today = todayIST();
  const [centres, listings, requests] = await Promise.all([
    ProcurementCenter.find({ status: 'ACTIVE', crops: crop }).limit(25).lean(),
    Listing.find({ kind: 'PRODUCE', status: 'ACTIVE', crop, quantityAvailable: { $gt: 0 } }).sort({ updatedAt: -1 }).limit(5).lean(),
    Wanted.find({ status: 'OPEN', crop, neededBy: { $gte: today } }).sort({ neededBy: 1 }).lean()
  ]);
  const references = [
    ...centres.map((centre) => ({ id: String(centre._id), name: centre.name, source: 'Procurement centre', date: centre.pricesUpdatedAt, type: 'Centre offer', pricePerKg: centre.cropPrices.find((p) => String(p.crop) === String(crop))?.pricePerKg ?? null, book: true })),
    ...listings.map((listing) => ({ id: String(listing._id), name: listing.title, source: 'AgriLoop marketplace', date: listing.updatedAt, type: 'Asking price', pricePerKg: toPricePerKg(listing.pricePerUnit, listing.unit) }))
  ];
  const benchmark = csvMarket.getCrop(plan.crop.agmarknetName || plan.crop.name);
  if (benchmark) references.push({ id: 'benchmark', name: plan.crop.name, source: 'AGMARKNET CSV, all-India', date: benchmark.asOf, type: 'Historical benchmark', pricePerKg: toPricePerKg(benchmark.price, 'quintal') });
  const cost = (value, name) => value === '' || value == null ? null : v.number(value, name, { min: 0, max: 100000000 });
  const options = references.map((option) => {
    const input = body.costs?.[option.id];
    const transport = cost(input?.transport, 'Transport');
    const fees = cost(input?.fees, 'Fees');
    return { ...option, transport, fees, net: netProceeds(plan.expectedKg, option.pricePerKg, transport, fees) };
  }).sort((a, b) => (b.net ?? -Infinity) - (a.net ?? -Infinity));
  const matches = requests.filter((request) => matchesDemand({ crop, startsOn: plan.startsOn, district: plan.district }, request, today))
    .slice(0, 12).map(({ _id, cropName, remainingKg, neededBy, place, maxPricePerKg }) => ({ id: _id, cropName, remainingKg, neededBy, place, maxPricePerKg }));
  const forecastDate = plan.startsOn < today ? today : plan.startsOn;
  const forecast = forecastDate <= plan.endsOn && forecastDate <= addDays(today, 3) && user.location?.label
    ?.split(',').some((part) => part.trim().toLowerCase() === plan.district.toLowerCase())
    ? await rainForecast(user.location.lat, user.location.lng, forecastDate) : null;
  return { options, matches, forecast, forecastDate, advisoryUrl };
};
