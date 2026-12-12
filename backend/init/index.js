const mongoose = require("mongoose");
const initData = require("./data.js");
const Listing = require("../models/listing.js");
const User = require("../models/user.js");
const { requireDatabaseUrl } = require("../utils/config.js");

async function seedDemoListings({
  ListingModel = Listing,
  UserModel = User,
  ownerId,
  records = initData.data,
}) {
  if (!ownerId) throw new Error("A verified demo host is required.");
  const owner = await UserModel.findOne({
    _id: ownerId,
    emailVerified: true,
    isDemoHost: true,
  }).select("_id");
  if (!owner) throw new Error("Only a verified development demo host can own demo listings.");

  for (const record of records) {
    const demoSeedKey = `domus-demo-v1-${record.key}`;
    await ListingModel.updateOne(
      { demoSeedKey, owner: ownerId },
      {
        $set: {
          title: record.title,
          description: record.description,
          image: { url: record.image, filename: demoSeedKey },
          price: record.price,
          maxGuests: record.maxGuests,
          location: record.location,
          country: record.country,
          category: record.category,
          owner: ownerId,
        },
        $setOnInsert: { demoSeedKey },
      },
      { upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );
  }
  return records.length;
}

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Demo inventory seeding is disabled in production.");
  }
  const username = String(process.env.SEED_OWNER_USERNAME || "").trim();
  if (!username) throw new Error("Set SEED_OWNER_USERNAME to a verified development demo host.");

  await mongoose.connect(requireDatabaseUrl());
  try {
    await Listing.init();
    const owner = await User.findOne({
      username,
      emailVerified: true,
      isDemoHost: true,
    }).select("_id");
    if (!owner) throw new Error("Create a verified development demo host before seeding listings.");
    const count = await seedDemoListings({ ownerId: owner._id });
    console.log(`Seeded ${count} Domus demo listings for ${username}.`);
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

module.exports = { seedDemoListings };
