import mongoose from 'mongoose';

const contributionSchema = new mongoose.Schema(
  {
    farmer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: String,
    kg: { type: Number, required: true, min: 0.1 },
    grade: { type: String, enum: ['A', 'B', 'C', 'UNGRADED'], default: 'UNGRADED' },
    note: String
  },
  { _id: false }
);

const payoutSchema = new mongoose.Schema(
  {
    farmer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: String,
    kg: Number,
    amount: Number,
    round: Number, // which settlement this came from
    at: { type: Date, default: Date.now }
  },
  { _id: false }
);

// Members pool their produce into one lot, the FPO sells it as a single listing, and what buyers pay is
// split back per member by the kilograms each put in.
const lotSchema = new mongoose.Schema(
  {
    fpo: { type: mongoose.Schema.Types.ObjectId, ref: 'Fpo', required: true },
    admin: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    crop: { type: mongoose.Schema.Types.ObjectId, ref: 'Crop', required: true },
    cropName: String,
    contributions: [contributionSchema],
    status: { type: String, enum: ['DRAFT', 'LISTED', 'CANCELLED'], default: 'DRAFT' },
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing' },
    pricePerKg: Number,
    // Money already handed to members, counted against what buyers have paid so far
    settledGross: { type: Number, default: 0 },
    feePercent: { type: Number, default: 0 },
    feeKept: { type: Number, default: 0 },
    rounds: { type: Number, default: 0 },
    payouts: [payoutSchema],
    notes: String,
    traceToken: String
  },
  { timestamps: true }
);
lotSchema.index({ fpo: 1, createdAt: -1 });
lotSchema.index({ 'contributions.farmer': 1 });
lotSchema.index({ traceToken: 1 }, { unique: true, sparse: true });

export default mongoose.model('FpoLot', lotSchema);
