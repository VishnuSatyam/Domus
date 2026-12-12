const express = require("express");
const router = express.Router();
const { bookingSchema } = require("../schema.js");
const ExpressError = require("../utils/ExpressError.js");
const { isLoggedIn, isVerified } = require("../middleware.js");
const bookingsController = require("../controllers/bookings.js");

const validateBooking = (req, res, next) => {
  const { error, value } = bookingSchema.validate(req.body, {
    abortEarly: false,
    convert: true,
  });
  if (error) {
    throw new ExpressError(error.details.map((detail) => detail.message).join(","), 400);
  }
  req.body = value;
  next();
};

router.get(
  "/bookings",
  isLoggedIn("You must be logged in to view your bookings!"),
  isVerified(),
  bookingsController.index,
);

router.get(
  "/bookings/:bookingId",
  isLoggedIn("You must be logged in to view your booking!"),
  isVerified(),
  bookingsController.show,
);

router.post(
  "/bookings/:bookingId/cancel",
  isLoggedIn("You must be logged in to manage bookings!"),
  isVerified(),
  bookingsController.cancelGuestBooking,
);

router.get(
  "/host/bookings",
  isLoggedIn("You must be logged in to view reservations!"),
  isVerified(),
  bookingsController.hostIndex,
);

router.get(
  "/host/bookings/:bookingId",
  isLoggedIn("You must be logged in to view reservations!"),
  isVerified(),
  bookingsController.showHostBooking,
);

router.post(
  "/host/bookings/:bookingId/confirm",
  isLoggedIn("You must be logged in to manage reservations!"),
  isVerified(),
  bookingsController.confirmHostBooking,
);

router.post(
  "/host/bookings/:bookingId/cancel",
  isLoggedIn("You must be logged in to manage reservations!"),
  isVerified(),
  bookingsController.cancelHostBooking,
);

router.post(
  "/listings/:id/bookings",
  isLoggedIn("You must be logged in to create a booking!"),
  isVerified(),
  validateBooking,
  bookingsController.createBooking,
);

module.exports = router;
