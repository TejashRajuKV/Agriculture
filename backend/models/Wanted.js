import mongoose from 'mongoose';

const offerSchema = new mongoose.Schema(
  {
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    sellerName: String,
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing', required: true },
    quantityKg: { type: Number, required: true, min: 0.1 },
    pricePerKg: { type: Number, required: true, min: 0 }, // the listing's price when the offer was made
    message: String,
    status: { type: String, enum: ['PENDING', 'ACCEPTED', 'REJECTED', 'WITHDRAWN'], default: 'PENDING' },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' }
  },
  { timestamps: true }
);

// A buyer's request: "I need this much of this crop by this date". Farmers answer with their own listings.
const wantedSchema = new mongoose.Schema(
  {
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    buyerName: String,
    buyerType: String,
    crop: { type: mongoose.Schema.Types.ObjectId, ref: 'Crop', required: true },
    cropName: String,
    quantityKg: { type: Number, required: true, min: 1 },
    remainingKg: { type: Number, required: true, min: 0 },
    maxPricePerKg: { type: Number, min: 0 },
    neededBy: { type: String, required: true }, // 'YYYY-MM-DD'
    place: String, // where it is needed, e.g. "Bengaluru, Karnataka"
    deliveryAddress: { type: String, required: true },
    notes: String,
    status: { type: String, enum: ['OPEN', 'FULFILLED', 'CANCELLED'], default: 'OPEN' },
    offers: [offerSchema]
  },
  { timestamps: true }
);
wantedSchema.index({ status: 1, neededBy: 1 });
wantedSchema.index({ buyer: 1, createdAt: -1 });

export default mongoose.model('WantedRequest', wantedSchema);
