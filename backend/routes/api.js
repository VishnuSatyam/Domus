const express = require("express");
const router = express.Router();
const passport = require("passport");
const listingController = require("../controllers/listing.js");
const usersController = require("../controllers/users.js");
const listingRouter = require("./listing.js");
const bookingRouter = require("./booking.js");
const reviewRouter = require("./review.js");
const { isLoggedIn, isVerified } = require("../middleware.js");

router.get("/session", (req, res) => {
  const user = req.user
    ? {
        id: req.user._id.toString(),
        username: req.user.username,
        email: req.user.email,
        emailVerified: req.user.emailVerified,
      }
    : null;
  res.json({ authenticated: Boolean(user), user });
});

router.post("/auth/signup", usersController.signup);
router.post("/auth/login", (req, res, next) => {
  passport.authenticate("local", (error, user) => {
    if (error) return next(error);
    if (!user) {
      return res.status(401).json({
        error: { code: "INVALID_CREDENTIALS", message: "Email or password is incorrect." },
      });
    }
    req.logIn(user, (loginError) => {
      if (loginError) return next(loginError);
      return usersController.login(req, res);
    });
  })(req, res, next);
});
router.post("/auth/logout", usersController.logout);
router.post("/auth/otp/request", usersController.requestOtp);
router.post("/auth/otp/verify", usersController.verifyOtp);

router.get(
  "/host/listings",
  isLoggedIn("You must be logged in to view your listings!"),
  isVerified(),
  listingController.hostListings,
);
router.use("/listings", listingRouter);
router.use("/", bookingRouter);
router.use("/listings", reviewRouter);

module.exports = router;
