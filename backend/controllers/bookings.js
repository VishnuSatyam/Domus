const mongoose = require("mongoose");
const Booking = require("../models/booking.js");
const Listing = require("../models/listing.js");
const ReservedNight = require("../models/reservedNight.js");
const ExpressError = require("../utils/ExpressError.js");
const { createStay } = require("../utils/bookingDates.js");
const { reservedNightFilter } = require("../utils/availability.js");
const { presentBooking } = require("../utils/bookingPresentation.js");
const { cancelBooking } = require("../utils/cancelBooking.js");

module.exports.index = async (req, res) => {
  const bookings = await Booking.find({ guest: req.user._id })
    .sort({ createdAt: -1 })
    .lean();

  return res.json({ items: bookings.map(presentBooking) });
};

module.exports.show = async (req, res) => {
  const { bookingId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(bookingId)) {
    throw new ExpressError("Booking not found", 404);
  }

  const booking = await Booking.findOne({ _id: bookingId, guest: req.user._id }).lean();
  if (!booking) throw new ExpressError("Booking not found", 404);

  return res.json({ booking: presentBooking(booking) });
};

module.exports.hostIndex = async (req, res) => {
  const bookings = await Booking.find({ host: req.user._id })
    .sort({ createdAt: -1 })
    .populate("guest", "username email")
    .lean();

  return res.json({ items: bookings.map(presentBooking) });
};

module.exports.showHostBooking = async (req, res) => {
  const { bookingId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(bookingId)) {
    throw new ExpressError("Booking not found", 404);
  }

  const booking = await Booking.findOne({ _id: bookingId, host: req.user._id })
    .populate("guest", "username email")
    .lean();
  if (!booking) throw new ExpressError("Booking not found", 404);

  return res.json({ booking: presentBooking(booking) });
};

module.exports.confirmHostBooking = async (req, res) => {
  const { bookingId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(bookingId)) {
    throw new ExpressError("Booking not found", 404);
  }

  const ownedBooking = await Booking.findOne({ _id: bookingId, host: req.user._id })
    .select("status")
    .lean();
  if (!ownedBooking) throw new ExpressError("Booking not found", 404);
  if (ownedBooking.status !== "pending") {
    throw new ExpressError("Only pending bookings can be confirmed.", 409);
  }

  const booking = await Booking.findOneAndUpdate(
    { _id: bookingId, host: req.user._id, status: "pending" },
    { $set: { status: "confirmed" } },
    { returnDocument: "after" },
  );
  if (!booking) throw new ExpressError("Only pending bookings can be confirmed.", 409);

  return res.json({ booking: { id: booking._id.toString(), status: booking.status } });
};

module.exports.cancelGuestBooking = async (req, res) => {
  const { bookingId } = req.params;
  await cancelBooking({
    bookingId,
    ownershipField: "guest",
    ownerId: req.user._id,
  });

  return res.sendStatus(204);
};

module.exports.cancelHostBooking = async (req, res) => {
  const { bookingId } = req.params;
  await cancelBooking({
    bookingId,
    ownershipField: "host",
    ownerId: req.user._id,
  });

  return res.sendStatus(204);
};

module.exports.createBooking = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ExpressError("Listing not found", 404);
  }

  let stay;
  try {
    stay = createStay(req.body.booking.checkIn, req.body.booking.checkOut);
  } catch (error) {
    throw new ExpressError(error.message, 400);
  }

  const guests = req.body.booking.guests;
  const session = await mongoose.startSession();
  let createdBooking;
  try {
    await session.withTransaction(async () => {
      const listing = await Listing.findById(id).session(session);
      if (!listing) throw new ExpressError("Listing not found", 404);
      if (listing.owner.equals(req.user._id)) {
        throw new ExpressError("You cannot book your own listing.", 403);
      }
      if (guests > listing.maxGuests) {
        throw new ExpressError("This listing cannot accommodate that many guests.", 400);
      }

      const conflict = await ReservedNight.exists(
        reservedNightFilter({ listing: listing._id, stay }),
      ).session(session);
      if (conflict) throw new ExpressError("These dates are not available.", 409);

      [createdBooking] = await Booking.create([{
        listing: listing._id,
        guest: req.user._id,
        host: listing.owner,
        checkIn: stay.checkIn,
        checkOut: stay.checkOut,
        guests,
        nightlyPrice: listing.price,
        nights: stay.nights,
        totalPrice: listing.price * stay.nights,
        listingSnapshot: {
          title: listing.title,
          location: listing.location,
          country: listing.country,
          imageUrl: listing.image.url,
        },
      }], { session });

      await ReservedNight.insertMany(
        stay.occupiedNights.map((night) => ({
          listing: listing._id,
          booking: createdBooking._id,
          night,
        })),
        { session, ordered: true },
      );
    });
  } catch (error) {
    // The unique listing/night index is the final safeguard when requests race
    // after the availability check but before their reservations are written.
    if (error && error.code === 11000) {
      throw new ExpressError("These dates are no longer available.", 409);
    }
    throw error;
  } finally {
    await session.endSession();
  }

  return res.status(201).json({
    booking: {
      id: createdBooking._id.toString(),
      listingId: id,
      status: createdBooking.status,
      checkIn: createdBooking.checkIn.toISOString(),
      checkOut: createdBooking.checkOut.toISOString(),
      guests: createdBooking.guests,
      nightlyPrice: createdBooking.nightlyPrice,
      nights: createdBooking.nights,
      totalPrice: createdBooking.totalPrice,
      snapshot: createdBooking.listingSnapshot,
    },
  });
};
