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
const userDto = (user) => ({
  id: user._id.toString(),
  username: user.username,
  email: user.email,
  emailVerified: user.emailVerified,
});
const sendOtpError = (res, code, message) => res.status(400).json({
  error: { code, message },
});
const hashOtp = (email, code) => crypto.createHmac("sha256", process.env.OTP_SECRET || sessionSecret)
  .update(`${email}:${code}`)
  .digest("hex");
const ipFor = (req) => req.ip || req.socket.remoteAddress || "unknown";

module.exports.requestOtp = async (req, res, next) => {
  const email = normalizeEmail(req.body.email);
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    return sendOtpError(res, "INVALID_EMAIL", "Enter a valid email address.");
  }
  const now = new Date();
  const existing = await EmailOtp.findOne({ email });
  if (existing && existing.resendAvailableAt > now) {
    return res.status(202).json({ message: GENERIC_OTP_MESSAGE });
  }
  const ipRequests = await EmailOtp.countDocuments({
    requestIp: ipFor(req),
    createdAt: { $gte: new Date(now.getTime() - 15 * 60 * 1000) },
  });
  if (ipRequests >= 5) return res.status(202).json({ message: GENERIC_OTP_MESSAGE });
  const user = await User.findOne({ email });
  if (!user) return res.status(202).json({ message: GENERIC_OTP_MESSAGE });

  const code = crypto.randomInt(100000, 1000000).toString();
  await EmailOtp.findOneAndUpdate(
    { email },
    {
      codeHash: hashOtp(email, code),
      expiresAt: new Date(now.getTime() + OTP_TTL_MS),
      attempts: 0,
      resendAvailableAt: new Date(now.getTime() + RESEND_COOLDOWN_MS),
      requestIp: ipFor(req),
      $inc: { requestCount: 1 },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  try {
    await sendOtpEmail({ to: email, code });
  } catch (error) {
    return next(error);
  }
  return res.status(202).json({ message: GENERIC_OTP_MESSAGE });
};

module.exports.verifyOtp = async (req, res, next) => {
  const email = normalizeEmail(req.body.email);
  const code = String(req.body.code || "").trim();
  const challenge = await EmailOtp.findOne({ email });
  if (
    !challenge
    || challenge.expiresAt <= new Date()
    || challenge.attempts >= MAX_ATTEMPTS
    || !/^\d{6}$/.test(code)
    || !crypto.timingSafeEqual(Buffer.from(challenge.codeHash), Buffer.from(hashOtp(email, code)))
  ) {
    if (challenge) await EmailOtp.updateOne({ _id: challenge._id }, { $inc: { attempts: 1 } });
    return sendOtpError(res, "OTP_INVALID", "That verification code is invalid or expired.");
  }
  const user = await User.findOne({ email });
  if (!user) return sendOtpError(res, "OTP_INVALID", "That verification code is invalid or expired.");

  user.emailVerified = true;
  user.emailVerifiedAt = new Date();
  await user.save();
  await EmailOtp.deleteOne({ _id: challenge._id });
  req.session.regenerate((error) => {
    if (error) return next(error);
    req.login(user, (loginError) => {
      if (loginError) return next(loginError);
      return res.json({ authenticated: true, user: userDto(user) });
    });
  });
};

module.exports.signup = async (req, res, next) => {
  try {
    const { username, email, password } = req.body;
    const registeredUser = await User.register(new User({ email, username }), password);
    req.login(registeredUser, (error) => {
      if (error) return next(error);
      return res.status(201).json({
        authenticated: true,
        requiresEmailVerification: true,
        user: userDto(registeredUser),
      });
    });
  } catch (error) {
    return res.status(400).json({
      error: { code: "SIGNUP_INVALID", message: error.message || "Unable to create the account." },
    });
  }
};

module.exports.login = (req, res) => res.json({
  authenticated: true,
  user: userDto(req.user),
});

module.exports.logout = (req, res, next) => {
  req.logout((error) => {
    if (error) return next(error);
    return res.json({ authenticated: false, user: null });
  });
};
