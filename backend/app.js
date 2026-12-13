const express = require("express");
const app = express();
const mongoose = require("mongoose");
const fs = require("node:fs");
const path = require("path");
const crypto = require("node:crypto");

const ExpressError = require("./utils/ExpressError.js");
const session = require("express-session");
const { MongoStore } = require("connect-mongo");
const passport = require("passport");
const LocalStrategy = require("passport-local");
const User = require("./models/user.js");
const {
  requireDatabaseUrl,
  requireSessionSecret,
} = require("./utils/config.js");
const { deleteImage } = require("./utils/cloudinary.js");

const apiRouter = require("./routes/api.js");

app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "DENY");
  next();
});
app.use(express.json({ limit: "100kb" }));
const frontendDistPath = path.join(__dirname, "..", "frontend", "dist");
const frontendIndexPath = path.join(frontendDistPath, "index.html");
app.use(express.static(frontendDistPath, { index: false }));

const store = MongoStore.create({
  mongoUrl: requireDatabaseUrl(),
  touchAfter: 24 * 60 * 60,
  crypto: {
    secret: requireSessionSecret(),
  },
});

store.on("error", function () {
  // connect-mongo exposes errors here; avoid logging session data or credentials.
  console.error("Session store error");
});
app.locals.sessionStore = store;

const sessionOptions = {
  store: store,
  secret: requireSessionSecret(),
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 7 * 24 * 60 * 60 * 1000,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
  },
};

if (process.env.NODE_ENV === "production")
  app.set("trust proxy", Number(process.env.TRUST_PROXY || 1));

const allowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
);
app.use((req, res, next) => {
  const origin = req.get("origin");
  res.vary("Origin");
  if (origin && allowedOrigins.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    if (req.method === "OPTIONS") {
      res.setHeader(
        "Access-Control-Allow-Methods",
        "GET, HEAD, POST, PUT, PATCH, DELETE",
      );
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type, X-CSRF-Token",
      );
    }
  }
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

app.use(session({ ...sessionOptions, store }));

app.use((req, res, next) => {
  if (!req.session.csrfToken)
    req.session.csrfToken = crypto.randomBytes(32).toString("hex");
  res.locals.csrfToken = req.session.csrfToken;
  next();
});
app.get("/csrf-token", (req, res) =>
  res.json({ csrfToken: req.session.csrfToken }),
);
app.use((req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const token = req.get("x-csrf-token") || req.body?._csrf;
  const expected = req.session.csrfToken;
  const tokenBuffer =
    typeof token === "string" ? Buffer.from(token) : Buffer.alloc(0);
  const expectedBuffer = Buffer.from(expected);
  if (
    tokenBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(tokenBuffer, expectedBuffer)
  ) {
    if (req.path.startsWith("/api/")) {
      return res
        .status(403)
        .json({
          error: { code: "CSRF_INVALID", message: "Invalid request token." },
        });
    }
    return res.status(403).send("Invalid request token.");
  }
  next();
});

app.use(passport.initialize());
app.use(passport.session());
passport.use(new LocalStrategy(User.authenticate()));
passport.serializeUser(User.serializeUser());
passport.deserializeUser(User.deserializeUser());

app.get("/health", (req, res) => res.status(200).json({ status: "ok" }));

app.use("/api/v1", apiRouter);
app.get("/{*splat}", (req, res, next) => {
  if (
    !req.path.startsWith("/api/") &&
    req.accepts("html") &&
    fs.existsSync(frontendIndexPath)
  ) {
    return res.sendFile(frontendIndexPath);
  }
  next(new ExpressError("Page Not Found", 404));
});
app.use((req, res, next) => next(new ExpressError("Page Not Found", 404)));

// error handling middleware
app.use((err, req, res, next) => {
  console.error("[API_ERROR]", {
    method: req.method,
    path: req.originalUrl,
    name: err.name,
    message: err.message,
    stack: err.stack,
  });

  if (req.file && !req.uploadCommitted) {
    deleteImage({ publicId: req.file.filename }).catch(() => {
      console.error("Unable to remove an uncommitted upload");
    });
  }

  let statusCode = err.statusCode || 500;
  let message = err.message || "Oh no, something went wrong.";
  if (err.name === "CastError") {
    statusCode = 404;
    message = "The requested resource does not exist.";
  } else if (err.name === "ValidationError") {
    statusCode = 400;
    message = "The submitted data is invalid.";
  } else if (err.name === "MulterError") {
    statusCode = 400;
    message = "The image upload is invalid or too large.";
  }
  if (statusCode >= 500 && process.env.NODE_ENV === "production") {
    message = "Something went wrong. Please try again later.";
  }
  if (req.path.startsWith("/api/")) {
    const code =
      statusCode === 400
        ? "BAD_REQUEST"
        : statusCode === 401
          ? "UNAUTHENTICATED"
          : statusCode === 403
            ? "FORBIDDEN"
            : statusCode === 404
              ? "NOT_FOUND"
              : statusCode === 409
                ? "CONFLICT"
                : "INTERNAL_ERROR";
    return res.status(statusCode).json({ error: { code, message } });
  }
  res.status(statusCode).json({ error: { code: "REQUEST_FAILED", message } });
});

async function startServer() {
  await mongoose.connect(requireDatabaseUrl());
  const port = process.env.PORT || 8080;
  app.listen(port, () => console.log(`Server listening on port ${port}`));
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error("Unable to connect to the database.");
    process.exitCode = 1;
  });
}

module.exports = app;
