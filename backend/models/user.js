const mongoose = require("mongoose");
const Schema = mongoose.Schema;
const passportLocalMongoose = require("passport-local-mongoose").default;

const userSchema = new Schema({
  email: {
    type: String,
    required: true,
    trim: true,
    lowercase: true,
    index: true,
  },
  emailVerified: { type: Boolean, default: false, required: true },
  emailVerifiedAt: Date,
  isDemoHost: { type: Boolean },
});

userSchema.plugin(passportLocalMongoose);
module.exports = mongoose.model("User", userSchema);
