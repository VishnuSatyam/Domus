const mongoose = require("mongoose");
const Booking = require("../models/booking.js");
const ReservedNight = require("../models/reservedNight.js");
const ExpressError = require("./ExpressError.js");

async function cancelBooking({ bookingId, ownershipField, ownerId }) {
  if (!mongoose.Types.ObjectId.isValid(bookingId)) {
    throw new ExpressError("Booking not found", 404);
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const booking = await Booking.findOneAndUpdate(
        {
          _id: bookingId,
          [ownershipField]: ownerId,
          status: { $in: ["pending", "confirmed"] },
        },
        { $set: { status: "cancelled" } },
        { returnDocument: "after", session },
      );

      if (!booking) {
        const ownedBooking = await Booking.exists({ _id: bookingId, [ownershipField]: ownerId })
          .session(session);
        if (!ownedBooking) throw new ExpressError("Booking not found", 404);
        throw new ExpressError("Only pending or confirmed bookings can be cancelled.", 409);
      }

      await ReservedNight.deleteMany({ booking: booking._id }, { session });
    });
  } finally {
    await session.endSession();
  }
}

module.exports = { cancelBooking };
