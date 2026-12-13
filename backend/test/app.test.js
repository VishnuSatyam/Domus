process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "test-only-session-secret";
process.env.ALLOWED_ORIGINS = "https://domus.test";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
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
const frontendIndexPath = path.resolve(__dirname, "../../frontend/dist/index.html");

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
  return apiLogin(username);
}

async function apiLogin(username) {
  const agent = await csrfAgent();
  await agent.post("/api/v1/auth/login").send({ username, password: "password123" }).expect(200);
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

test("serves the built React app at the root and client routes in production", {
  skip: !fs.existsSync(frontendIndexPath),
}, async () => {
  const previousEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const listingId = new mongoose.Types.ObjectId();
    const routes = [
      "/", "/search?where=Goa", "/saved", `/stays/${listingId}`,
      "/login", "/signup", "/verify-email", "/profile", "/bookings",
      "/host/bookings", "/host/listings", "/host/listings/new",
      `/host/listings/${listingId}/edit`, "/listings", "/listings/new",
      `/listings/${listingId}`, `/listings/${listingId}/edit`,
    ];
    for (const route of routes) {
      const response = await request(app).get(route).expect(200);
      assert.match(response.headers["content-type"], /text\/html/);
      assert.match(response.text, /id="root"/);
    }
  } finally {
    process.env.NODE_ENV = previousEnvironment;
  }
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

test("homepage data is available from the listings API", async () => {
  const host = await createUser("host");
  await createListing(host, { title: "Homepage villa" });
  const response = await request(app).get("/api/v1/listings").expect(200);
  assert.ok(response.body.items.some((listing) => listing.title === "Homepage villa"));
});

test("versioned listing APIs return safe DTOs, filters, and availability", async () => {
  const host = await createUser("api-host");
  const listing = await createListing(host, { title: "API seaside home", price: 1800, maxGuests: 4 });
  const filtered = await request(app)
    .get("/api/v1/listings?where=Goa&minPrice=1500&maxPrice=2000&page=1")
    .expect(200);
  assert.equal(filtered.body.items.length, 1);
  assert.equal(filtered.body.items[0].id, listing._id.toString());
  assert.equal(filtered.body.items[0].host.username, "api-host");
  assert.equal(filtered.body.items[0].rating, null);
  assert.equal(filtered.body.pagination.total, 1);

  const details = await request(app)
    .get(`/api/v1/listings/${listing._id}?startDate=2027-06-10&endDate=2027-06-12&guests=2`)
    .expect(200);
  assert.equal(details.body.listing.availability.available, true);
  assert.deepEqual(details.body.listing.images, ["https://example.test/image.jpg"]);
  assert.equal(details.body.listing.host.email, undefined);
  await request(app).get("/api/v1/listings?minPrice=2000&maxPrice=1000").expect(400);

  const session = await request(app).get("/api/v1/session").expect(200);
  assert.deepEqual(session.body, { authenticated: false, user: null });
});

test("JSON authentication and OTP endpoints preserve session verification rules", async () => {
  const { setResendFactory } = require("../utils/email.js");
  const sent = [];
  setResendFactory(() => ({
  emails: {
    send: async (message) => {
      sent.push(message);
      return { data: { id: "test-email-id" }, error: null };
    },
  },
}));
  try {
    const user = await User.register(new User({
      username: "api-unverified",
      email: "api-unverified@example.test",
    }), "password123");
    const agent = await csrfAgent();
    await agent.post("/api/v1/auth/login")
      .send({ username: user.username, password: "incorrect" })
      .expect(401);
    await agent.post("/api/v1/auth/login")
      .send({ username: user.username, password: "password123" })
      .expect(200);
    agent.setCsrfToken((await agent.get("/csrf-token").expect(200)).body.csrfToken);
    assert.equal((await agent.get("/api/v1/session").expect(200)).body.user.emailVerified, false);

    await agent.post("/api/v1/auth/otp/request")
      .send({ email: user.email })
      .expect(202);
    const code = sent[0].text.match(/\d{6}/)[0];
    const verified = await agent.post("/api/v1/auth/otp/verify")
      .send({ email: user.email, code })
      .expect(200);
    assert.equal(verified.body.user.emailVerified, true);
    assert.equal((await User.findById(user._id)).emailVerified, true);
    await agent.get("/api/v1/session").expect(200);
    agent.setCsrfToken((await agent.get("/csrf-token").expect(200)).body.csrfToken);
    await agent.post("/api/v1/auth/logout").expect(200);
    assert.equal((await agent.get("/api/v1/session").expect(200)).body.authenticated, false);
  } finally {
    setResendFactory();
  }
});

test("JSON signup registers a signed-in but unverified account", async () => {
  const agent = await csrfAgent();
  const response = await agent.post("/api/v1/auth/signup").send({
    username: "api-new-user",
    email: "api-new-user@example.test",
    password: "password123",
  }).expect(201);
  assert.equal(response.body.user.username, "api-new-user");
  assert.equal(response.body.user.emailVerified, false);
  const user = await User.findOne({ username: "api-new-user" }).select("+hash +salt");
  assert.ok(user.hash);
  assert.ok(user.salt);
  assert.equal((await agent.get("/api/v1/session").expect(200)).body.authenticated, true);
});

test("host listing API is verified and owner-scoped, and mutations return JSON", async () => {
  const owner = await createUser("api-listing-owner");
  const otherOwner = await createUser("api-listing-other");
  const listing = await createListing(owner, { title: "Owner dashboard home" });
  const otherListing = await createListing(otherOwner, { title: "Other dashboard home" });
  const pendingUser = await User.register(new User({
    username: "api-listing-pending",
    email: "api-listing-pending@example.test",
  }), "password123");
  const pendingAgent = await apiLogin(pendingUser.username);
  await pendingAgent.get("/api/v1/host/listings").expect(403);

  const ownerAgent = await apiLogin(owner.username);
  const owned = await ownerAgent.get("/api/v1/host/listings").expect(200);
  assert.deepEqual(owned.body.items.map((item) => item.id), [listing._id.toString()]);
  assert.equal(owned.body.items[0].description, listing.description);
  assert.equal(owned.body.items[0].imageUrl, listing.image.url);

  const update = {
    listing: {
      title: "Owner dashboard home updated",
      description: listing.description,
      price: listing.price,
      country: listing.country,
      location: listing.location,
      category: "home",
      maxGuests: listing.maxGuests,
    },
  };
  await ownerAgent.put(`/api/v1/listings/${listing._id}`).send(update).expect(200);
  assert.equal((await Listing.findById(listing._id)).title, update.listing.title);
  await apiLogin(otherOwner.username)
    .then((agent) => agent.put(`/api/v1/listings/${listing._id}`).send(update).expect(403));
  assert.ok(await Listing.exists({ _id: otherListing._id }));
});

test("verified hosts can create listings with a multipart image without external storage", async () => {
  const host = await createUser("multipart-listing-host");
  const agent = await apiLogin(host.username);
  const response = await agent.post("/api/v1/listings")
    .field("listing[title]", "Multipart test stay")
    .field("listing[description]", "A verified upload test.")
    .field("listing[price]", "1800")
    .field("listing[maxGuests]", "2")
    .field("listing[country]", "India")
    .field("listing[location]", "Goa")
    .field("listing[category]", "home")
    .attach("listing[image]", Buffer.from("safe test image"), {
      filename: "stay.jpg",
      contentType: "image/jpeg",
    })
    .expect(201);
  assert.equal(response.body.listing.title, "Multipart test stay");
  assert.match(response.body.listing.imageUrl, /^data:image\/jpeg;base64,/);
  assert.equal(response.body.listing.host.username, host.username);
  assert.ok(await Listing.exists({ _id: response.body.listing.id, owner: host._id }));
});

test("React review APIs preserve verified-user and author authorization", async () => {
  const host = await createUser("api-review-host");
  const listing = await createListing(host);
  const pendingUser = await User.register(new User({
    username: "api-review-pending",
    email: "api-review-pending@example.test",
  }), "password123");
  const pendingAgent = await apiLogin(pendingUser.username);
  await pendingAgent.post(`/api/v1/listings/${listing._id}/reviews`)
    .send({ review: { rating: 5, comment: "Not verified yet." } })
    .expect(403);

  const author = await createUser("api-review-author");
  const authorAgent = await apiLogin(author.username);
  const created = await authorAgent.post(`/api/v1/listings/${listing._id}/reviews`)
    .send({ review: { rating: 5, comment: "A thoughtful stay." } })
    .expect(201);
  assert.equal(created.body.review.author.id, author._id.toString());
  const details = await request(app).get(`/api/v1/listings/${listing._id}`).expect(200);
  assert.equal(details.body.listing.reviews[0].author.id, author._id.toString());

  const otherAgent = await apiLogin(host.username);
  await otherAgent.delete(`/api/v1/listings/${listing._id}/reviews/${created.body.review.id}`)
    .expect(403);
  await authorAgent.delete(`/api/v1/listings/${listing._id}/reviews/${created.body.review.id}`)
    .expect(204);
});

test("versioned booking APIs reuse session authorization and server-side pricing", async () => {
  const host = await createUser("api-booking-host");
  await createUser("api-booking-guest");
  const listing = await createListing(host, { price: 1450, maxGuests: 3 });
  await request(app).get("/api/v1/bookings").expect(401);

  const agent = await login("api-booking-guest");
  const response = await agent.post(`/api/v1/listings/${listing._id}/bookings`)
    .send({ booking: { checkIn: "2027-06-10", checkOut: "2027-06-13", guests: 2 } })
    .expect(201);
  assert.equal(response.body.booking.nightlyPrice, 1450);
  assert.equal(response.body.booking.nights, 3);
  assert.equal(response.body.booking.totalPrice, 4350);
  assert.equal(await Booking.countDocuments({ listing: listing._id }), 1);
  assert.equal((await request(app).get("/csrf-token").expect(200)).body.csrfToken.length, 64);
});

test("React booking API blocks unverified users and permits verified guests", async () => {
  const host = await createUser("react-booking-host");
  const listing = await createListing(host, { price: 1600, maxGuests: 2 });
  const pending = await User.register(new User({
    username: "react-booking-pending",
    email: "react-booking-pending@example.test",
  }), "password123");
  const pendingAgent = await apiLogin(pending.username);
  const blocked = await pendingAgent.post(`/api/v1/listings/${listing._id}/bookings`)
    .send({ booking: { checkIn: "2027-07-10", checkOut: "2027-07-12", guests: 2 } })
    .expect(403);
  assert.equal(blocked.body.error.code, "EMAIL_UNVERIFIED");
  assert.equal(await Booking.countDocuments({ listing: listing._id }), 0);

  const verified = await createUser("react-booking-verified");
  const verifiedAgent = await apiLogin(verified.username);
  await verifiedAgent.post(`/api/v1/listings/${listing._id}/bookings`)
    .send({ booking: { checkIn: "2027-07-10", checkOut: "2027-07-12", guests: 2 } })
    .expect(201);
  assert.equal(await Booking.countDocuments({ listing: listing._id }), 1);
});

test("demo-host creation uses password hashing and never promotes or changes an existing account", async () => {
  const { createDemoHost, readDemoHostCredentials } = require("../init/demoHost.js");
  assert.throws(() => readDemoHostCredentials({}), /Set DEMO_HOST_EMAIL/);
  await assert.rejects(
    createDemoHost({
      email: "production@example.invalid",
      username: "production-demo",
      password: "a-long-test-password",
      nodeEnv: "production",
    }),
    /disabled in production/,
  );

  const existing = await User.register(new User({
    username: "existing-user",
    email: "existing@example.test",
    emailVerified: false,
  }), "password123");
  const originalHash = existing.hash;
  await assert.rejects(
    createDemoHost({
      email: existing.email,
      username: "new-demo-username",
      password: "a-long-test-password",
    }),
    /already exists/,
  );
  const unchanged = await User.findById(existing._id).select("+hash");
  assert.notEqual(unchanged.isDemoHost, true);
  assert.equal(unchanged.emailVerified, false);
  assert.equal(unchanged.hash, originalHash);

  const host = await createDemoHost({
    email: "domus-test-host@example.invalid",
    username: "domus-test-host",
    password: "a-long-test-password",
  });
  assert.equal(host.isDemoHost, true);
  assert.equal(host.emailVerified, true);
  assert.ok(host.emailVerifiedAt instanceof Date);
  const agent = await csrfAgent();
  await agent.post("/api/v1/auth/login").send({
    username: "domus-test-host",
    password: "a-long-test-password",
  }).expect(200);
  const session = await agent.get("/api/v1/session").expect(200);
  assert.equal(session.body.authenticated, true);
  assert.equal(session.body.user.username, "domus-test-host");
});

test("demo seeding is repeatable and leaves non-demo listings untouched", async () => {
  const { seedDemoListings } = require("../init/index.js");
  const { createDemoHost } = require("../init/demoHost.js");
  const owner = await createDemoHost({
    email: "seed-test-host@example.invalid",
    username: "seed-test-host",
    password: "a-long-test-password",
  });
  await createListing(owner, { title: "Existing real listing" });
  await Listing.init();

  assert.equal(await seedDemoListings({ ownerId: owner._id }), 24);
  assert.equal(await seedDemoListings({ ownerId: owner._id }), 24);
  assert.equal(await Listing.countDocuments({ demoSeedKey: { $exists: true } }), 24);
  assert.equal(await Listing.countDocuments({ title: "Existing real listing" }), 1);
  const cities = await Listing.distinct("location", { demoSeedKey: { $exists: true } });
  assert.equal(new Set(cities.map((location) => location.split(", ").pop())).size, 8);
  assert.equal(await Listing.countDocuments({ country: "India", demoSeedKey: { $exists: true } }), 24);
});

test("demo seeding refuses accounts that are not marked synthetic demo hosts", async () => {
  const { seedDemoListings } = require("../init/index.js");
  const user = await createUser("ordinary-host");
  await assert.rejects(seedDemoListings({ ownerId: user._id }), /Only a verified development demo host/);
  assert.equal(await Listing.countDocuments({ demoSeedKey: { $exists: true } }), 0);
});

test("demo seeding does not overwrite another user's listing with a colliding seed key", async () => {
  const { seedDemoListings } = require("../init/index.js");
  const { createDemoHost } = require("../init/demoHost.js");
  const realOwner = await createUser("seed-key-owner");
  const existing = await createListing(realOwner, {
    title: "Keep this real listing",
    demoSeedKey: "domus-demo-v1-gurugram-skyline-retreat",
  });
  const demoHost = await createDemoHost({
    email: "collision-test-host@example.invalid",
    username: "collision-test-host",
    password: "a-long-test-password",
  });
  await Listing.init();

  await assert.rejects(seedDemoListings({ ownerId: demoHost._id }), /duplicate key/);
  const unchanged = await Listing.findById(existing._id);
  assert.equal(unchanged.title, "Keep this real listing");
  assert.equal(unchanged.owner.toString(), realOwner._id.toString());
});

test("demo-host removal deletes only inactive synthetic inventory", async () => {
  const { createDemoHost, removeDemoHost } = require("../init/demoHost.js");
  const realHost = await createUser("real-host");
  const realListing = await createListing(realHost, { title: "Real property" });
  const demoHost = await createDemoHost({
    email: "removable-host@example.invalid",
    username: "removable-host",
    password: "a-long-test-password",
  });
  const demoListing = await createListing(demoHost, {
    title: "Demo property",
    demoSeedKey: "domus-demo-v1-test",
  });

  await assert.rejects(
    removeDemoHost({ username: "real-host", confirmUsername: "real-host" }),
    /No demo host/,
  );
  await assert.rejects(
    removeDemoHost({ username: "removable-host", confirmUsername: "wrong-name" }),
    /same username/,
  );
  const result = await removeDemoHost({
    username: "removable-host",
    confirmUsername: "removable-host",
  });
  assert.deepEqual(result, { username: "removable-host", removedListings: 1 });
  assert.equal(await User.exists({ _id: demoHost._id }), null);
  assert.equal(await Listing.exists({ _id: demoListing._id }), null);
  assert.ok(await User.exists({ _id: realHost._id }));
  assert.ok(await Listing.exists({ _id: realListing._id }));
});

test("demo-host removal refuses accounts with booking activity", async () => {
  const { createDemoHost, removeDemoHost } = require("../init/demoHost.js");
  const host = await createDemoHost({
    email: "active-host@example.invalid",
    username: "active-demo-host",
    password: "a-long-test-password",
  });
  const guest = await createUser("booking-guest");
  const listing = await createListing(host, { demoSeedKey: "domus-demo-v1-active" });
  await createBookingRecord({ host, guest, listing });

  await assert.rejects(
    removeDemoHost({ username: host.username, confirmUsername: host.username }),
    /active or reviewed listings/,
  );
  assert.ok(await User.exists({ _id: host._id }));
  assert.ok(await Listing.exists({ _id: listing._id }));
});

test("email OTP verifies an existing account once and rejects reuse, expiry, and bad attempts", async () => {
  const { setResendFactory } = require("../utils/email.js");
  const sent = [];
  setResendFactory(() => ({
  emails: {
    send: async (message) => {
      sent.push(message);
      return { data: { id: "test-email-id" }, error: null };
    },
  },
}));
  try {
    const user = await User.register(new User({ username: "unverified", email: "unverified@example.test" }), "password123");
    const agent = await csrfAgent();
    await agent.post("/api/v1/auth/otp/request").send({ email: user.email }).expect(202);
    const code = sent[0].text.match(/\d{6}/)[0];
    await agent.post("/api/v1/auth/otp/verify").send({ email: user.email, code }).expect(200);
    assert.equal((await User.findById(user._id)).emailVerified, true);
    agent.setCsrfToken((await agent.get("/csrf-token").expect(200)).body.csrfToken);
    await agent.post("/api/v1/auth/otp/verify").send({ email: user.email, code }).expect(400);
    await EmailOtp.create({ email: "expired@example.test", codeHash: "x", expiresAt: new Date(Date.now() - 1), resendAvailableAt: new Date(), requestIp: "test" });
    await agent.post("/api/v1/auth/otp/verify").send({ email: "expired@example.test", code: "123456" }).expect(400);
  } finally { setResendFactory(); }
});

test("OTP resend enforces cooldown and permits a resend after it expires", async () => {
  const { setResendFactory } = require("../utils/email.js");
  const sent = [];
  setResendFactory(() => ({
  emails: {
    send: async (message) => {
      sent.push(message);
      return { data: { id: "test-email-id" }, error: null };
    },
  },
}));
  try {
    const user = await User.register(new User({ username: "resend-user", email: "resend@example.test" }), "password123");
    const agent = await csrfAgent();
    await agent.post("/api/v1/auth/otp/request").send({ email: user.email }).expect(202);
    assert.equal(sent.length, 1);
    const originalChallenge = await EmailOtp.findOne({ email: user.email });

    await agent.post("/api/v1/auth/otp/request").send({ email: user.email }).expect(202);
    assert.equal(sent.length, 1);
    assert.equal((await EmailOtp.findOne({ email: user.email })).requestCount, 1);

    await EmailOtp.updateOne({ email: user.email }, { resendAvailableAt: new Date(Date.now() - 1) });
    await agent.post("/api/v1/auth/otp/request").send({ email: user.email }).expect(202);
    const resentChallenge = await EmailOtp.findOne({ email: user.email });
    assert.equal(sent.length, 2);
    assert.equal(resentChallenge.requestCount, 2);
    assert.notEqual(resentChallenge.codeHash, originalChallenge.codeHash);
  } finally { setResendFactory(); }
});

test("OTP rejects attempts after the configured maximum, including the correct code", async () => {
  const { setResendFactory } = require("../utils/email.js");
  const sent = [];
  setResendFactory(() => ({
  emails: {
    send: async (message) => {
      sent.push(message);
      return { data: { id: "test-email-id" }, error: null };
    },
  },
}));
  try {
    const user = await User.register(new User({ username: "attempt-user", email: "attempt@example.test" }), "password123");
    const agent = await csrfAgent();
    await agent.post("/api/v1/auth/otp/request").send({ email: user.email }).expect(202);
    const correctCode = sent[0].text.match(/\d{6}/)[0];
    const wrongCode = correctCode === "999999" ? "000001" : "999999";

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await agent.post("/api/v1/auth/otp/verify").send({ email: user.email, code: wrongCode }).expect(400);
    }
    assert.equal((await EmailOtp.findOne({ email: user.email })).attempts, 5);
    await agent.post("/api/v1/auth/otp/verify").send({ email: user.email, code: correctCode }).expect(400);
    assert.equal((await User.findById(user._id)).emailVerified, false);
  } finally { setResendFactory(); }
});

test("CSRF tokens protect unsafe requests with and without Origin", async () => {
  const origin = "https://domus.test";
  const cookieSession = request.agent(app);
  await createUser("csrf-user");
  await request(app).post("/api/v1/auth/logout").expect(403);
  let validToken = (await cookieSession.get("/csrf-token").expect(200)).body.csrfToken;
  await cookieSession.post("/api/v1/auth/login").set("X-CSRF-Token", validToken).send({ username: "csrf-user", password: "password123" }).expect(200);
  validToken = (await cookieSession.get("/csrf-token").expect(200)).body.csrfToken;
  for (const requestOrigin of [undefined, origin]) {
    const missing = cookieSession.post("/api/v1/auth/logout");
    if (requestOrigin) missing.set("Origin", requestOrigin);
    await missing.expect(403);

    const invalid = cookieSession.post("/api/v1/auth/logout").set("X-CSRF-Token", "invalid");
    if (requestOrigin) invalid.set("Origin", requestOrigin);
    await invalid.expect(403);
  }
  await cookieSession.post("/api/v1/auth/logout").set("Origin", origin).set("X-CSRF-Token", validToken).expect(200);

  const noOriginSession = request.agent(app);
  let noOriginToken = (await noOriginSession.get("/csrf-token").expect(200)).body.csrfToken;
  await noOriginSession.post("/api/v1/auth/login").set("X-CSRF-Token", noOriginToken).send({ username: "csrf-user", password: "password123" }).expect(200);
  noOriginToken = (await noOriginSession.get("/csrf-token").expect(200)).body.csrfToken;
  await noOriginSession.post("/api/v1/auth/logout").set("X-CSRF-Token", noOriginToken).expect(200);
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

test("API logout is POST-only and listing pagination validates page input", async () => {
  const host = await createUser("host");
  await createListing(host, { title: "Page one" });
  await request(app).get("/api/v1/auth/logout").expect(404);
  await request(app).get("/api/v1/listings?page=invalid").expect(200);
  await request(app).get("/api/v1/listings?page=9999").expect(200);
});

test("booking endpoint accepts the JSON payload used by the React interface", async () => {
  const host = await createUser("host");
  await createUser("guest");
  const listing = await createListing(host);
  const agent = await login("guest");
  await agent.post(`/api/v1/listings/${listing._id}/bookings`)
    .send({ booking: { checkIn: "2027-06-10", checkOut: "2027-06-12", guests: 1 } })
    .expect(201);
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
  await anonymousAgent.post("/api/v1/listings").send({ listing: listingData }).expect(401);
  await anonymousAgent.delete(`/api/v1/listings/${listing._id}`).expect(401);
  await anonymousAgent.post(`/api/v1/listings/${listing._id}/reviews`).send({ review: { rating: 5, comment: "Great stay" } }).expect(401);
  await anonymousAgent.post(`/api/v1/listings/${listing._id}/bookings`).send({
    booking: { checkIn: "2027-06-10", checkOut: "2027-06-11", guests: 1 },
  }).expect(401);
});

test("unverified users are blocked from protected mutations while verified users can act", async () => {
  const host = await createUser("review-host");
  const listing = await createListing(host);
  await User.register(new User({ username: "pending-user", email: "pending@example.test" }), "password123");
  await createUser("verified-user");

  const pendingAgent = await login("pending-user");
  const blocked = await pendingAgent.post(`/api/v1/listings/${listing._id}/reviews`)
    .send({ review: { rating: 5, comment: "Looks wonderful." } }).expect(403);
  assert.equal(blocked.body.error.code, "EMAIL_UNVERIFIED");
  assert.equal(await Review.countDocuments({ author: (await User.findOne({ username: "pending-user" }))._id }), 0);

  const verifiedAgent = await login("verified-user");
  await verifiedAgent.post(`/api/v1/listings/${listing._id}/reviews`)
    .send({ review: { rating: 5, comment: "Looks wonderful." } }).expect(201);
  const verifiedUser = await User.findOne({ username: "verified-user" });
  assert.equal(await Review.countDocuments({ author: verifiedUser._id }), 1);
});

test("API login preserves the authenticated session for a safe React return path", async () => {
  await createUser("booking-return-user");
  const agent = await csrfAgent();
  const response = await agent.post("/api/v1/auth/login").send({
    username: "booking-return-user",
    password: "password123",
  }).expect(200);
  assert.equal(response.body.authenticated, true);
  assert.equal((await agent.get("/api/v1/session").expect(200)).body.user.username, "booking-return-user");

  const externalAgent = await csrfAgent();
  const externalResponse = await externalAgent.post("/api/v1/auth/login").send({
    username: "booking-return-user",
    password: "password123",
  }).expect(200);
  assert.equal(externalResponse.body.authenticated, true);
});

test("listing detail API returns availability facts without server-rendered forms", async () => {
  const host = await createUser("host");
  const listing = await createListing(host, { maxGuests: 3, price: 1250 });

  const response = await request(app)
    .get(`/api/v1/listings/${listing._id}?startDate=2027-06-10&endDate=2027-06-11&guests=2`)
    .expect(200);
  assert.equal(response.body.listing.maxGuests, 3);
  assert.deepEqual(response.body.listing.availability, { available: true, guests: 2, nights: 1 });
});

test("legacy listing URLs serve the React shell for both owners and visitors", async () => {
  const host = await createUser("host");
  const listing = await createListing(host);
  const page = await request(app).get(`/listings/${listing._id}`).expect(200);
  assert.match(page.text, /id="root"/);
});

test("listing owners can edit and delete, while other users cannot", async () => {
  const owner = await createUser("owner");
  await createUser("other");
  const listing = await createListing(owner);
  const ownerAgent = await login("owner");
  const otherAgent = await login("other");
  await ownerAgent.put(`/api/v1/listings/${listing._id}`).send({ listing: { ...listingData, title: "Updated apartment" } }).expect(200);
  assert.equal((await Listing.findById(listing._id)).title, "Updated apartment");
  await otherAgent.put(`/api/v1/listings/${listing._id}`).send({ listing: { ...listingData, title: "Unauthorized update" } }).expect(403);
  await otherAgent.delete(`/api/v1/listings/${listing._id}`).expect(403);
  assert.ok(await Listing.findById(listing._id));
  await ownerAgent.delete(`/api/v1/listings/${listing._id}`).expect(204);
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
  await otherAgent.delete(`/api/v1/listings/${listing._id}/reviews/${review._id}`).expect(403);
  assert.ok(await Review.findById(review._id));
  const authorAgent = await login("author");
  await authorAgent.delete(`/api/v1/listings/${listing._id}/reviews/${review._id}`).expect(204);
  assert.equal(await Review.findById(review._id), null);
});

test("invalid listing and review input is rejected by server-side validation", async () => {
  const owner = await createUser("owner");
  const listing = await createListing(owner);
  const agent = await login("owner");
  await agent.put(`/api/v1/listings/${listing._id}`).send({ listing: { ...listingData, price: -1 } }).expect(400);
  await agent.put(`/api/v1/listings/${listing._id}`).send({ listing: { title: "Missing fields" } }).expect(400);
  await agent.post(`/api/v1/listings/${listing._id}/reviews`).send({ review: { rating: 6, comment: "Bad rating" } }).expect(400);
  await agent.post(`/api/v1/listings/${listing._id}/reviews`).send({ review: { rating: 4 } }).expect(400);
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

  await agent.put(`/api/v1/listings/${listing._id}`).send({
    listing: { ...listingData, maxGuests: 6 },
  }).expect(200);
  assert.equal((await Listing.findById(listing._id)).maxGuests, 6);

  await agent.put(`/api/v1/listings/${listing._id}`).send({
    listing: { ...listingData, maxGuests: 0 },
  }).expect(400);
  await agent.put(`/api/v1/listings/${listing._id}`).send({
    listing: { ...listingData, maxGuests: 31 },
  }).expect(400);

  // Older clients do not send maxGuests; keep the already configured capacity.
  await agent.put(`/api/v1/listings/${listing._id}`).send({ listing: listingData }).expect(200);
  assert.equal((await Listing.findById(listing._id)).maxGuests, 6);
});

test("invalid and missing resources are handled without database cast failures", async () => {
  const owner = await createUser("owner");
  const listing = await createListing(owner);
  const agent = await login("owner");
  await request(app).get("/api/v1/listings/not-an-object-id").expect(404);
  await request(app).get(`/api/v1/listings/${new mongoose.Types.ObjectId()}`).expect(404);
  await agent.delete(`/api/v1/listings/${listing._id}/reviews/${new mongoose.Types.ObjectId()}`).expect(404);
});

test("listing update preserves an image unless a replacement upload is supplied", async () => {
  const owner = await createUser("owner");
  const listing = await createListing(owner, { image: { url: "https://example.test/old.jpg", publicId: "domus_DEV/old" } });
  const agent = await login("owner");
  await agent.put(`/api/v1/listings/${listing._id}`).send({ listing: { ...listingData, description: "Updated text only" } }).expect(200);
  assert.equal((await Listing.findById(listing._id)).image.url, "https://example.test/old.jpg");
  const controller = require("../controllers/listing.js");
  const { cloudinary } = require("../cloudconfig.js");
  const originalDestroy = cloudinary.uploader.destroy;
  const deleted = [];
  cloudinary.uploader.destroy = async (publicId) => { deleted.push(publicId); return { result: "ok" }; };
  try {
    await controller.updateListing(
      { params: { id: listing._id.toString() }, body: { listing: { ...listingData, category: "home", title: "With replacement" } }, file: { path: "https://example.test/new.jpg", filename: "domus_DEV/new" }, user: owner },
      { json() {} },
    );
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

  const response = await request(app).get("/api/v1/listings?where=goa&category=home").expect(200);
  assert.deepEqual(response.body.items.map((listing) => listing.title), ["Goa home"]);
});

test("availability search filters guest capacity and conflicting reserved nights", async () => {
  const host = await createUser("host");
  const guest = await createUser("guest");
  const available = await createListing(host, { title: "Available villa", maxGuests: 3 });
  const reserved = await createListing(host, { title: "Reserved villa", maxGuests: 4 });
  await createListing(host, { title: "Small studio", maxGuests: 1 });
  await reserveNights({ host, guest, listing: reserved, checkIn: "2027-05-10", checkOut: "2027-05-12" });

  const response = await request(app)
    .get("/api/v1/listings?startDate=2027-05-10&endDate=2027-05-12&guests=2")
    .expect(200);
  assert.deepEqual(response.body.items.map((item) => item.title), ["Available villa"]);
  assert.equal(available.title, "Available villa");
});

test("availability treats checkout as exclusive and reports it on listing details", async () => {
  const host = await createUser("host");
  const guest = await createUser("guest");
  const listing = await createListing(host, { maxGuests: 2 });
  await reserveNights({ host, guest, listing, checkIn: "2027-05-10", checkOut: "2027-05-12" });

  const overlapping = await request(app)
    .get(`/api/v1/listings/${listing._id}?startDate=2027-05-11&endDate=2027-05-13&guests=2`)
    .expect(200);
  assert.deepEqual(overlapping.body.listing.availability, { available: false, guests: 2, nights: 2 });

  const adjacent = await request(app)
    .get(`/api/v1/listings/${listing._id}?startDate=2027-05-12&endDate=2027-05-14&guests=2`)
    .expect(200);
  assert.deepEqual(adjacent.body.listing.availability, { available: true, guests: 2, nights: 2 });
});

test("availability ignores invalid or incomplete dates and safely handles invalid guests", async () => {
  const host = await createUser("host");
  const guest = await createUser("guest");
  const reserved = await createListing(host, { title: "Reserved villa", maxGuests: 2 });
  const compact = await createListing(host, { title: "Compact home", maxGuests: 1 });
  await reserveNights({ host, guest, listing: reserved, checkIn: "2027-05-10", checkOut: "2027-05-12" });

  const incomplete = await request(app).get("/api/v1/listings?startDate=2027-05-10&guests=2").expect(200);
  assert.deepEqual(incomplete.body.items.map((item) => item.title), ["Reserved villa"]);

  const invalid = await request(app).get("/api/v1/listings?startDate=2027-02-30&endDate=2027-03-02&guests=two").expect(200);
  assert.deepEqual(new Set(invalid.body.items.map((item) => item.title)), new Set(["Reserved villa", "Compact home"]));

  const reversed = await request(app).get("/api/v1/listings?startDate=2027-05-12&endDate=2027-05-10").expect(200);
  assert.deepEqual(new Set(reversed.body.items.map((item) => item.title)), new Set(["Reserved villa", "Compact home"]));

  const overCapacity = await request(app)
    .get(`/api/v1/listings/${compact._id}?startDate=2027-05-12&endDate=2027-05-13&guests=2`)
    .expect(200);
  assert.deepEqual(overCapacity.body.listing.availability, { available: false, guests: 2, nights: 1 });
});

test("authenticated guests can create a booking with server-calculated reservation facts", async () => {
  const host = await createUser("host");
  await createUser("guest");
  const listing = await createListing(host, { price: 1250, maxGuests: 3 });
  const agent = await login("guest");

  const response = await agent.post(`/api/v1/listings/${listing._id}/bookings`).send({
    booking: { checkIn: "2027-06-10", checkOut: "2027-06-13", guests: 2 },
  }).expect(201);
  assert.equal(response.body.booking.totalPrice, 3750);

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

  const response = await (await login("guest")).get("/api/v1/bookings").expect(200);
  assert.deepEqual(response.body.items.map((booking) => booking.snapshot.title), [
    "Newer snapshot stay",
    "Older snapshot stay",
  ]);
  assert.equal(response.body.items[0].snapshot.location, "Panaji");
  assert.equal(response.body.items[0].checkIn.iso, "2027-07-10T00:00:00.000Z");
  assert.equal(response.body.items[0].totalPrice, "4,500");
  assert.equal(response.body.items[0].status, "confirmed");
  assert.equal(response.body.items[0].createdAt.iso, "2027-02-01T00:00:00.000Z");
  assert.equal(response.body.items.some((booking) => booking.snapshot.title === "Other guest stay"), false);
  assert.equal(response.body.items.some((booking) => booking.snapshot.title === "Changed listing title"), false);
});

test("booking history shows an empty state and requires authentication", async () => {
  await request(app).get("/api/v1/bookings").expect(401);
  await createUser("guest");
  const response = await (await login("guest")).get("/api/v1/bookings").expect(200);
  assert.deepEqual(response.body.items, []);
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
  const history = await agent.get("/api/v1/bookings").expect(200);
  assert.equal(history.body.items[0].snapshot.title, "Listing details unavailable");
  assert.equal(history.body.items[0].snapshot.location, "Location unavailable");
  assert.equal(history.body.items[0].checkIn.label, "Date unavailable");
  const details = await agent.get(`/api/v1/bookings/${bookingId}`).expect(200);
  assert.equal(details.body.booking.snapshot.title, "Listing details unavailable");
  assert.equal(details.body.booking.snapshot.imageUrl, null);
  assert.equal(details.body.booking.checkOut.label, "Date unavailable");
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
  const response = await guestAgent.get(`/api/v1/bookings/${booking._id}`).expect(200);
  assert.equal(response.body.booking.id, booking._id.toString());
  assert.equal(response.body.booking.snapshot.title, "Snapshot title");
  assert.equal(response.body.booking.snapshot.location, "Udaipur");
  assert.equal(response.body.booking.checkIn.iso, "2027-09-10T00:00:00.000Z");
  assert.equal(response.body.booking.checkOut.iso, "2027-09-13T00:00:00.000Z");
  assert.equal(response.body.booking.nights, "3");
  assert.equal(response.body.booking.guests, "2");
  assert.equal(response.body.booking.nightlyPrice, "1,800");
  assert.equal(response.body.booking.totalPrice, "5,400");
  assert.equal(response.body.booking.status, "confirmed");
  assert.notEqual(response.body.booking.snapshot.title, "Changed title");

  const otherAgent = await login("other-guest");
  await otherAgent.get(`/api/v1/bookings/${booking._id}`).expect(404);
  await guestAgent.get("/api/v1/bookings/not-an-object-id").expect(404);
  await guestAgent.get(`/api/v1/bookings/${new mongoose.Types.ObjectId()}`).expect(404);

  await request(app).get(`/api/v1/bookings/${booking._id}`).expect(401);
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
    createdAt: new Date("2026-03-01T00:00:00.000Z"),
  });
  await Booking.collection.updateOne({ _id: olderBooking._id }, { $set: { createdAt: new Date("2027-01-01T00:00:00.000Z") } });
  await Booking.collection.updateOne({ _id: newerBooking._id }, { $set: { createdAt: new Date("2027-02-01T00:00:00.000Z") } });
  await Listing.updateOne({ _id: listing._id }, { $set: { title: "Changed host listing" } });

  const agent = await login("host");
  const dashboard = await agent.get("/api/v1/host/bookings").expect(200);
  assert.deepEqual(dashboard.body.items.map((booking) => booking.snapshot.title), [
    "Newer reservation snapshot",
    "Older reservation snapshot",
    "Listing details unavailable",
  ]);
  assert.equal(dashboard.body.items[0].snapshot.location, "Panaji");
  assert.equal(dashboard.body.items[0].guest.username, "guest");
  assert.equal(dashboard.body.items[2].guest.username, "Guest details unavailable");
  assert.equal(dashboard.body.items[2].checkOut.label, "Date unavailable");
  assert.equal(dashboard.body.items.some((booking) => booking.snapshot.title === "Other host listing"), false);
  assert.equal(dashboard.body.items.some((booking) => booking.snapshot.title === "Changed host listing"), false);

  const details = await agent.get(`/api/v1/host/bookings/${newerBooking._id}`).expect(200);
  assert.equal(details.body.booking.snapshot.title, "Newer reservation snapshot");
  assert.equal(details.body.booking.guest.email, "guest@example.test");
  assert.equal(details.body.booking.checkIn.iso, "2027-10-10T00:00:00.000Z");
  assert.notEqual(details.body.booking.snapshot.title, "Changed host listing");
});

test("host reservation dashboard has an empty state and requires authentication", async () => {
  await request(app).get("/api/v1/host/bookings").expect(401);
  await createUser("host");
  const response = await (await login("host")).get("/api/v1/host/bookings").expect(200);
  assert.deepEqual(response.body.items, []);
});

test("host reservation details and confirmation enforce ownership and pending transitions", async () => {
  const host = await createUser("host");
  const otherHost = await createUser("other-host");
  const guest = await createUser("guest");
  const listing = await createListing(host);
  const booking = await reserveNights({ host, guest, listing, checkIn: "2027-11-10", checkOut: "2027-11-12" });
  const reservedCount = await ReservedNight.countDocuments({ booking: booking._id });
  const hostAgent = await login("host");

  await hostAgent.post(`/api/v1/host/bookings/${booking._id}/confirm`).expect(200);
  assert.equal((await Booking.findById(booking._id)).status, "confirmed");
  assert.equal(await ReservedNight.countDocuments({ booking: booking._id }), reservedCount);
  await hostAgent.post(`/api/v1/host/bookings/${booking._id}/confirm`).expect(409);

  const cancelled = await createBookingRecord({ host, guest, listing, fields: { status: "cancelled" } });
  await hostAgent.post(`/api/v1/host/bookings/${cancelled._id}/confirm`).expect(409);
  await hostAgent.get("/api/v1/host/bookings/not-an-object-id").expect(404);
  await hostAgent.post("/api/v1/host/bookings/not-an-object-id/confirm").expect(404);
  await hostAgent.get(`/api/v1/host/bookings/${new mongoose.Types.ObjectId()}`).expect(404);
  await hostAgent.post(`/api/v1/host/bookings/${new mongoose.Types.ObjectId()}/confirm`).expect(404);

  const guestAgent = await login("guest");
  await guestAgent.get(`/api/v1/host/bookings/${booking._id}`).expect(404);
  await guestAgent.post(`/api/v1/host/bookings/${booking._id}/confirm`).expect(404);
  const otherHostAgent = await login("other-host");
  await otherHostAgent.get(`/api/v1/host/bookings/${booking._id}`).expect(404);
  await otherHostAgent.post(`/api/v1/host/bookings/${booking._id}/confirm`).expect(404);

  await request(app).get(`/api/v1/host/bookings/${booking._id}`).expect(401);
});

test("concurrent host confirmation requests permit only one pending transition", async () => {
  const host = await createUser("host");
  const guest = await createUser("guest");
  const listing = await createListing(host);
  const booking = await createBookingRecord({ host, guest, listing });
  const agent = await login("host");

  const responses = await Promise.all([
    agent.post(`/api/v1/host/bookings/${booking._id}/confirm`),
    agent.post(`/api/v1/host/bookings/${booking._id}/confirm`),
  ]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409]);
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

  const beforeCancellation = await agent.get(`/api/v1/bookings/${pending._id}`).expect(200);
  assert.equal(beforeCancellation.body.booking.status, "pending");
  await agent.post(`/api/v1/bookings/${pending._id}/cancel`).expect(204);
  assert.equal((await Booking.findById(pending._id)).status, "cancelled");
  assert.equal(await ReservedNight.countDocuments({ booking: pending._id }), 0);
  assert.equal(await ReservedNight.countDocuments({ booking: otherBooking._id }), 2);
  const afterCancellation = await agent.get(`/api/v1/bookings/${pending._id}`).expect(200);
  assert.equal(afterCancellation.body.booking.status, "cancelled");
  await agent.post(`/api/v1/bookings/${pending._id}/cancel`).expect(409);

  const confirmed = await reserveNights({ host, guest, listing, checkIn: "2027-12-20", checkOut: "2027-12-22" });
  const hostAgent = await login("host");
  await hostAgent.post(`/api/v1/host/bookings/${confirmed._id}/confirm`).expect(200);
  await agent.post(`/api/v1/bookings/${confirmed._id}/cancel`).expect(204);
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

  const dashboard = await agent.get("/api/v1/host/bookings").expect(200);
  assert.ok(dashboard.body.items.some((booking) => booking.id === pending._id.toString()));
  await agent.post(`/api/v1/host/bookings/${pending._id}/cancel`).expect(204);
  await agent.post(`/api/v1/host/bookings/${confirmed._id}/confirm`).expect(200);
  await agent.post(`/api/v1/host/bookings/${confirmed._id}/cancel`).expect(204);
  assert.equal((await Booking.findById(pending._id)).status, "cancelled");
  assert.equal((await Booking.findById(confirmed._id)).status, "cancelled");
  assert.equal(await ReservedNight.countDocuments({ booking: pending._id }), 0);
  assert.equal(await ReservedNight.countDocuments({ booking: confirmed._id }), 0);
  const cancelledDetails = await agent.get(`/api/v1/host/bookings/${confirmed._id}`).expect(200);
  assert.equal(cancelledDetails.body.booking.status, "cancelled");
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

  await otherGuestAgent.post(`/api/v1/bookings/${booking._id}/cancel`).expect(404);
  await otherHostAgent.post(`/api/v1/host/bookings/${booking._id}/cancel`).expect(404);
  await guestAgent.post("/api/v1/bookings/not-an-object-id/cancel").expect(404);
  await guestAgent.post(`/api/v1/bookings/${new mongoose.Types.ObjectId()}/cancel`).expect(404);
  const anonymousAgent = await csrfAgent();
  await anonymousAgent.post(`/api/v1/bookings/${booking._id}/cancel`).expect(401);
  await anonymousAgent.post(`/api/v1/host/bookings/${booking._id}/cancel`).expect(401);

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
  await guestAgent.post(`/api/v1/bookings/${unexpectedId}/cancel`).expect(409);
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
    await guestAgent.post(`/api/v1/bookings/${rollbackBooking._id}/cancel`).expect(500);
  } finally {
    ReservedNight.deleteMany = originalDeleteMany;
  }
  assert.equal((await Booking.findById(rollbackBooking._id)).status, "pending");
  assert.equal(await ReservedNight.countDocuments({ booking: rollbackBooking._id }), 2);

  const concurrentBooking = await reserveNights({ host, guest, listing, checkIn: "2028-03-15", checkOut: "2028-03-17" });
  const responses = await Promise.all([
    guestAgent.post(`/api/v1/bookings/${concurrentBooking._id}/cancel`),
    guestAgent.post(`/api/v1/bookings/${concurrentBooking._id}/cancel`),
  ]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [204, 409]);
  assert.equal((await Booking.findById(concurrentBooking._id)).status, "cancelled");
  assert.equal(await ReservedNight.countDocuments({ booking: concurrentBooking._id }), 0);

  const raceBooking = await reserveNights({ host, guest, listing, checkIn: "2028-03-20", checkOut: "2028-03-22" });
  const hostAgent = await login("host");
  const transitionResponses = await Promise.all([
    guestAgent.post(`/api/v1/bookings/${raceBooking._id}/cancel`),
    hostAgent.post(`/api/v1/host/bookings/${raceBooking._id}/confirm`),
  ]);
  assert.ok(transitionResponses.every((response) => [200, 204, 409].includes(response.status)));
  const racedBooking = await Booking.findById(raceBooking._id);
  assert.ok(["confirmed", "cancelled"].includes(racedBooking.status));
  assert.equal(
    await ReservedNight.countDocuments({ booking: raceBooking._id }),
    racedBooking.status === "cancelled" ? 0 : 2,
  );

  const availabilityRaceBooking = await reserveNights({ host, guest, listing, checkIn: "2028-04-01", checkOut: "2028-04-03" });
  const newGuestAgent = await login("new-guest");
  const [cancellationResponse, newBookingResponse] = await Promise.all([
    guestAgent.post(`/api/v1/bookings/${availabilityRaceBooking._id}/cancel`),
    newGuestAgent.post(`/api/v1/listings/${listing._id}/bookings`).send({
      booking: { checkIn: "2028-04-01", checkOut: "2028-04-03", guests: 1 },
    }),
  ]);
  assert.equal(cancellationResponse.status, 204);
  assert.ok([201, 409].includes(newBookingResponse.status));
  assert.equal((await Booking.findById(availabilityRaceBooking._id)).status, "cancelled");
  let occupiedNights = await ReservedNight.countDocuments({
    listing: listing._id,
    night: { $gte: new Date("2028-04-01T00:00:00.000Z"), $lt: new Date("2028-04-03T00:00:00.000Z") },
  });
  assert.ok([0, 2].includes(occupiedNights));
  if (newBookingResponse.status === 409) {
    await newGuestAgent.post(`/api/v1/listings/${listing._id}/bookings`).send({
      booking: { checkIn: "2028-04-01", checkOut: "2028-04-03", guests: 1 },
    }).expect(201);
    occupiedNights = await ReservedNight.countDocuments({
      listing: listing._id,
      night: { $gte: new Date("2028-04-01T00:00:00.000Z"), $lt: new Date("2028-04-03T00:00:00.000Z") },
    });
  }
  assert.equal(occupiedNights, 2);

  const releasedBooking = await reserveNights({ host, guest, listing, checkIn: "2028-04-10", checkOut: "2028-04-12" });
  await guestAgent.post(`/api/v1/bookings/${releasedBooking._id}/cancel`).expect(204);
  await newGuestAgent.post(`/api/v1/listings/${listing._id}/bookings`).send({
    booking: { checkIn: "2028-04-10", checkOut: "2028-04-12", guests: 1 },
  }).expect(201);
  assert.equal(await ReservedNight.countDocuments({ listing: listing._id, night: { $gte: new Date("2028-04-10T00:00:00.000Z"), $lt: new Date("2028-04-12T00:00:00.000Z") } }), 2);
});

test("booking creation rejects invalid dates, guest counts, and unavailable stays", async () => {
  const host = await createUser("host");
  await createUser("guest");
  const listing = await createListing(host, { maxGuests: 2 });
  const agent = await login("guest");

  await agent.post(`/api/v1/listings/${listing._id}/bookings`).send({
    booking: { checkIn: "2027-02-30", checkOut: "2027-03-02", guests: 1 },
  }).expect(400);
  await agent.post(`/api/v1/listings/${listing._id}/bookings`).send({
    booking: { checkIn: "2027-06-10", checkOut: "2027-06-11", guests: 3 },
  }).expect(400);
  await agent.post(`/api/v1/listings/${listing._id}/bookings`).send({
    booking: { checkIn: "2027-06-10", checkOut: "2027-06-11", guests: 0 },
  }).expect(400);
  await agent.post("/api/v1/listings/not-an-id/bookings").send({
    booking: { checkIn: "2027-06-10", checkOut: "2027-06-11", guests: 1 },
  }).expect(404);
  await agent.post(`/api/v1/listings/${listing._id}/bookings`).send({
    booking: { checkIn: "2027-06-10", checkOut: "2027-06-11", guests: 1, totalPrice: 1 },
  }).expect(400);

  await reserveNights({ host, guest: await User.findOne({ username: "guest" }), listing, checkIn: "2027-06-10", checkOut: "2027-06-12" });
  await agent.post(`/api/v1/listings/${listing._id}/bookings`).send({
    booking: { checkIn: "2027-06-11", checkOut: "2027-06-13", guests: 1 },
  }).expect(409);
  assert.equal(await Booking.countDocuments({ listing: listing._id }), 1);
});

test("listing owners cannot book their own listings", async () => {
  const host = await createUser("host");
  const listing = await createListing(host);
  const agent = await login("host");

  await agent.post(`/api/v1/listings/${listing._id}/bookings`).send({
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
    firstAgent.post(`/api/v1/listings/${listing._id}/bookings`).send(bookingRequest),
    secondAgent.post(`/api/v1/listings/${listing._id}/bookings`).send(bookingRequest),
  ]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409]);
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
    await agent.post(`/api/v1/listings/${listing._id}/bookings`).send({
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
