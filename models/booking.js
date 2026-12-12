const mongoose = require("mongoose");
const { MAX_BOOKING_NIGHTS } = require("../utils/bookingDates.js");

const { Schema } = mongoose;

const listingSnapshotSchema = new Schema({
  title: { type: String, required: true },
  location: { type: String, required: true },
  country: { type: String, required: true },
  imageUrl: { type: String, required: true },
}, { _id: false });

const bookingSchema = new Schema({
  listing: {
    type: Schema.Types.ObjectId,
    ref: "Listing",
    required: true,
    index: true,
  },
  guest: {
    type: Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  },
  host: {
    type: Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  },
  checkIn: { type: Date, required: true },
  checkOut: { type: Date, required: true },
  guests: { type: Number, required: true, min: 1, max: 30 },
  nightlyPrice: { type: Number, required: true, min: 0 },
  nights: { type: Number, required: true, min: 1, max: MAX_BOOKING_NIGHTS },
  totalPrice: { type: Number, required: true, min: 0 },
  status: {
    type: String,
    enum: ["pending", "confirmed", "cancelled"],
    default: "pending",
    required: true,
  },
  // Reserved for the future unpaid-reservation expiry workflow. This is not a
  // TTL index: expiry must cancel the booking and release ReservedNight rows.
  paymentExpiresAt: { type: Date },
  listingSnapshot: { type: listingSnapshotSchema, required: true },
}, { timestamps: true });

bookingSchema.index({ guest: 1, createdAt: -1 });
bookingSchema.index({ host: 1, createdAt: -1 });
bookingSchema.index({ listing: 1, checkIn: 1, checkOut: 1 });
bookingSchema.index({ status: 1, paymentExpiresAt: 1 });

module.exports = mongoose.model("Booking", bookingSchema);
