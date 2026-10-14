import mongoose from 'mongoose';

export const ExpenseCategories = ['SEED', 'FERTILISER', 'PESTICIDE', 'LABOUR', 'MACHINERY', 'IRRIGATION', 'TRANSPORT', 'LAND_RENT', 'INTEREST', 'OTHER'];
export const IncomeCategories = ['SALE', 'RESIDUE_SALE', 'SUBSIDY', 'OTHER'];

// One crop on one piece of land for one season. Costs and income are tracked against it.
const seasonSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true }, // e.g. "Tomato, Kharif 2026"
    crop: { type: mongoose.Schema.Types.ObjectId, ref: 'Crop', required: true },
    cropName: String,
    acres: { type: Number, required: true, min: 0.1 },
    startDate: { type: String, required: true }, // 'YYYY-MM-DD'
    endDate: String, // set when the season is closed
    status: { type: String, enum: ['OPEN', 'CLOSED'], default: 'OPEN' }
  },
  { timestamps: true }
);
seasonSchema.index({ user: 1, startDate: -1 });

const entrySchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    season: { type: mongoose.Schema.Types.ObjectId, ref: 'FarmSeason', required: true },
    kind: { type: String, enum: ['EXPENSE', 'INCOME'], required: true },
    category: { type: String, required: true },
    amount: { type: Number, required: true, min: 0.01 },
    kg: { type: Number, min: 0 }, // for sales: how much was sold, so the price per kg can be worked out
    date: { type: String, required: true },
    note: String
  },
  { timestamps: true }
);
entrySchema.index({ season: 1, date: -1 });

export const FarmSeason = mongoose.model('FarmSeason', seasonSchema);
export const LedgerEntry = mongoose.model('LedgerEntry', entrySchema);
