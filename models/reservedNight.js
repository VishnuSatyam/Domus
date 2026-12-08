const mongoose = require("mongoose");

const { Schema } = mongoose;

const reservedNightSchema = new Schema({
  listing: {
    type: Schema.Types.ObjectId,
    ref: "Listing",
    required: true,
  },
  booking: {
    type: Schema.Types.ObjectId,
    ref: "Booking",
    required: true,
  },
  night: {
    type: Date,
    required: true,
  },
});

reservedNightSchema.index(
  { listing: 1, night: 1 },
  { unique: true, name: "listingNightUnique" },
);
reservedNightSchema.index({ booking: 1 });

module.exports = mongoose.model("ReservedNight", reservedNightSchema);
