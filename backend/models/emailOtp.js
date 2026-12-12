const mongoose = require("mongoose");
const { Schema } = mongoose;

const emailOtpSchema = new Schema({
  email: { type: String, required: true, lowercase: true, trim: true, unique: true },
  codeHash: { type: String, required: true },
  expiresAt: { type: Date, required: true, index: true },
  attempts: { type: Number, default: 0, min: 0 },
  requestCount: { type: Number, default: 1, min: 1 },
  resendAvailableAt: { type: Date, required: true },
  requestIp: { type: String, required: true, maxlength: 128 },
}, { timestamps: true });

emailOtpSchema.index({ requestIp: 1, createdAt: -1 });
module.exports = mongoose.model("EmailOtp", emailOtpSchema);
