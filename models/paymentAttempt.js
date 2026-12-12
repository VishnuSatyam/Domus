const mongoose = require("mongoose");

const { Schema } = mongoose;

const paymentAttemptSchema = new Schema({
  booking: {
    type: Schema.Types.ObjectId,
    ref: "Booking",
    required: true,
    index: true,
  },
  guest: {
    type: Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  },
  provider: {
    type: String,
    enum: ["razorpay"],
    default: "razorpay",
    required: true,
  },
  // Money is always represented in the provider's smallest currency unit.
  amountPaise: {
    type: Number,
    required: true,
    min: 1,
    validate: {
      validator: Number.isInteger,
      message: "amountPaise must be an integer.",
    },
  },
  currency: {
    type: String,
    enum: ["INR"],
    default: "INR",
    required: true,
  },
  status: {
    type: String,
    enum: ["created", "authorized", "captured", "failed", "refunded", "partially_refunded"],
    default: "created",
    required: true,
  },
  razorpayOrderId: {
    type: String,
    required: true,
    trim: true,
    minlength: 1,
    maxlength: 128,
  },
  razorpayPaymentId: {
    type: String,
    trim: true,
    minlength: 1,
    maxlength: 128,
  },
  paymentMethod: {
    type: String,
    trim: true,
    maxlength: 64,
  },
  failureCode: {
    type: String,
    trim: true,
    maxlength: 128,
  },
  failureDescription: {
    type: String,
    trim: true,
    maxlength: 1000,
  },
  capturedAt: Date,
  // Provider-safe, non-sensitive context only. Never store card or bank data.
  metadata: { type: Schema.Types.Mixed },
}, { timestamps: true });

paymentAttemptSchema.index(
  { razorpayOrderId: 1 },
  {
    unique: true,
    name: "razorpayOrderIdUnique",
    partialFilterExpression: { razorpayOrderId: { $type: "string" } },
  },
);
paymentAttemptSchema.index(
  { razorpayPaymentId: 1 },
  {
    unique: true,
    name: "razorpayPaymentIdUnique",
    partialFilterExpression: { razorpayPaymentId: { $type: "string" } },
  },
);
// A booking can have retried or failed attempts, but only one captured attempt
// may satisfy its payment obligation.
paymentAttemptSchema.index(
  { booking: 1 },
  {
    unique: true,
    name: "oneCapturedPaymentPerBooking",
    partialFilterExpression: { status: "captured" },
  },
);

module.exports = mongoose.model("PaymentAttempt", paymentAttemptSchema);
