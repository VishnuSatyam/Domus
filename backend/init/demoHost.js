const mongoose = require("mongoose");
const User = require("../models/user.js");
const Listing = require("../models/listing.js");
const Booking = require("../models/booking.js");
const Review = require("../models/review.js");
const ReservedNight = require("../models/reservedNight.js");
const PaymentAttempt = require("../models/paymentAttempt.js");
const { requireDatabaseUrl } = require("../utils/config.js");

const DEMO_SEED_PREFIX = "domus-demo-v1-";

function assertNonProduction(nodeEnv) {
  if (nodeEnv === "production") {
    throw new Error("Demo host management is disabled in production.");
  }
}

function readDemoHostCredentials(env = process.env) {
  const email = String(env.DEMO_HOST_EMAIL || "").trim().toLowerCase();
  const username = String(env.DEMO_HOST_USERNAME || "").trim();
  const password = String(env.DEMO_HOST_PASSWORD || "");
  if (!email || !username || !password) {
    throw new Error("Set DEMO_HOST_EMAIL, DEMO_HOST_USERNAME, and DEMO_HOST_PASSWORD.");
  }
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    throw new Error("DEMO_HOST_EMAIL must be a valid email address.");
  }
  if (username.length < 3) {
    throw new Error("DEMO_HOST_USERNAME must be at least 3 characters.");
  }
  if (password.length < 16) {
    throw new Error("DEMO_HOST_PASSWORD must be at least 16 characters.");
  }
  return { email, username, password };
}

async function createDemoHost({
  email,
  username,
  password,
  UserModel = User,
  nodeEnv = process.env.NODE_ENV,
} = {}) {
  assertNonProduction(nodeEnv);
  const credentials = readDemoHostCredentials({
    DEMO_HOST_EMAIL: email,
    DEMO_HOST_USERNAME: username,
    DEMO_HOST_PASSWORD: password,
  });
  const existingUser = await UserModel.findOne({
    $or: [{ email: credentials.email }, { username: credentials.username }],
  });
  if (existingUser) {
    throw new Error("A user with that email or username already exists; no user was changed.");
  }

  const account = new UserModel({
    email: credentials.email,
    username: credentials.username,
    emailVerified: true,
    emailVerifiedAt: new Date(),
    isDemoHost: true,
  });
  return UserModel.register(account, credentials.password);
}

async function removeDemoHost({
  username,
  confirmUsername,
  nodeEnv = process.env.NODE_ENV,
  models = {},
} = {}) {
  assertNonProduction(nodeEnv);
  if (!username || confirmUsername !== username) {
    throw new Error("Set DEMO_HOST_USERNAME and DEMO_HOST_DELETE_CONFIRM to the same username.");
  }

  const UserModel = models.UserModel || User;
  const ListingModel = models.ListingModel || Listing;
  const BookingModel = models.BookingModel || Booking;
  const ReviewModel = models.ReviewModel || Review;
  const ReservedNightModel = models.ReservedNightModel || ReservedNight;
  const PaymentAttemptModel = models.PaymentAttemptModel || PaymentAttempt;
  const session = await mongoose.startSession();
  let removedListings = 0;

  try {
    await session.withTransaction(async () => {
      const host = await UserModel.findOne({ username, isDemoHost: true }).session(session);
      if (!host) throw new Error("No demo host with that username exists.");

      const ownedListings = await ListingModel.find({ owner: host._id })
        .select("_id demoSeedKey reviews")
        .session(session);
      const demoListings = ownedListings.filter(
        (listing) => typeof listing.demoSeedKey === "string"
          && listing.demoSeedKey.startsWith(DEMO_SEED_PREFIX),
      );
      if (demoListings.length !== ownedListings.length) {
        throw new Error("Demo host owns non-demo listings; no account or listing was removed.");
      }

      const demoListingIds = demoListings.map((listing) => listing._id);
      const [bookingCount, authoredReviewCount, reservedNightCount, paymentCount] = await Promise.all([
        BookingModel.countDocuments({ $or: [{ guest: host._id }, { host: host._id }] }).session(session),
        ReviewModel.countDocuments({ author: host._id }).session(session),
        demoListingIds.length
          ? ReservedNightModel.countDocuments({ listing: { $in: demoListingIds } }).session(session)
          : 0,
        PaymentAttemptModel.countDocuments({ guest: host._id }).session(session),
      ]);
      const hasListingReviews = demoListings.some((listing) => listing.reviews?.length > 0);
      if (bookingCount || authoredReviewCount || reservedNightCount || paymentCount || hasListingReviews) {
        throw new Error("Demo host has active or reviewed listings; no account or listing was removed.");
      }

      await ListingModel.deleteMany({
        _id: { $in: demoListingIds },
        owner: host._id,
        demoSeedKey: { $regex: `^${DEMO_SEED_PREFIX}` },
      }, { session });
      const result = await UserModel.deleteOne({ _id: host._id, isDemoHost: true }, { session });
      if (result.deletedCount !== 1) throw new Error("Demo host was not removed.");
      removedListings = demoListingIds.length;
    });
  } finally {
    await session.endSession();
  }
  return { username, removedListings };
}

async function main(action = process.argv[2]) {
  assertNonProduction(process.env.NODE_ENV);
  if (!["create", "remove"].includes(action)) {
    throw new Error("Choose the create or remove demo-host action.");
  }

  const credentials = action === "create" ? readDemoHostCredentials() : null;
  const username = action === "remove" ? String(process.env.DEMO_HOST_USERNAME || "").trim() : "";
  const confirmUsername = String(process.env.DEMO_HOST_DELETE_CONFIRM || "").trim();
  if (action === "remove" && (!username || confirmUsername !== username)) {
    throw new Error("Set DEMO_HOST_USERNAME and DEMO_HOST_DELETE_CONFIRM to the same username.");
  }
  await mongoose.connect(requireDatabaseUrl());
  try {
    if (action === "create") {
      const host = await createDemoHost(credentials);
      console.log(`Created verified development demo host ${host.username}.`);
    } else {
      const result = await removeDemoHost({ username, confirmUsername });
      console.log(`Removed demo host ${result.username} and ${result.removedListings} inactive demo listings.`);
    }
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { createDemoHost, main, readDemoHostCredentials, removeDemoHost };
