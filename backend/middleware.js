const mongoose = require("mongoose");
const Listing = require("./models/listing.js");
const Review = require("./models/review.js");

module.exports.isLoggedIn = (message) => (req, res, next) => {
    if (!req.isAuthenticated()) {
        return res.status(401).json({ error: { code: "UNAUTHENTICATED", message } });
    }
    next();
};

module.exports.isVerified = (message = "Please verify your email to continue.") => (req, res, next) => {
    if (!req.user || !req.user.emailVerified) {
        return res.status(403).json({ error: { code: "EMAIL_UNVERIFIED", message } });
    }
    next();
};

module.exports.isOwner = async (req, res, next) => {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(404).json({ error: { code: "NOT_FOUND", message: "This listing does not exist." } });
    }

    const listing = await Listing.findById(id);
    if (!listing) {
        return res.status(404).json({ error: { code: "NOT_FOUND", message: "This listing does not exist." } });
    }

    if (!listing.owner || !listing.owner.equals(req.user._id)) {
        return res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to do that." } });
    }

    next();
};

module.exports.isReviewAuthor = async (req, res, next) => {
    const { id, reviewId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(reviewId)) {
        return res.status(404).json({ error: { code: "NOT_FOUND", message: "This review does not exist." } });
    }

    const review = await Review.findById(reviewId);
    if (!review) {
        return res.status(404).json({ error: { code: "NOT_FOUND", message: "This review does not exist." } });
    }

    if (!review.author || !review.author.equals(req.user._id)) {
        return res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to do that." } });
    }

    next();
};
