process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "test-only-session-secret";
process.env.ALLOWED_ORIGINS = "https://domus.test";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const { after, afterEach, before, test } = require("node:test");
const request = require("supertest");
const { MongoMemoryReplSet } = require("mongodb-memory-server");
const mongoose = require("mongoose");

let mongoServer;
let app;
let Booking;
let PaymentAttempt;
let Listing;
let ReservedNight;
let Review;
let User;
let EmailOtp;

const listingData = { title: "Quiet apartment", description: "A calm, comfortable place to stay.", price: 1200, country: "India", location: "Goa" };

async function createUser(username) {
  return User.register(new User({ username, email: `${username}@example.test`, emailVerified: true, emailVerifiedAt: new Date() }), "password123");
}

async function csrfAgent() {
  const agent = request.agent(app);
  let csrfToken = (await agent.get("/csrf-token").expect(200)).body.csrfToken;
  for (const method of ["post", "put", "patch", "delete"]) {
    const original = agent[method].bind(agent);
    agent[method] = (url) => original(url).set("X-CSRF-Token", csrfToken);
  }
  agent.setCsrfToken = (token) => { csrfToken = token; };
  return agent;
}

async function login(username) {
  const agent = await csrfAgent();
  await agent.post("/login").type("form").send({ username, password: "password123" }).expect(302);
  agent.setCsrfToken((await agent.get("/csrf-token").expect(200)).body.csrfToken);
  return agent;
}

async function createListing(owner, fields = {}) {
  return Listing.create({ ...listingData, ...fields, image: fields.image || { url: "https://example.test/image.jpg" }, owner: owner._id });
}

async function createBookingRecord({ host, guest, listing, fields = {} }) {
  return Booking.create({
    listing: listing._id,
    guest: guest._id,
    host: host._id,
    checkIn: new Date("2027-10-10T00:00:00.000Z"),
    checkOut: new Date("2027-10-12T00:00:00.000Z"),
    guests: 2,
    nightlyPrice: listing.price,
    nights: 2,
    totalPrice: listing.price * 2,
    listingSnapshot: {
      title: listing.title,
      location: listing.location,
      country: listing.country,
      imageUrl: listing.image.url,
    },
    ...fields,
  });
}

function paymentAttemptData({ booking, guest, fields = {} }) {
  return {
    booking: booking._id,
    guest: guest._id,
    amountPaise: 250000,
    currency: "INR",
    razorpayOrderId: `order_${new mongoose.Types.ObjectId().toString()}`,
    ...fields,
  };
}

async function reserveNights({ host, guest, listing, checkIn, checkOut }) {
  const booking = await Booking.create({
    listing: listing._id,
    guest: guest._id,
    host: host._id,
    checkIn: new Date(`${checkIn}T00:00:00.000Z`),
    checkOut: new Date(`${checkOut}T00:00:00.000Z`),
    guests: 1,
    nightlyPrice: listing.price,
    nights: 2,
    totalPrice: listing.price * 2,
    listingSnapshot: {
      title: listing.title,
      location: listing.location,
      country: listing.country,
      imageUrl: listing.image.url,
    },
  });
  const start = new Date(`${checkIn}T00:00:00.000Z`);
  const end = new Date(`${checkOut}T00:00:00.000Z`);
  const nights = [];
  for (let night = start; night < end; night = new Date(night.getTime() + 86400000)) {
    nights.push({ listing: listing._id, booking: booking._id, night });
  }
  await ReservedNight.insertMany(nights);
  return booking;
}

before(async () => {
  const bundledMongod = "C:\\Program Files\\MongoDB\\Server\\8.2\\bin\\mongod.exe";
  const systemBinary = process.env.MONGOMS_SYSTEM_BINARY || (fs.existsSync(bundledMongod) ? bundledMongod : undefined);
  mongoServer = await MongoMemoryReplSet.create({
    binary: systemBinary ? { systemBinary } : undefined,
    replSet: { count: 1 },
  });
  process.env.ATLASDB_URL = mongoServer.getUri();
  app = require("../app.js");
  Booking = require("../models/booking.js");
  PaymentAttempt = require("../models/paymentAttempt.js");
  Listing = require("../models/listing.js");
  ReservedNight = require("../models/reservedNight.js");
  Review = require("../models/review.js");
  User = require("../models/user.js");
  EmailOtp = require("../models/emailOtp.js");
  await mongoose.connect(process.env.ATLASDB_URL);
  await ReservedNight.init();
  await PaymentAttempt.init();
});

afterEach(async () => {
  await Promise.all([
    ReservedNight.deleteMany({}),
    PaymentAttempt.deleteMany({}),
    Booking.deleteMany({}),
    Listing.deleteMany({}),
    Review.deleteMany({}),
    User.deleteMany({}),
    EmailOtp.deleteMany({}),
  ]);
});

after(async () => {
  await app.locals.sessionStore.close();
  await mongoose.disconnect();
  await mongoServer.stop();
});

test("homepage renders branded discovery content from listings", async () => {
  const host = await createUser("host");
  await createListing(host, { title: "Homepage villa" });
  const response = await request(app).get("/").expect(200);
  assert.match(response.text, /Find your next place to feel at home/);
  assert.match(response.text, /Homepage villa/);
});

test("email OTP verifies an existing account once and rejects reuse, expiry, and bad attempts", async () => {
  const { setTransportFactory } = require("../utils/email.js");
  const sent = [];
  setTransportFactory(() => ({ sendMail: async (message) => { sent.push(message); } }));
  try {
    const user = await User.register(new User({ username: "unverified", email: "unverified@example.test" }), "password123");
    const agent = await csrfAgent();
    await agent.post("/verify-email/request").type("form").send({ email: user.email }).expect(302);
    const code = sent[0].text.match(/\d{6}/)[0];
    await agent.post("/verify-email").type("form").send({ email: user.email, code }).expect(302);
    assert.equal((await User.findById(user._id)).emailVerified, true);
    agent.setCsrfToken((await agent.get("/csrf-token").expect(200)).body.csrfToken);
    await agent.post("/verify-email").type("form").send({ email: user.email, code }).expect(302);
    await EmailOtp.create({ email: "expired@example.test", codeHash: "x", expiresAt: new Date(Date.now() - 1), resendAvailableAt: new Date(), requestIp: "test" });
    await agent.post("/verify-email").type("form").send({ email: "expired@example.test", code: "123456" }).expect(302);
  } finally { setTransportFactory(); }
});

test("OTP resend enforces cooldown and permits a resend after it expires", async () => {
  const { setTransportFactory } = require("../utils/email.js");
  const sent = [];
  setTransportFactory(() => ({ sendMail: async (message) => { sent.push(message); } }));
  try {
    const user = await User.register(new User({ username: "resend-user", email: "resend@example.test" }), "password123");
    const agent = await csrfAgent();
    await agent.post("/verify-email/request").type("form").send({ email: user.email }).expect(302);
    assert.equal(sent.length, 1);
    const originalChallenge = await EmailOtp.findOne({ email: user.email });

    await agent.post("/verify-email/request").type("form").send({ email: user.email }).expect(302);
    assert.equal(sent.length, 1);
    assert.equal((await EmailOtp.findOne({ email: user.email })).requestCount, 1);

    await EmailOtp.updateOne({ email: user.email }, { resendAvailableAt: new Date(Date.now() - 1) });
    await agent.post("/verify-email/request").type("form").send({ email: user.email }).expect(302);
    const resentChallenge = await EmailOtp.findOne({ email: user.email });
    assert.equal(sent.length, 2);
    assert.equal(resentChallenge.requestCount, 2);
    assert.notEqual(resentChallenge.codeHash, originalChallenge.codeHash);
  } finally { setTransportFactory(); }
});

test("OTP rejects attempts after the configured maximum, including the correct code", async () => {
  const { setTransportFactory } = require("../utils/email.js");
  const sent = [];
  setTransportFactory(() => ({ sendMail: async (message) => { sent.push(message); } }));
  try {
    const user = await User.register(new User({ username: "attempt-user", email: "attempt@example.test" }), "password123");
    const agent = await csrfAgent();
    await agent.post("/verify-email/request").type("form").send({ email: user.email }).expect(302);
    const correctCode = sent[0].text.match(/\d{6}/)[0];
    const wrongCode = correctCode === "999999" ? "000001" : "999999";

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await agent.post("/verify-email").type("form").send({ email: user.email, code: wrongCode }).expect(302);
    }
    assert.equal((await EmailOtp.findOne({ email: user.email })).attempts, 5);
    await agent.post("/verify-email").type("form").send({ email: user.email, code: correctCode }).expect(302);
    assert.equal((await User.findById(user._id)).emailVerified, false);
  } finally { setTransportFactory(); }
});

test("CSRF tokens protect unsafe requests with and without Origin", async () => {
  const origin = "https://domus.test";
  const cookieSession = request.agent(app);
  await createUser("csrf-user");
  await request(app).post("/logout").expect(403);
  let validToken = (await cookieSession.get("/csrf-token").expect(200)).body.csrfToken;
  await cookieSession.post("/login").set("X-CSRF-Token", validToken).type("form").send({ username: "csrf-user", password: "password123" }).expect(302);
  validToken = (await cookieSession.get("/csrf-token").expect(200)).body.csrfToken;
  for (const requestOrigin of [undefined, origin]) {
    const missing = cookieSession.post("/logout");
    if (requestOrigin) missing.set("Origin", requestOrigin);
    await missing.expect(403);

    const invalid = cookieSession.post("/logout").set("X-CSRF-Token", "invalid");
    if (requestOrigin) invalid.set("Origin", requestOrigin);
    await invalid.expect(403);
  }
  await cookieSession.post("/logout").set("Origin", origin).set("X-CSRF-Token", validToken).expect(302);

  const noOriginSession = request.agent(app);
  let noOriginToken = (await noOriginSession.get("/csrf-token").expect(200)).body.csrfToken;
  await noOriginSession.post("/login").set("X-CSRF-Token", noOriginToken).type("form").send({ username: "csrf-user", password: "password123" }).expect(302);
  noOriginToken = (await noOriginSession.get("/csrf-token").expect(200)).body.csrfToken;
  await noOriginSession.post("/logout").set("X-CSRF-Token", noOriginToken).expect(302);
});

test("CORS grants credentialed access only to configured origins", async () => {
  const allowed = await request(app).get("/csrf-token").set("Origin", "https://domus.test").expect(200);
  assert.equal(allowed.headers["access-control-allow-origin"], "https://domus.test");
  assert.equal(allowed.headers["access-control-allow-credentials"], "true");
  assert.match(allowed.headers.vary, /Origin/i);

  const preflight = await request(app).options("/csrf-token")
    .set("Origin", "https://domus.test")
    .set("Access-Control-Request-Method", "POST")
    .set("Access-Control-Request-Headers", "content-type,x-csrf-token")
    .expect(204);
  assert.match(preflight.headers["access-control-allow-methods"], /POST/);
  assert.match(preflight.headers["access-control-allow-headers"], /X-CSRF-Token/i);

  const disallowed = await request(app).get("/csrf-token").set("Origin", "https://other.example").expect(200);
  assert.equal(disallowed.headers["access-control-allow-origin"], undefined);
  assert.equal(disallowed.headers["access-control-allow-credentials"], undefined);

  const noOrigin = await request(app).get("/csrf-token").expect(200);
  assert.equal(noOrigin.headers["access-control-allow-origin"], undefined);
});

test("logout is POST-only and listing pagination validates page input", async () => {
  const host = await createUser("host");
  await createListing(host, { title: "Page one" });
  await request(app).get("/logout").expect(404);
  await request(app).get("/listings?page=invalid").expect(200);
  await request(app).get("/listings?page=9999").expect(200);
});

test("booking endpoint accepts the URL-encoded payload used by the booking interface", async () => {
  const host = await createUser("host");
  await createUser("guest");
  const listing = await createListing(host);
  const agent = await login("guest");
  await agent.post(`/listings/${listing._id}/bookings`)
    .set("Content-Type", "application/x-www-form-urlencoded;charset=UTF-8")
    .send("booking%5BcheckIn%5D=2027-06-10&booking%5BcheckOut%5D=2027-06-12&booking%5Bguests%5D=1")
    .expect(302);
});

test("payment attempts persist valid auditable Razorpay payment data", async () => {
  const host = await createUser("host");
  const guest = await createUser("guest");
  const booking = await createBookingRecord({ host, guest, listing: await createListing(host) });
  const capturedAt = new Date("2027-01-02T03:04:05.000Z");

  const attempt = await PaymentAttempt.create(paymentAttemptData({
    booking,
    guest,
    fields: {
      status: "captured",
      razorpayPaymentId: "pay_valid_attempt",
      paymentMethod: "upi",
      capturedAt,
      metadata: { receipt: "booking-payment" },
    },
  }));

  assert.equal(attempt.provider, "razorpay");
  assert.equal(attempt.amountPaise, 250000);
  assert.equal(attempt.currency, "INR");
  assert.equal(attempt.status, "captured");
  assert.equal(attempt.capturedAt.toISOString(), capturedAt.toISOString());
  assert.ok(attempt.createdAt);
  assert.ok(attempt.updatedAt);
});

test("payment attempts require core trusted references, amount, and Razorpay order IDs", async () => {
  const invalid = new PaymentAttempt({ currency: "INR" });
  await assert.rejects(
    () => invalid.validate(),
    (error) => ["booking", "guest", "amountPaise", "razorpayOrderId"]
      .every((field) => error.errors[field]?.kind === "required"),
  );
});

test("payment attempts reject invalid amounts, currencies, and statuses", async () => {
  const host = await createUser("host");
  const guest = await createUser("guest");
  const booking = await createBookingRecord({ host, guest, listing: await createListing(host) });

  for (const fields of [
    { amountPaise: 0 },
    { amountPaise: 12.5 },
    { currency: "USD" },
    { status: "processing" },
  ]) {
    const invalid = new PaymentAttempt(paymentAttemptData({ booking, guest, fields }));
    await assert.rejects(() => invalid.validate());
  }
});

test("payment attempts enforce Razorpay identifiers and captured-payment uniqueness", async () => {
  const host = await createUser("host");
  const guest = await createUser("guest");
  const booking = await createBookingRecord({ host, guest, listing: await createListing(host) });
  const orderId = "order_unique";
  const paymentId = "pay_unique";
  await PaymentAttempt.create(paymentAttemptData({ booking, guest, fields: { razorpayOrderId: orderId, razorpayPaymentId: paymentId } }));

  await assert.rejects(
    () => PaymentAttempt.create(paymentAttemptData({ booking, guest, fields: { razorpayOrderId: orderId } })),
    (error) => error?.code === 11000,
  );
  await assert.rejects(
    () => PaymentAttempt.create(paymentAttemptData({ booking, guest, fields: { razorpayPaymentId: paymentId } })),
    (error) => error?.code === 11000,
  );

  await PaymentAttempt.create(paymentAttemptData({
    booking,
    guest,
    fields: { status: "captured", razorpayPaymentId: "pay_captured_one", capturedAt: new Date() },
  }));
  await assert.rejects(
    () => PaymentAttempt.create(paymentAttemptData({
      booking,
      guest,
      fields: { status: "captured", razorpayPaymentId: "pay_captured_two", capturedAt: new Date() },
    })),
    (error) => error?.code === 11000,
  );
});

test("a booking retains multiple non-captured payment attempts", async () => {
  const host = await createUser("host");
  const guest = await createUser("guest");
  const booking = await createBookingRecord({ host, guest, listing: await createListing(host) });

  await PaymentAttempt.create(paymentAttemptData({ booking, guest }));
  await PaymentAttempt.create(paymentAttemptData({ booking, guest, fields: {
    status: "failed",
    failureCode: "BAD_REQUEST_ERROR",
    failureDescription: "Payment was declined.",
  } }));

  assert.equal(await PaymentAttempt.countDocuments({ booking: booking._id }), 2);
});

test("unauthenticated users cannot change listings, create reviews, or create bookings", async () => {
  const owner = await createUser("owner");
  const listing = await createListing(owner);
  const anonymousAgent = await csrfAgent();
  await anonymousAgent.post("/listings").type("form").send({ listing: listingData }).expect(302);
  await request(app).get(`/listings/${listing._id}/edit`).expect(302);
  await anonymousAgent.delete(`/listings/${listing._id}`).expect(302);
  await anonymousAgent.post(`/listings/${listing._id}/reviews`).type("form").send({ review: { rating: 5, comment: "Great stay" } }).expect(302);
  await anonymousAgent.post(`/listings/${listing._id}/bookings`).type("form").send({
    booking: { checkIn: "2027-06-10", checkOut: "2027-06-11", guests: 1 },
  }).expect(302);
});

test("unverified users are blocked from protected mutations while verified users can act", async () => {
  const host = await createUser("review-host");
  const listing = await createListing(host);
  await User.register(new User({ username: "pending-user", email: "pending@example.test" }), "password123");
  await createUser("verified-user");

  const pendingAgent = await login("pending-user");
  const blocked = await pendingAgent.post(`/listings/${listing._id}/reviews`)
    .type("form").send({ review: { rating: 5, comment: "Looks wonderful." } }).expect(302);
  assert.equal(blocked.headers.location, "/verify-email");
  assert.equal(await Review.countDocuments({ author: (await User.findOne({ username: "pending-user" }))._id }), 0);

  const verifiedAgent = await login("verified-user");
  await verifiedAgent.post(`/listings/${listing._id}/reviews`)
    .type("form").send({ review: { rating: 5, comment: "Looks wonderful." } }).expect(302);
  const verifiedUser = await User.findOne({ username: "verified-user" });
  assert.equal(await Review.countDocuments({ author: verifiedUser._id }), 1);
});

test("listing details show the reservation form only to authenticated non-owners", async () => {
  const host = await createUser("host");
  await createUser("guest");
  const listing = await createListing(host, { maxGuests: 3, price: 1250 });

  const guestPage = await (await login("guest")).get(`/listings/${listing._id}`).expect(200);
  assert.match(guestPage.text, /<meta name="csrf-token" content="[a-f0-9]{64}"/);
  assert.match(guestPage.text, new RegExp(`<form\\s+action="/listings/${listing._id}/bookings"`));
  assert.match(guestPage.text, /name="booking\[checkIn\]"/);
  assert.match(guestPage.text, /name="booking\[checkOut\]"/);
  assert.match(guestPage.text, /name="booking\[guests\]"/);
  assert.match(guestPage.text, /<option value="3">3 guests<\/option>/);
  assert.match(guestPage.text, /Reserve/);
});

test("listing details hide reservations from owners and prompt logged-out visitors to log in", async () => {
  const host = await createUser("host");
  const listing = await createListing(host);

  const ownerPage = await (await login("host")).get(`/listings/${listing._id}`).expect(200);
  assert.doesNotMatch(ownerPage.text, new RegExp(`/listings/${listing._id}/bookings`));
  assert.match(ownerPage.text, /you cannot reserve it yourself/i);

  const visitorPage = await request(app).get(`/listings/${listing._id}`).expect(200);
  assert.doesNotMatch(visitorPage.text, new RegExp(`/listings/${listing._id}/bookings`));
  assert.match(visitorPage.text, /href="\/login">log in<\/a> to reserve this listing/i);
});

test("listing owners can edit and delete, while other users cannot", async () => {
  const owner = await createUser("owner");
  await createUser("other");
  const listing = await createListing(owner);
  const ownerAgent = await login("owner");
  const otherAgent = await login("other");
  await ownerAgent.put(`/listings/${listing._id}`).type("form").send({ listing: { ...listingData, title: "Updated apartment" } }).expect(302);
  assert.equal((await Listing.findById(listing._id)).title, "Updated apartment");
  await otherAgent.get(`/listings/${listing._id}/edit`).expect(302);
  await otherAgent.delete(`/listings/${listing._id}`).expect(302);
  assert.ok(await Listing.findById(listing._id));
  await ownerAgent.delete(`/listings/${listing._id}`).expect(302);
  assert.equal(await Listing.findById(listing._id), null);
});

test("review authors may delete their review but other users may not", async () => {
  const owner = await createUser("owner");
  const author = await createUser("author");
  await createUser("other");
  const listing = await createListing(owner);
  const review = await Review.create({ rating: 5, comment: "Excellent place", author: author._id });
  listing.reviews.push(review._id);
  await listing.save();
  const otherAgent = await login("other");
  await otherAgent.delete(`/listings/${listing._id}/reviews/${review._id}`).expect(302);
  assert.ok(await Review.findById(review._id));
  const authorAgent = await login("author");
  await authorAgent.delete(`/listings/${listing._id}/reviews/${review._id}`).expect(302);
  assert.equal(await Review.findById(review._id), null);
});

test("invalid listing and review input is rejected by server-side validation", async () => {
  const owner = await createUser("owner");
  const listing = await createListing(owner);
  const agent = await login("owner");
  await agent.put(`/listings/${listing._id}`).type("form").send({ listing: { ...listingData, price: -1 } }).expect(400);
  await agent.put(`/listings/${listing._id}`).type("form").send({ listing: { title: "Missing fields" } }).expect(400);
  await agent.post(`/listings/${listing._id}/reviews`).type("form").send({ review: { rating: 6, comment: "Bad rating" } }).expect(400);
  await agent.post(`/listings/${listing._id}/reviews`).type("form").send({ review: { rating: 4 } }).expect(400);
});

test("listings default to one guest, validate capacity, and preserve capacity for legacy updates", async () => {
  const owner = await createUser("owner");
  const legacyListingId = new mongoose.Types.ObjectId();
  await Listing.collection.insertOne({
    _id: legacyListingId,
    ...listingData,
    image: { url: "https://example.test/image.jpg" },
    owner: owner._id,
    reviews: [],
  });
  const listing = await Listing.findById(legacyListingId);
  const agent = await login("owner");

  // Documents written before capacity existed hydrate with the schema default.
  assert.equal(listing.maxGuests, 1);

  await agent.put(`/listings/${listing._id}`).type("form").send({
    listing: { ...listingData, maxGuests: 6 },
  }).expect(302);
  assert.equal((await Listing.findById(listing._id)).maxGuests, 6);

  await agent.put(`/listings/${listing._id}`).type("form").send({
    listing: { ...listingData, maxGuests: 0 },
  }).expect(400);
  await agent.put(`/listings/${listing._id}`).type("form").send({
    listing: { ...listingData, maxGuests: 31 },
  }).expect(400);

  // Older clients do not send maxGuests; keep the already configured capacity.
  await agent.put(`/listings/${listing._id}`).type("form").send({ listing: listingData }).expect(302);
  assert.equal((await Listing.findById(listing._id)).maxGuests, 6);
});

test("invalid and missing resources are handled without database cast failures", async () => {
  const owner = await createUser("owner");
  const listing = await createListing(owner);
  const agent = await login("owner");
  await request(app).get("/listings/not-an-object-id").expect(302);
  await request(app).get(`/listings/${new mongoose.Types.ObjectId()}`).expect(302);
  await agent.delete(`/listings/${listing._id}/reviews/${new mongoose.Types.ObjectId()}`).expect(302);
});

test("listing update preserves an image unless a replacement upload is supplied", async () => {
  const owner = await createUser("owner");
  const listing = await createListing(owner, { image: { url: "https://example.test/old.jpg", publicId: "domus_DEV/old" } });
  const agent = await login("owner");
  await agent.put(`/listings/${listing._id}`).type("form").send({ listing: { ...listingData, description: "Updated text only" } }).expect(302);
  assert.equal((await Listing.findById(listing._id)).image.url, "https://example.test/old.jpg");
  const controller = require("../controllers/listing.js");
  const { cloudinary } = require("../cloudconfig.js");
  const originalDestroy = cloudinary.uploader.destroy;
  const deleted = [];
  cloudinary.uploader.destroy = async (publicId) => { deleted.push(publicId); return { result: "ok" }; };
  try {
    await controller.updateListing({ params: { id: listing._id.toString() }, body: { listing: { ...listingData, category: "home", title: "With replacement" } }, file: { path: "https://example.test/new.jpg", filename: "domus_DEV/new" }, flash() {}, user: owner }, { redirect() {} });
  } finally {
    cloudinary.uploader.destroy = originalDestroy;
  }
  const updated = await Listing.findById(listing._id);
  assert.equal(updated.image.publicId, "domus_DEV/new");
  assert.deepEqual(deleted, ["domus_DEV/old"]);
});

test("destination and category controls filter listings", async () => {
  const owner = await createUser("owner");
  await createListing(owner, { title: "Goa home", location: "Goa", category: "home" });
  await createListing(owner, { title: "Delhi tour", location: "Delhi", category: "experience" });

  const response = await request(app).get("/listings?where=goa&category=home").expect(200);
  assert.match(response.text, /Goa home/);
  assert.doesNotMatch(response.text, /Delhi tour/);
});

test("availability search filters guest capacity and conflicting reserved nights", async () => {
  const host = await createUser("host");
  const guest = await createUser("guest");
  const available = await createListing(host, { title: "Available villa", maxGuests: 3 });
  const reserved = await createListing(host, { title: "Reserved villa", maxGuests: 4 });
  await createListing(host, { title: "Small studio", maxGuests: 1 });
  await reserveNights({ host, guest, listing: reserved, checkIn: "2027-05-10", checkOut: "2027-05-12" });

  const response = await request(app)
    .get("/listings?startDate=2027-05-10&endDate=2027-05-12&guests=2")
    .expect(200);
  assert.match(response.text, /Available villa/);
  assert.doesNotMatch(response.text, /Reserved villa/);
  assert.doesNotMatch(response.text, /Small studio/);
  assert.match(response.text, new RegExp(`/listings/${available._id}\\?startDate=2027-05-10`));
});

test("availability treats checkout as exclusive and reports it on listing details", async () => {
  const host = await createUser("host");
  const guest = await createUser("guest");
  const listing = await createListing(host, { maxGuests: 2 });
  await reserveNights({ host, guest, listing, checkIn: "2027-05-10", checkOut: "2027-05-12" });

  const overlapping = await request(app)
    .get(`/listings/${listing._id}?startDate=2027-05-11&endDate=2027-05-13&guests=2`)
    .expect(200);
  assert.match(overlapping.text, /Not available for this 2-night stay for 2 guests/);

  const adjacent = await request(app)
    .get(`/listings/${listing._id}?startDate=2027-05-12&endDate=2027-05-14&guests=2`)
    .expect(200);
  assert.match(adjacent.text, /Available for this 2-night stay for 2 guests/);
});

test("availability ignores invalid or incomplete dates and safely handles invalid guests", async () => {
  const host = await createUser("host");
  const guest = await createUser("guest");
  const reserved = await createListing(host, { title: "Reserved villa", maxGuests: 2 });
  const compact = await createListing(host, { title: "Compact home", maxGuests: 1 });
  await reserveNights({ host, guest, listing: reserved, checkIn: "2027-05-10", checkOut: "2027-05-12" });

  const incomplete = await request(app).get("/listings?startDate=2027-05-10&guests=2").expect(200);
  assert.match(incomplete.text, /Reserved villa/);
  assert.doesNotMatch(incomplete.text, /Compact home/);

  const invalid = await request(app).get("/listings?startDate=2027-02-30&endDate=2027-03-02&guests=two").expect(200);
  assert.match(invalid.text, /Reserved villa/);
  assert.match(invalid.text, /Compact home/);

  const reversed = await request(app).get("/listings?startDate=2027-05-12&endDate=2027-05-10").expect(200);
  assert.match(reversed.text, /Reserved villa/);
  assert.match(reversed.text, /Compact home/);

  const overCapacity = await request(app)
    .get(`/listings/${compact._id}?startDate=2027-05-12&endDate=2027-05-13&guests=2`)
    .expect(200);
  assert.match(overCapacity.text, /Not available for this 1-night stay for 2 guests/);
});

test("authenticated guests can create a booking with server-calculated reservation facts", async () => {
  const host = await createUser("host");
  await createUser("guest");
  const listing = await createListing(host, { price: 1250, maxGuests: 3 });
  const agent = await login("guest");

  await agent.post(`/listings/${listing._id}/bookings`).type("form").send({
    booking: { checkIn: "2027-06-10", checkOut: "2027-06-13", guests: 2 },
  }).expect(302);

  const booking = await Booking.findOne({ listing: listing._id });
  assert.equal(booking.guest.toString(), (await User.findOne({ username: "guest" }))._id.toString());
  assert.equal(booking.host.toString(), host._id.toString());
  assert.equal(booking.nights, 3);
  assert.equal(booking.nightlyPrice, 1250);
  assert.equal(booking.totalPrice, 3750);
  assert.deepEqual(booking.listingSnapshot.toObject(), {
    title: listing.title,
    location: listing.location,
    country: listing.country,
    imageUrl: listing.image.url,
  });
  const reservedNights = await ReservedNight.find({ booking: booking._id }).sort({ night: 1 });
  assert.deepEqual(
    reservedNights.map((reservedNight) => reservedNight.night.toISOString().slice(0, 10)),
    ["2027-06-10", "2027-06-11", "2027-06-12"],
  );
});

test("guests see only their snapshot-based bookings ordered newest first", async () => {
  const host = await createUser("host");
  const guest = await createUser("guest");
  const otherGuest = await createUser("other-guest");
  const listing = await createListing(host, { title: "Current listing title", location: "Goa", country: "India" });
  const olderBooking = await Booking.create({
    listing: listing._id, guest: guest._id, host: host._id,
    checkIn: new Date("2027-06-10T00:00:00.000Z"), checkOut: new Date("2027-06-12T00:00:00.000Z"),
    guests: 2, nightlyPrice: 1200, nights: 2, totalPrice: 2400,
    listingSnapshot: { title: "Older snapshot stay", location: "Old Goa", country: "India", imageUrl: "https://example.test/older.jpg" },
  });
  const newerBooking = await Booking.create({
    listing: listing._id, guest: guest._id, host: host._id,
    checkIn: new Date("2027-07-10T00:00:00.000Z"), checkOut: new Date("2027-07-13T00:00:00.000Z"),
    guests: 3, nightlyPrice: 1500, nights: 3, totalPrice: 4500, status: "confirmed",
    listingSnapshot: { title: "Newer snapshot stay", location: "Panaji", country: "India", imageUrl: "https://example.test/newer.jpg" },
  });
  await Booking.create({
    listing: listing._id, guest: otherGuest._id, host: host._id,
    checkIn: new Date("2027-08-10T00:00:00.000Z"), checkOut: new Date("2027-08-11T00:00:00.000Z"),
    guests: 1, nightlyPrice: 1200, nights: 1, totalPrice: 1200,
    listingSnapshot: { title: "Other guest stay", location: "Delhi", country: "India", imageUrl: "https://example.test/other.jpg" },
  });
  await Booking.collection.updateOne({ _id: olderBooking._id }, { $set: { createdAt: new Date("2027-01-01T00:00:00.000Z") } });
  await Booking.collection.updateOne({ _id: newerBooking._id }, { $set: { createdAt: new Date("2027-02-01T00:00:00.000Z") } });
  await Listing.updateOne({ _id: listing._id }, { $set: { title: "Changed listing title" } });

  const response = await (await login("guest")).get("/bookings").expect(200);
  assert.match(response.text, /Newer snapshot stay/);
  assert.match(response.text, /Panaji, India/);
  assert.match(response.text, /2027-07-10/);
  assert.match(response.text, /₹4,500/);
  assert.match(response.text, /confirmed/);
  assert.match(response.text, /2027-02-01/);
  assert.match(response.text, /Older snapshot stay/);
  assert.doesNotMatch(response.text, /Other guest stay/);
  assert.doesNotMatch(response.text, /Changed listing title/);
  assert.ok(response.text.indexOf("Newer snapshot stay") < response.text.indexOf("Older snapshot stay"));
  assert.match(response.text, new RegExp(`/bookings/${newerBooking._id}`));
});

test("booking history shows an empty state and requires authentication", async () => {
  const unauthenticated = await request(app).get("/bookings").expect(302);
  assert.equal(unauthenticated.headers.location, "/login");
  await createUser("guest");
  const response = await (await login("guest")).get("/bookings").expect(200);
  assert.match(response.text, /No bookings yet/);
});

test("booking history and details safely render legacy records with missing snapshot data", async () => {
  const host = await createUser("host");
  const guest = await createUser("guest");
  const listing = await createListing(host);
  const bookingId = new mongoose.Types.ObjectId();
  await Booking.collection.insertOne({
    _id: bookingId,
    listing: listing._id,
    guest: guest._id,
    host: host._id,
    checkIn: "not-a-date",
    checkOut: null,
    guests: 1,
    nightlyPrice: 1200,
    nights: 1,
    totalPrice: 1200,
    status: "pending",
    createdAt: "not-a-date",
  });

  const agent = await login("guest");
  for (const route of ["/bookings", `/bookings/${bookingId}`]) {
    const response = await agent.get(route).expect(200);
    assert.match(response.text, /Listing details unavailable/);
    assert.match(response.text, /Location unavailable, Country unavailable/);
    assert.match(response.text, /Image unavailable/);
    assert.match(response.text, /Date unavailable/);
  }
});

test("guests can view only their own booking details from immutable snapshots", async () => {
  const host = await createUser("host");
  const guest = await createUser("guest");
  const otherGuest = await createUser("other-guest");
  const listing = await createListing(host, { title: "Current title", price: 9999 });
  const booking = await Booking.create({
    listing: listing._id,
    guest: guest._id,
    host: host._id,
    checkIn: new Date("2027-09-10T00:00:00.000Z"),
    checkOut: new Date("2027-09-13T00:00:00.000Z"),
    guests: 2,
    nightlyPrice: 1800,
    nights: 3,
    totalPrice: 5400,
    status: "confirmed",
    listingSnapshot: { title: "Snapshot title", location: "Udaipur", country: "India", imageUrl: "https://example.test/snapshot.jpg" },
  });
  await Listing.updateOne({ _id: listing._id }, { $set: { title: "Changed title", location: "Changed location" } });

  const guestAgent = await login("guest");
  const response = await guestAgent.get(`/bookings/${booking._id}`).expect(200);
  assert.match(response.text, new RegExp(booking._id.toString()));
  assert.match(response.text, /Snapshot title/);
  assert.match(response.text, /Udaipur, India/);
  assert.match(response.text, /2027-09-10/);
  assert.match(response.text, /2027-09-13/);
  assert.match(response.text, /<dt class="col-sm-4">Nights<\/dt>\s*<dd class="col-sm-8">3<\/dd>/);
  assert.match(response.text, /<dt class="col-sm-4">Guests<\/dt>\s*<dd class="col-sm-8">2<\/dd>/);
  assert.match(response.text, /₹1,800/);
  assert.match(response.text, /₹5,400/);
  assert.match(response.text, /confirmed/);
  assert.doesNotMatch(response.text, /Changed title/);

  const otherAgent = await login("other-guest");
  const forbidden = await otherAgent.get(`/bookings/${booking._id}`).expect(404);
  assert.doesNotMatch(forbidden.text, /Snapshot title/);
  await guestAgent.get("/bookings/not-an-object-id").expect(404);
  await guestAgent.get(`/bookings/${new mongoose.Types.ObjectId()}`).expect(404);

  const unauthenticated = await request(app).get(`/bookings/${booking._id}`).expect(302);
  assert.equal(unauthenticated.headers.location, "/login");
});

test("hosts see only their reservations, newest first, with snapshot and guest details", async () => {
  const host = await createUser("host");
  const otherHost = await createUser("other-host");
  const guest = await createUser("guest");
  const otherGuest = await createUser("other-guest");
  const listing = await createListing(host, { title: "Current host listing", location: "Goa" });
  const otherListing = await createListing(otherHost, { title: "Other host listing", location: "Delhi" });
  const olderBooking = await createBookingRecord({
    host,
    guest,
    listing,
    fields: { listingSnapshot: { title: "Older reservation snapshot", location: "Old Goa", country: "India", imageUrl: "https://example.test/old.jpg" } },
  });
  const newerBooking = await createBookingRecord({
    host,
    guest,
    listing,
    fields: { listingSnapshot: { title: "Newer reservation snapshot", location: "Panaji", country: "India", imageUrl: "https://example.test/new.jpg" } },
  });
  await createBookingRecord({ host: otherHost, guest: otherGuest, listing: otherListing });
  await Booking.collection.insertOne({
    _id: new mongoose.Types.ObjectId(),
    listing: listing._id,
    guest: new mongoose.Types.ObjectId(),
    host: host._id,
    checkIn: null,
    checkOut: "not-a-date",
    guests: 1,
    nightlyPrice: 1200,
    nights: 1,
    totalPrice: 1200,
    status: "pending",
    createdAt: new Date("2027-03-01T00:00:00.000Z"),
  });
  await Booking.collection.updateOne({ _id: olderBooking._id }, { $set: { createdAt: new Date("2027-01-01T00:00:00.000Z") } });
  await Booking.collection.updateOne({ _id: newerBooking._id }, { $set: { createdAt: new Date("2027-02-01T00:00:00.000Z") } });
  await Listing.updateOne({ _id: listing._id }, { $set: { title: "Changed host listing" } });

  const agent = await login("host");
  const dashboard = await agent.get("/host/bookings").expect(200);
  assert.match(dashboard.text, /Newer reservation snapshot/);
  assert.match(dashboard.text, /guest/);
  assert.match(dashboard.text, /Panaji, India/);
  assert.match(dashboard.text, /Listing details unavailable/);
  assert.match(dashboard.text, /Guest details unavailable/);
  assert.match(dashboard.text, /Date unavailable/);
  assert.doesNotMatch(dashboard.text, /Other host listing/);
  assert.doesNotMatch(dashboard.text, /Changed host listing/);
  assert.ok(dashboard.text.indexOf("Newer reservation snapshot") < dashboard.text.indexOf("Older reservation snapshot"));

  const details = await agent.get(`/host/bookings/${newerBooking._id}`).expect(200);
  assert.match(details.text, /Newer reservation snapshot/);
  assert.match(details.text, /guest@example\.test/);
  assert.match(details.text, /2027-10-10/);
  assert.doesNotMatch(details.text, /Changed host listing/);
});

test("host reservation dashboard has an empty state and requires authentication", async () => {
  const unauthenticated = await request(app).get("/host/bookings").expect(302);
  assert.equal(unauthenticated.headers.location, "/login");
  await createUser("host");
  const response = await (await login("host")).get("/host/bookings").expect(200);
  assert.match(response.text, /No reservations yet/);
});

test("host reservation details and confirmation enforce ownership and pending transitions", async () => {
  const host = await createUser("host");
  const otherHost = await createUser("other-host");
  const guest = await createUser("guest");
  const listing = await createListing(host);
  const booking = await reserveNights({ host, guest, listing, checkIn: "2027-11-10", checkOut: "2027-11-12" });
  const reservedCount = await ReservedNight.countDocuments({ booking: booking._id });
  const hostAgent = await login("host");

  await hostAgent.post(`/host/bookings/${booking._id}/confirm`).expect(302);
  assert.equal((await Booking.findById(booking._id)).status, "confirmed");
  assert.equal(await ReservedNight.countDocuments({ booking: booking._id }), reservedCount);
  await hostAgent.post(`/host/bookings/${booking._id}/confirm`).expect(409);

  const cancelled = await createBookingRecord({ host, guest, listing, fields: { status: "cancelled" } });
  await hostAgent.post(`/host/bookings/${cancelled._id}/confirm`).expect(409);
  await hostAgent.get("/host/bookings/not-an-object-id").expect(404);
  await hostAgent.post("/host/bookings/not-an-object-id/confirm").expect(404);
  await hostAgent.get(`/host/bookings/${new mongoose.Types.ObjectId()}`).expect(404);
  await hostAgent.post(`/host/bookings/${new mongoose.Types.ObjectId()}/confirm`).expect(404);

  const guestAgent = await login("guest");
  await guestAgent.get(`/host/bookings/${booking._id}`).expect(404);
  await guestAgent.post(`/host/bookings/${booking._id}/confirm`).expect(404);
  const otherHostAgent = await login("other-host");
  await otherHostAgent.get(`/host/bookings/${booking._id}`).expect(404);
  await otherHostAgent.post(`/host/bookings/${booking._id}/confirm`).expect(404);

  const unauthenticated = await request(app).get(`/host/bookings/${booking._id}`).expect(302);
  assert.equal(unauthenticated.headers.location, "/login");
});

test("concurrent host confirmation requests permit only one pending transition", async () => {
  const host = await createUser("host");
  const guest = await createUser("guest");
  const listing = await createListing(host);
  const booking = await createBookingRecord({ host, guest, listing });
  const agent = await login("host");

  const responses = await Promise.all([
    agent.post(`/host/bookings/${booking._id}/confirm`),
    agent.post(`/host/bookings/${booking._id}/confirm`),
  ]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [302, 409]);
  assert.equal((await Booking.findById(booking._id)).status, "confirmed");
});

test("guests can cancel their own pending and confirmed bookings and release only their nights", async () => {
  const host = await createUser("host");
  const guest = await createUser("guest");
  const otherGuest = await createUser("other-guest");
  const listing = await createListing(host);
  const pending = await reserveNights({ host, guest, listing, checkIn: "2027-12-10", checkOut: "2027-12-12" });
  const otherBooking = await reserveNights({ host, guest: otherGuest, listing, checkIn: "2027-12-15", checkOut: "2027-12-17" });
  const agent = await login("guest");

  const beforeCancellation = await agent.get(`/bookings/${pending._id}`).expect(200);
  assert.match(beforeCancellation.text, new RegExp(`/bookings/${pending._id}/cancel`));
  await agent.post(`/bookings/${pending._id}/cancel`).expect(302);
  assert.equal((await Booking.findById(pending._id)).status, "cancelled");
  assert.equal(await ReservedNight.countDocuments({ booking: pending._id }), 0);
  assert.equal(await ReservedNight.countDocuments({ booking: otherBooking._id }), 2);
  const afterCancellation = await agent.get(`/bookings/${pending._id}`).expect(200);
  assert.doesNotMatch(afterCancellation.text, new RegExp(`/bookings/${pending._id}/cancel`));
  await agent.post(`/bookings/${pending._id}/cancel`).expect(409);

  const confirmed = await reserveNights({ host, guest, listing, checkIn: "2027-12-20", checkOut: "2027-12-22" });
  const hostAgent = await login("host");
  await hostAgent.post(`/host/bookings/${confirmed._id}/confirm`).expect(302);
  await agent.post(`/bookings/${confirmed._id}/cancel`).expect(302);
  assert.equal((await Booking.findById(confirmed._id)).status, "cancelled");
  assert.equal(await ReservedNight.countDocuments({ booking: confirmed._id }), 0);
});

test("hosts can cancel their own pending and confirmed reservations", async () => {
  const host = await createUser("host");
  const guest = await createUser("guest");
  const listing = await createListing(host);
  const pending = await reserveNights({ host, guest, listing, checkIn: "2028-01-10", checkOut: "2028-01-12" });
  const confirmed = await reserveNights({ host, guest, listing, checkIn: "2028-01-15", checkOut: "2028-01-17" });
  const agent = await login("host");

  const dashboard = await agent.get("/host/bookings").expect(200);
  assert.match(dashboard.text, new RegExp(`/host/bookings/${pending._id}/cancel`));
  await agent.post(`/host/bookings/${pending._id}/cancel`).expect(302);
  await agent.post(`/host/bookings/${confirmed._id}/confirm`).expect(302);
  await agent.post(`/host/bookings/${confirmed._id}/cancel`).expect(302);
  assert.equal((await Booking.findById(pending._id)).status, "cancelled");
  assert.equal((await Booking.findById(confirmed._id)).status, "cancelled");
  assert.equal(await ReservedNight.countDocuments({ booking: pending._id }), 0);
  assert.equal(await ReservedNight.countDocuments({ booking: confirmed._id }), 0);
  const cancelledDetails = await agent.get(`/host/bookings/${confirmed._id}`).expect(200);
  assert.doesNotMatch(cancelledDetails.text, new RegExp(`/host/bookings/${confirmed._id}/cancel`));
});

test("cancellation hides booking existence, rejects invalid states, and requires authentication", async () => {
  const host = await createUser("host");
  const otherHost = await createUser("other-host");
  const guest = await createUser("guest");
  const otherGuest = await createUser("other-guest");
  const listing = await createListing(host);
  const booking = await reserveNights({ host, guest, listing, checkIn: "2028-02-10", checkOut: "2028-02-12" });
  const guestAgent = await login("guest");
  const otherGuestAgent = await login("other-guest");
  const otherHostAgent = await login("other-host");

  await otherGuestAgent.post(`/bookings/${booking._id}/cancel`).expect(404);
  await otherHostAgent.post(`/host/bookings/${booking._id}/cancel`).expect(404);
  await guestAgent.post("/bookings/not-an-object-id/cancel").expect(404);
  await guestAgent.post(`/bookings/${new mongoose.Types.ObjectId()}/cancel`).expect(404);
  const anonymousAgent = await csrfAgent();
  const unauthenticated = await anonymousAgent.post(`/bookings/${booking._id}/cancel`).expect(302);
  assert.equal(unauthenticated.headers.location, "/login");
  const unauthenticatedHost = await anonymousAgent.post(`/host/bookings/${booking._id}/cancel`).expect(302);
  assert.equal(unauthenticatedHost.headers.location, "/login");

  const unexpectedId = new mongoose.Types.ObjectId();
  await Booking.collection.insertOne({
    _id: unexpectedId,
    listing: listing._id,
    guest: guest._id,
    host: host._id,
    checkIn: new Date("2028-02-20T00:00:00.000Z"),
    checkOut: new Date("2028-02-21T00:00:00.000Z"),
    guests: 1,
    nightlyPrice: 1200,
    nights: 1,
    totalPrice: 1200,
    status: "unexpected",
    listingSnapshot: { title: "Legacy stay", location: "Goa", country: "India", imageUrl: "https://example.test/legacy.jpg" },
    createdAt: new Date(),
  });
  await guestAgent.post(`/bookings/${unexpectedId}/cancel`).expect(409);
});

test("cancellation is transactional, concurrent-safe, and releases dates for new bookings", async () => {
  const host = await createUser("host");
  const guest = await createUser("guest");
  const newGuest = await createUser("new-guest");
  const listing = await createListing(host);
  const rollbackBooking = await reserveNights({ host, guest, listing, checkIn: "2028-03-10", checkOut: "2028-03-12" });
  const guestAgent = await login("guest");
  const originalDeleteMany = ReservedNight.deleteMany;
  ReservedNight.deleteMany = async () => { throw new Error("forced cancellation delete failure"); };
  try {
    await guestAgent.post(`/bookings/${rollbackBooking._id}/cancel`).expect(500);
  } finally {
    ReservedNight.deleteMany = originalDeleteMany;
  }
  assert.equal((await Booking.findById(rollbackBooking._id)).status, "pending");
  assert.equal(await ReservedNight.countDocuments({ booking: rollbackBooking._id }), 2);

  const concurrentBooking = await reserveNights({ host, guest, listing, checkIn: "2028-03-15", checkOut: "2028-03-17" });
  const responses = await Promise.all([
    guestAgent.post(`/bookings/${concurrentBooking._id}/cancel`),
    guestAgent.post(`/bookings/${concurrentBooking._id}/cancel`),
  ]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [302, 409]);
  assert.equal((await Booking.findById(concurrentBooking._id)).status, "cancelled");
  assert.equal(await ReservedNight.countDocuments({ booking: concurrentBooking._id }), 0);

  const raceBooking = await reserveNights({ host, guest, listing, checkIn: "2028-03-20", checkOut: "2028-03-22" });
  const hostAgent = await login("host");
  const transitionResponses = await Promise.all([
    guestAgent.post(`/bookings/${raceBooking._id}/cancel`),
    hostAgent.post(`/host/bookings/${raceBooking._id}/confirm`),
  ]);
  assert.ok(transitionResponses.every((response) => [302, 409].includes(response.status)));
  const racedBooking = await Booking.findById(raceBooking._id);
  assert.ok(["confirmed", "cancelled"].includes(racedBooking.status));
  assert.equal(
    await ReservedNight.countDocuments({ booking: raceBooking._id }),
    racedBooking.status === "cancelled" ? 0 : 2,
  );

  const availabilityRaceBooking = await reserveNights({ host, guest, listing, checkIn: "2028-04-01", checkOut: "2028-04-03" });
  const newGuestAgent = await login("new-guest");
  const [cancellationResponse, newBookingResponse] = await Promise.all([
    guestAgent.post(`/bookings/${availabilityRaceBooking._id}/cancel`),
    newGuestAgent.post(`/listings/${listing._id}/bookings`).type("form").send({
      booking: { checkIn: "2028-04-01", checkOut: "2028-04-03", guests: 1 },
    }),
  ]);
  assert.equal(cancellationResponse.status, 302);
  assert.ok([302, 409].includes(newBookingResponse.status));
  assert.equal((await Booking.findById(availabilityRaceBooking._id)).status, "cancelled");
  let occupiedNights = await ReservedNight.countDocuments({
    listing: listing._id,
    night: { $gte: new Date("2028-04-01T00:00:00.000Z"), $lt: new Date("2028-04-03T00:00:00.000Z") },
  });
  assert.ok([0, 2].includes(occupiedNights));
  if (newBookingResponse.status === 409) {
    await newGuestAgent.post(`/listings/${listing._id}/bookings`).type("form").send({
      booking: { checkIn: "2028-04-01", checkOut: "2028-04-03", guests: 1 },
    }).expect(302);
    occupiedNights = await ReservedNight.countDocuments({
      listing: listing._id,
      night: { $gte: new Date("2028-04-01T00:00:00.000Z"), $lt: new Date("2028-04-03T00:00:00.000Z") },
    });
  }
  assert.equal(occupiedNights, 2);

  const releasedBooking = await reserveNights({ host, guest, listing, checkIn: "2028-04-10", checkOut: "2028-04-12" });
  await guestAgent.post(`/bookings/${releasedBooking._id}/cancel`).expect(302);
  await newGuestAgent.post(`/listings/${listing._id}/bookings`).type("form").send({
    booking: { checkIn: "2028-04-10", checkOut: "2028-04-12", guests: 1 },
  }).expect(302);
  assert.equal(await ReservedNight.countDocuments({ listing: listing._id, night: { $gte: new Date("2028-04-10T00:00:00.000Z"), $lt: new Date("2028-04-12T00:00:00.000Z") } }), 2);
});

test("booking creation rejects invalid dates, guest counts, and unavailable stays", async () => {
  const host = await createUser("host");
  await createUser("guest");
  const listing = await createListing(host, { maxGuests: 2 });
  const agent = await login("guest");

  await agent.post(`/listings/${listing._id}/bookings`).type("form").send({
    booking: { checkIn: "2027-02-30", checkOut: "2027-03-02", guests: 1 },
  }).expect(400);
  await agent.post(`/listings/${listing._id}/bookings`).type("form").send({
    booking: { checkIn: "2027-06-10", checkOut: "2027-06-11", guests: 3 },
  }).expect(400);
  await agent.post(`/listings/${listing._id}/bookings`).type("form").send({
    booking: { checkIn: "2027-06-10", checkOut: "2027-06-11", guests: 0 },
  }).expect(400);
  await agent.post("/listings/not-an-id/bookings").type("form").send({
    booking: { checkIn: "2027-06-10", checkOut: "2027-06-11", guests: 1 },
  }).expect(404);
  await agent.post(`/listings/${listing._id}/bookings`).type("form").send({
    booking: { checkIn: "2027-06-10", checkOut: "2027-06-11", guests: 1, totalPrice: 1 },
  }).expect(400);

  await reserveNights({ host, guest: await User.findOne({ username: "guest" }), listing, checkIn: "2027-06-10", checkOut: "2027-06-12" });
  await agent.post(`/listings/${listing._id}/bookings`).type("form").send({
    booking: { checkIn: "2027-06-11", checkOut: "2027-06-13", guests: 1 },
  }).expect(409);
  assert.equal(await Booking.countDocuments({ listing: listing._id }), 1);
});

test("listing owners cannot book their own listings", async () => {
  const host = await createUser("host");
  const listing = await createListing(host);
  const agent = await login("host");

  await agent.post(`/listings/${listing._id}/bookings`).type("form").send({
    booking: { checkIn: "2027-06-10", checkOut: "2027-06-11", guests: 1 },
  }).expect(403);
  assert.equal(await Booking.countDocuments(), 0);
  assert.equal(await ReservedNight.countDocuments(), 0);
});

test("concurrent overlapping booking attempts leave only one reservation", async () => {
  const host = await createUser("host");
  await createUser("guest-one");
  await createUser("guest-two");
  const listing = await createListing(host, { maxGuests: 2 });
  const firstAgent = await login("guest-one");
  const secondAgent = await login("guest-two");
  const bookingRequest = { booking: { checkIn: "2027-06-10", checkOut: "2027-06-12", guests: 1 } };

  const responses = await Promise.all([
    firstAgent.post(`/listings/${listing._id}/bookings`).type("form").send(bookingRequest),
    secondAgent.post(`/listings/${listing._id}/bookings`).type("form").send(bookingRequest),
  ]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [302, 409]);
  assert.equal(await Booking.countDocuments({ listing: listing._id }), 1);
  assert.equal(await ReservedNight.countDocuments({ listing: listing._id }), 2);
});

test("a reservation write failure rolls back the booking transaction", async () => {
  const host = await createUser("host");
  await createUser("guest");
  const listing = await createListing(host);
  const agent = await login("guest");
  const originalInsertMany = ReservedNight.insertMany;
  ReservedNight.insertMany = async () => { throw new Error("forced reservation write failure"); };
  try {
    await agent.post(`/listings/${listing._id}/bookings`).type("form").send({
      booking: { checkIn: "2027-06-10", checkOut: "2027-06-12", guests: 1 },
    }).expect(500);
  } finally {
    ReservedNight.insertMany = originalInsertMany;
  }
  assert.equal(await Booking.countDocuments({ listing: listing._id }), 0);
  assert.equal(await ReservedNight.countDocuments({ listing: listing._id }), 0);
});

test("booking records retain reservation facts and reserved nights are unique per listing date", async () => {
  const host = await createUser("host");
  const guest = await createUser("guest");
  const listing = await createListing(host, { maxGuests: 4 });
  const booking = await Booking.create({
    listing: listing._id,
    guest: guest._id,
    host: host._id,
    checkIn: new Date("2027-05-10T00:00:00.000Z"),
    checkOut: new Date("2027-05-12T00:00:00.000Z"),
    guests: 2,
    nightlyPrice: 1200,
    nights: 2,
    totalPrice: 2400,
    listingSnapshot: {
      title: listing.title,
      location: listing.location,
      country: listing.country,
      imageUrl: listing.image.url,
    },
  });

  assert.equal(booking.status, "pending");
  assert.ok(booking.createdAt);
  assert.ok(booking.updatedAt);

  const indexes = await ReservedNight.collection.indexes();
  assert.ok(indexes.some((index) => index.key.booking === 1 && !index.unique));

  const reservedNight = {
    listing: listing._id,
    booking: booking._id,
    night: new Date("2027-05-10T00:00:00.000Z"),
  };
  await ReservedNight.create(reservedNight);
  await assert.rejects(
    () => ReservedNight.create(reservedNight),
    (error) => error && error.code === 11000,
  );
});
