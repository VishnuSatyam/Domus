const mongoose = require("mongoose");
const Listing = require("../models/listing.js");
const Review = require("../models/review.js");
const ReservedNight = require("../models/reservedNight.js");
const ExpressError = require("../utils/ExpressError.js");
const { imageFromUpload, deleteImage } = require("../utils/cloudinary.js");
const { parseAvailabilitySearch, reservedNightFilter } = require("../utils/availability.js");

const listingFields = ["title", "description", "price", "maxGuests", "country", "location", "category"];
const optionalPrice = (value, name) => {
  if (value === undefined || value === "") return null;
  const parsed = typeof value === "string" ? Number(value) : Number.NaN;
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10000000) {
    throw new ExpressError(`${name} must be a valid price.`, 400);
  }
  return parsed;
};

const listingSummary = (listing) => {
  const ratings = Array.isArray(listing.reviews)
    ? listing.reviews.map((review) => review.rating).filter(Number.isFinite)
    : [];
  return {
    id: listing._id.toString(),
    title: listing.title,
    location: listing.location,
    country: listing.country,
    price: listing.price,
    maxGuests: listing.maxGuests,
    category: listing.category,
    imageUrl: listing.image?.url || null,
    host: listing.owner?.username ? { username: listing.owner.username } : null,
    rating: ratings.length
      ? Math.round((ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length) * 10) / 10
      : null,
    reviewCount: ratings.length,
    isDemo: Boolean(listing.demoSeedKey),
  };
};

const listingDetails = (listing, availability) => ({
  ...listingSummary(listing),
  description: listing.description,
  images: listing.image?.url ? [listing.image.url] : [],
  reviews: (listing.reviews || []).map((review) => ({
    id: review._id.toString(),
    rating: review.rating,
    comment: review.comment,
    createdAt: review.createdAt,
    author: review.author?.username
      ? { id: review.author._id.toString(), username: review.author.username }
      : null,
  })),
  availability,
});

const pickListingFields = (listing) => Object.fromEntries(
  listingFields
    .filter((field) => listing[field] !== undefined)
    .map((field) => [field, listing[field]]),
);

module.exports.index = async (req, res) => {
  const { where = "", category = "all" } = req.query;
  const filters = {};
  const availabilitySearch = parseAvailabilitySearch(req.query);
  const normalizedWhere = String(where).trim();
  const minPrice = optionalPrice(req.query.minPrice, "Minimum price");
  const maxPrice = optionalPrice(req.query.maxPrice, "Maximum price");
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    throw new ExpressError("Minimum price cannot exceed maximum price.", 400);
  }
  const allowedCategories = ["all", "home", "experience", "service"];
  const activeCategory = allowedCategories.includes(category) ? category : "all";

  if (normalizedWhere) {
    const escapedWhere = normalizedWhere.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filters.$or = [
      { location: { $regex: escapedWhere, $options: "i" } },
      { country: { $regex: escapedWhere, $options: "i" } },
      { title: { $regex: escapedWhere, $options: "i" } },
    ];
  }
  if (activeCategory !== "all") {
    // Listings created before categories existed remain visible as Homes.
    filters.category = activeCategory === "home"
      ? { $in: ["home", null] }
      : activeCategory;
  }
  if (minPrice !== null || maxPrice !== null) {
    filters.price = {};
    if (minPrice !== null) filters.price.$gte = minPrice;
    if (maxPrice !== null) filters.price.$lte = maxPrice;
  }

  // A capacity query is independent of dates. Legacy listings that have no
  // persisted maxGuests value retain their schema-default capacity of one.
  if (availabilitySearch.guests > 1) {
    filters.maxGuests = { $gte: availabilitySearch.guests };
  }

  if (availabilitySearch.stay) {
    const unavailableListingIds = await ReservedNight.distinct(
      "listing",
      reservedNightFilter({ stay: availabilitySearch.stay }),
    );
    if (unavailableListingIds.length) filters._id = { $nin: unavailableListingIds };
  }

  const requestedPage = Number.parseInt(req.query.page, 10);
  const page = Number.isInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 10000) : 1;
  const pageSize = 12;
  const listingsQuery = Listing.find(filters).sort({ _id: -1 }).skip((page - 1) * pageSize).limit(pageSize);
  listingsQuery
    .populate("owner", "username")
    .populate("reviews", "rating");
  const [allListings, listingCount] = await Promise.all([
    listingsQuery,
    Listing.countDocuments(filters),
  ]);
  return res.json({
    items: allListings.map(listingSummary),
    pagination: { page, pageSize, pageCount: Math.ceil(listingCount / pageSize), total: listingCount },
  });
};

module.exports.showListing = async (req, res) => {
  const { id } = req.params;
  const availabilitySearch = parseAvailabilitySearch(req.query);

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ExpressError("This listing does not exist.", 404);
  }

  const listingQuery = Listing.findById(id);
  listingQuery
    .populate("owner", "username")
    .populate({
      path: "reviews",
      select: "rating comment createdAt",
      populate: { path: "author", select: "username" },
    });
  const listing = await listingQuery;

  if (!listing) {
    throw new ExpressError("This listing does not exist.", 404);
  }

  let availability = null;
  if (availabilitySearch.stay) {
    const hasCapacity = !availabilitySearch.guests || listing.maxGuests >= availabilitySearch.guests;
    const conflictingNight = hasCapacity && await ReservedNight.exists(
      reservedNightFilter({ listing: listing._id, stay: availabilitySearch.stay }),
    );
    availability = {
      available: hasCapacity && !conflictingNight,
      guests: availabilitySearch.guests,
      nights: availabilitySearch.stay.nights,
    };
  }

  return res.json({ listing: listingDetails(listing, availability) });
};

module.exports.createListing = async (req, res) => {
  if (!req.file) throw new ExpressError("A listing image is required.", 400);
  const newListing = new Listing(pickListingFields(req.body.listing));
  newListing.owner = req.user._id;
  newListing.image = imageFromUpload(req.file);
  await newListing.save();
  req.uploadCommitted = true;

  await newListing.populate("owner", "username");
  return res.status(201).json({ listing: listingDetails(newListing, null) });
};

module.exports.updateListing = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ExpressError("This listing does not exist.", 404);
  }

  const listing = await Listing.findById(id);
  if (!listing) throw new ExpressError("This listing does not exist.", 404);

  Object.assign(listing, pickListingFields(req.body.listing));
  const oldImage = listing.image ? listing.image.toObject() : null;
  if (req.file) listing.image = imageFromUpload(req.file);
  await listing.save();
  req.uploadCommitted = Boolean(req.file);

  // Keep the database pointing to the replacement before cleanup. If cleanup
  // fails, the new image remains usable and the error is reported to operators.
  if (req.file) await deleteImage(oldImage);

  await listing.populate([
    { path: "owner", select: "username" },
    {
      path: "reviews",
      select: "rating comment createdAt",
      populate: { path: "author", select: "username" },
    },
  ]);
  return res.json({ listing: listingDetails(listing, null) });
};

module.exports.destroyListing = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ExpressError("Listing not found", 404);
  }
  const listing = await Listing.findById(id);
  if (!listing) throw new ExpressError("Listing not found", 404);

  // Do external cleanup first: a Cloudinary failure must not leave a deleted
  // listing that can no longer be repaired or retried.
  await deleteImage(listing.image);
  await Review.deleteMany({ _id: { $in: listing.reviews } });
  await listing.deleteOne();
  return res.sendStatus(204);
};

module.exports.hostListings = async (req, res) => {
  const listings = await Listing.find({ owner: req.user._id })
    .sort({ _id: -1 })
    .populate("owner", "username")
    .populate({
      path: "reviews",
      select: "rating comment createdAt",
      populate: { path: "author", select: "username" },
    });
  res.json({ items: listings.map((listing) => listingDetails(listing, null)) });
};
