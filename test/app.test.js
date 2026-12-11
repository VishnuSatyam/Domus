process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "test-only-session-secret";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const { after, afterEach, before, test } = require("node:test");
const request = require("supertest");
const { MongoMemoryReplSet } = require("mongodb-memory-server");
const mongoose = require("mongoose");

let mongoServer;
let app;
let Booking;
let Listing;
let ReservedNight;
let Review;
let User;

const listingData = { title: "Quiet apartment", description: "A calm, comfortable place to stay.", price: 1200, country: "India", location: "Goa" };

async function createUser(username) {
  return User.register(new User({ username, email: `${username}@example.test` }), "password123");
}

async function login(username) {
  const agent = request.agent(app);
  await agent.post("/login").type("form").send({ username, password: "password123" }).expect(302);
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
  Listing = require("../models/listing.js");
  ReservedNight = require("../models/reservedNight.js");
  Review = require("../models/review.js");
  User = require("../models/user.js");
  await mongoose.connect(process.env.ATLASDB_URL);
  await ReservedNight.init();
});

afterEach(async () => {
  await Promise.all([
    ReservedNight.deleteMany({}),
    Booking.deleteMany({}),
    Listing.deleteMany({}),
    Review.deleteMany({}),
    User.deleteMany({}),
  ]);
});

after(async () => {
  await app.locals.sessionStore.close();
  await mongoose.disconnect();
  await mongoServer.stop();
});

test("unauthenticated users cannot change listings, create reviews, or create bookings", async () => {
  const owner = await createUser("owner");
  const listing = await createListing(owner);
  await request(app).post("/listings").type("form").send({ listing: listingData }).expect(302);
  await request(app).get(`/listings/${listing._id}/edit`).expect(302);
  await request(app).delete(`/listings/${listing._id}`).expect(302);
  await request(app).post(`/listings/${listing._id}/reviews`).type("form").send({ review: { rating: 5, comment: "Great stay" } }).expect(302);
  await request(app).post(`/listings/${listing._id}/bookings`).type("form").send({
    booking: { checkIn: "2027-06-10", checkOut: "2027-06-11", guests: 1 },
  }).expect(302);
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
