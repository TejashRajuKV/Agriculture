import mongoose from 'mongoose';

// A buyer's rating of a seller after an order was delivered and paid. One per order, written once.
const reviewSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    buyerFirstName: String,
    crop: String,
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: String,
    // Set by an admin for abuse or fake reviews. Hidden reviews stop counting toward the seller's rating and are not listed.
    hidden: { type: Boolean, default: false },
    hiddenReason: String
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export default mongoose.model('Review', reviewSchema);
