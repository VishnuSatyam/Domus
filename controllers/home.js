const Listing = require("../models/listing.js");

module.exports.index = async (req, res) => {
  const [featured, categories] = await Promise.all([
    Listing.find({}).sort({ _id: -1 }).limit(6).lean(),
    Listing.aggregate([{ $group: { _id: "$category", count: { $sum: 1 } } }]),
  ]);
  res.render("home", { featured, categories: Object.fromEntries(categories.map(({ _id, count }) => [_id || "home", count])) });
};
