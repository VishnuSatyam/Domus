const Joi = require("joi");

const listingSchema = Joi.object({
  listing: Joi.object({
    title: Joi.string().trim().min(3).max(120).required(),
    description: Joi.string().trim().min(1).max(5000).required(),
    price: Joi.number().min(0).max(10000000).required(),
    // Optional so legacy clients and listings can rely on the model default.
    maxGuests: Joi.number().integer().min(1).max(30),
    country: Joi.string().trim().min(2).max(100).required(),
    location: Joi.string().trim().min(2).max(150).required(),
    category: Joi.string().valid("home", "experience", "service").default("home"),
  }).required().unknown(false),
});

module.exports = { listingSchema };

module.exports.reviewSchema = Joi.object({
  review: Joi.object({
    rating: Joi.number().integer().required().min(1).max(5),
    comment: Joi.string().trim().min(1).max(2000).required(),
  }).required().unknown(false),
});

module.exports.bookingSchema = Joi.object({
  booking: Joi.object({
    checkIn: Joi.string().required(),
    checkOut: Joi.string().required(),
    guests: Joi.number().integer().min(1).max(30).required(),
  }).required().unknown(false),
});
