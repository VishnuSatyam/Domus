const User = require("../models/user.js");
const EmailOtp = require("../models/emailOtp.js");
const crypto = require("node:crypto");
const { sendOtpEmail } = require("../utils/email.js");
const { sessionSecret } = require("../utils/config.js");

const OTP_TTL_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;
const GENERIC_OTP_MESSAGE = "If that email can receive a Domus code, it will arrive shortly.";
const normalizeEmail = (email) => String(email || "").trim().toLowerCase();
const hashOtp = (email, code) => crypto.createHmac("sha256", process.env.OTP_SECRET || sessionSecret).update(`${email}:${code}`).digest("hex");
const ipFor = (req) => req.ip || req.socket.remoteAddress || "unknown";

module.exports.renderVerifyEmail = (req, res) => res.render("users/verify-email", { queryEmail: req.query.email || "" });

module.exports.requestOtp = async (req, res, next) => {
  const email = normalizeEmail(req.body.email);
  if (!/^\S+@\S+\.\S+$/.test(email)) { req.flash("error", "Enter a valid email address."); return res.redirect("/verify-email"); }
  const now = new Date();
  const existing = await EmailOtp.findOne({ email });
  if (existing && existing.resendAvailableAt > now) { req.flash("success", GENERIC_OTP_MESSAGE); return res.redirect("/verify-email"); }
  const ipRequests = await EmailOtp.countDocuments({ requestIp: ipFor(req), createdAt: { $gte: new Date(now - 15 * 60 * 1000) } });
  if (ipRequests >= 5) { req.flash("success", GENERIC_OTP_MESSAGE); return res.redirect("/verify-email"); }
  const user = await User.findOne({ email });
  if (!user) { req.flash("success", GENERIC_OTP_MESSAGE); return res.redirect("/verify-email"); }
  const code = crypto.randomInt(100000, 1000000).toString();
  await EmailOtp.findOneAndUpdate({ email }, { codeHash: hashOtp(email, code), expiresAt: new Date(now.getTime() + OTP_TTL_MS), attempts: 0, resendAvailableAt: new Date(now.getTime() + RESEND_COOLDOWN_MS), requestIp: ipFor(req), $inc: { requestCount: 1 } }, { upsert: true, new: true, setDefaultsOnInsert: true });
  try { await sendOtpEmail({ to: email, code }); } catch (error) { return next(error); }
  req.flash("success", GENERIC_OTP_MESSAGE);
  res.redirect(`/verify-email?email=${encodeURIComponent(email)}`);
};

module.exports.verifyOtp = async (req, res, next) => {
  const email = normalizeEmail(req.body.email); const code = String(req.body.code || "").trim();
  const challenge = await EmailOtp.findOne({ email });
  if (!challenge || challenge.expiresAt <= new Date() || challenge.attempts >= MAX_ATTEMPTS || !/^\d{6}$/.test(code) || !crypto.timingSafeEqual(Buffer.from(challenge.codeHash), Buffer.from(hashOtp(email, code)))) {
    if (challenge) await EmailOtp.updateOne({ _id: challenge._id }, { $inc: { attempts: 1 } });
    req.flash("error", "That verification code is invalid or expired."); return res.redirect(`/verify-email?email=${encodeURIComponent(email)}`);
  }
  const user = await User.findOne({ email });
  if (!user) { req.flash("error", "That verification code is invalid or expired."); return res.redirect("/verify-email"); }
  user.emailVerified = true; user.emailVerifiedAt = new Date(); await user.save();
  await EmailOtp.deleteOne({ _id: challenge._id });
  const redirectUrl = req.session.redirectUrl || "/";
  req.session.regenerate((error) => { if (error) return next(error); req.login(user, (loginError) => { if (loginError) return next(loginError); req.flash("success", "Email verified. Welcome to Domus!"); res.redirect(redirectUrl); }); });
};

module.exports.renderSignup = (req, res) => {
  res.render("users/signup");
};

module.exports.signup = async (req, res, next) => {
  try {
    const { username, email, password } = req.body;
    const newUser = new User({ email, username });
    const registeredUser = await User.register(newUser, password);

    req.login(registeredUser, (err) => {
      if (err) return next(err);

      req.flash("success", "Welcome to Domus!");
      res.redirect("/verify-email");
    });
  } catch (err) {
    req.flash("error", err.message);
    res.redirect("/signup");
  }
};

module.exports.renderLogin = (req, res) => {
  res.render("users/login");
};

module.exports.login = (req, res) => {
  req.flash("success", "Welcome back to Domus!");
  const redirectUrl = res.locals.redirectUrl || "/listings";
  delete req.session.redirectUrl;
  res.redirect(redirectUrl);
};

module.exports.logout = (req, res, next) => {
  req.logout((err) => {
    if (err) {
      return next(err);
    }

    req.flash("success", "You are logged out now.");
    res.redirect("/listings");
  });
};
