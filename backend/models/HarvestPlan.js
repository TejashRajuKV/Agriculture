import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  crop: { type: mongoose.Schema.Types.ObjectId, ref: 'Crop', required: true },
  season: { type: mongoose.Schema.Types.ObjectId, ref: 'FarmSeason' },
  expectedKg: Number,
  startsOn: String,
  endsOn: String,
  district: String,
  creationKey: String
}, { timestamps: true });

schema.index({ owner: 1, startsOn: 1 });
schema.index({ owner: 1, creationKey: 1 }, { unique: true });

export default mongoose.model('HarvestPlan', schema);
