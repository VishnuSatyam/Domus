# Domus

Domus (Latin for "home") is a property rental platform built with a React marketplace, an Express backend, and MongoDB. Users can sign up, list homes, experiences, or services for rent, upload images, browse and search listings, and leave star-rated reviews — with full authentication and ownership-based authorization protecting who can edit or delete what.

## Features

- **User authentication** — sign up, log in, and log out with secure session-based auth (Passport.js + passport-local-mongoose)
- **Authorization** — only a listing's owner can edit or delete it; only a review's author can delete it; protected API routes return appropriate authentication and authorization errors
- **Browse & search listings** — view all available stays in a responsive card grid, filter by category (Homes, Experiences, Services), and search by destination
- **View details** — see full information for a single listing, including price, location, country, and reviews
- **Create, edit & delete listings** — logged-in users can list a place with a title, description, image, price, location, and category, and manage listings they own
- **Image upload** — listing photos are uploaded via Multer and stored on Cloudinary, not the local filesystem; uncommitted uploads are cleaned up automatically if a request fails
- **Reviews & ratings** — logged-in users can leave a star rating (1–5) and comment on a listing; deleting a listing cleans up its associated reviews automatically
- **Server-side validation** — listing and review data is validated with Joi before it touches the database, and Mongoose enforces schema-level integrity underneath
- **Custom error handling** — a centralized JSON error handler for API requests and React error states for invalid IDs, validation failures, upload errors, missing listings, and unmatched routes
- **React application** — responsive discovery, search, stay-detail, saved stays, account/OTP, profile, guest booking, host reservation, listing-management, and review flows backed by the versioned JSON API; saved stays are stored only in the current browser
- **Reservation flow** — check listing availability and request a booking through the API; the server calculates pricing and continues to enforce transactional reserved-night protection

## Production hardening

- Sessions are stored in MongoDB via `connect-mongo` and use `httpOnly`, `sameSite=lax`, and production-only `secure` cookies. The React shell and `GET /csrf-token` initialize session state so each visitor can receive a CSRF token.
- `owner` and `reviews` are never accepted from the browser — listing updates load the existing document, apply only the whitelisted fields, then validate and save.
- New Cloudinary uploads store both a URL and a public ID. Replacing or deleting a listing's image cleans up only assets in the `domus_DEV` folder, and a failed Cloudinary cleanup is surfaced as an error rather than silently ignored.
- Indexes support current filtering and ownership queries: `owner`, `location`, `country`, and `category` on listings; `author` on reviews.
- Missing configuration fails fast: the app refuses to start without `ATLASDB_URL` and a session secret, instead of running with insecure defaults.

## Tech stack

| Layer | Technology |
|---|---|
| Runtime | Node.js (v24+) |
| Server framework | [Express](https://expressjs.com/) 5 |
| Database | MongoDB Atlas (via [Mongoose](https://mongoosejs.com/)) |
| Auth | [Passport.js](https://www.passportjs.org/) (local strategy) + [passport-local-mongoose](https://www.npmjs.com/package/passport-local-mongoose) |
| Sessions | [express-session](https://www.npmjs.com/package/express-session) with [connect-mongo](https://www.npmjs.com/package/connect-mongo) session store |
| Image storage | [Cloudinary](https://cloudinary.com/) via [Multer](https://www.npmjs.com/package/multer) + [multer-storage-cloudinary](https://www.npmjs.com/package/multer-storage-cloudinary) |
| Validation | [Joi](https://joi.dev/) |
| Styling | React application styles |
| Frontend | React + React Router + Vite |
| Testing | Node's built-in test runner + [supertest](https://www.npmjs.com/package/supertest) + [mongodb-memory-server](https://www.npmjs.com/package/mongodb-memory-server); Vitest + Testing Library for the frontend |

## 📂 Project structure

```
Domus/
├── backend/                     # Express API, models, and backend tests
├── frontend/                    # React/Vite application and frontend tests
├── package.json                 # Root development and build scripts
└── .env                         # Local server configuration (not committed)
```

## Setup

### Prerequisites

- [Node.js](https://nodejs.org/) v24+
- A [MongoDB Atlas](https://www.mongodb.com/atlas) cluster (or a local MongoDB instance)
- A free [Cloudinary](https://cloudinary.com/) account (for image uploads)

### Installation

1. Clone the repo and install dependencies:
   ```bash
   git clone https://github.com/VishnuSatyam/Domus.git
   cd Domus
   npm run setup
   ```

2. Create a `.env` file in the project root (never commit it) with the following variables:
   ```env
   ATLASDB_URL=mongodb://127.0.0.1:27017/domus
   SESSION_SECRET=replace-with-a-long-random-secret
   CLOUD_NAME=...
   CLOUD_API_KEY=...
   CLOUD_API_SECRET=...
   NODE_ENV=development
   # Optional: use explicit resolvers when mongodb+srv DNS is blocked locally
   DNS_SERVERS=1.1.1.1,8.8.8.8
   ```
   `SECRET` remains supported as a legacy session-secret name, but `SESSION_SECRET` is preferred. In production, set `NODE_ENV=production` and serve the app over HTTPS so secure session cookies work correctly.

3. (Optional) Create a dedicated synthetic host and seed the database with sample listings. Use a unique email and username and a locally generated password; the host script refuses production and never promotes or changes an existing account:
   ```bash
   $env:NODE_ENV="development"
   $env:DEMO_HOST_EMAIL="domus-demo-host@example.invalid"
   $env:DEMO_HOST_USERNAME="domus-demo-host"
   $env:DEMO_HOST_PASSWORD="<locally generated password of at least 16 characters>"
   npm run seed:host
   $env:SEED_OWNER_USERNAME=$env:DEMO_HOST_USERNAME
   npm run seed:demo
   $env:DEMO_HOST_PASSWORD=$null
   ```
   The `.invalid` email domain is reserved for examples; replace the example identity with unique values for your local database. On macOS/Linux, export the same variables before running `npm run seed:host`, then set `SEED_OWNER_USERNAME` to the demo username and run `npm run seed:demo`. The seeder only upserts its own 24 demo records; it does not delete existing listings or users. Clear the password environment variable after creation.

4. Start both applications for local development:
   ```bash
   npm run dev
   ```
   The command starts Express on port 8080 and Vite on port 5173. Vite serves React and proxies API, CSRF-token, and health requests to Express. Keep this terminal open while developing; use `Ctrl+C` to stop both processes. The individual `dev:backend` and `dev:frontend` scripts are also available.

5. To build and serve the frontend with Express:
   ```bash
   npm run build
   npm start
   ```
   Express serves the built React application and static assets for browser routes, while continuing to expose backend functionality through its JSON APIs.

## Tests

```bash
npm test
npm run test:watch
npm run test:frontend
```

The route tests use `mongodb-memory-server`, which spins up a temporary, isolated database — they never touch your configured `ATLASDB_URL` or a real Cloudinary account (Cloudinary deletion is mocked for the image-replacement test).

## Maintenance scripts

The demo-host lifecycle is development-only. To remove the synthetic host, set `DEMO_HOST_USERNAME` to the exact synthetic username and `DEMO_HOST_DELETE_CONFIRM` to that same value, then run `npm run remove:demo-host`:

```powershell
$env:DEMO_HOST_USERNAME="the-synthetic-host"
$env:DEMO_HOST_DELETE_CONFIRM=$env:DEMO_HOST_USERNAME
npm run remove:demo-host
```

On macOS/Linux, run `DEMO_HOST_USERNAME=the-synthetic-host DEMO_HOST_DELETE_CONFIRM=the-synthetic-host npm run remove:demo-host`. Removal deletes only listings with the Domus demo-seed marker and the marked synthetic user. It refuses to proceed if the account owns non-demo listings, has bookings or payment attempts, authored reviews, or if its demo listings have reviews or reserved nights. Real users and listings are never selected for removal. Do not use the historical owner-backfill migration as a demo-host setup tool.

## Security, authentication, and deployment

- Sessions use MongoDB with HTTP-only, SameSite cookies; verified email is required for marketplace mutations.
- Signup creates accounts. OTP verification only verifies an existing account; OTP values are hashed, expire after five minutes, and enforce resend/attempt controls.
- All unsafe requests require a session-bound CSRF token, regardless of whether an `Origin` header is present. HTML forms receive the token from the page and submit it automatically; API clients should fetch `GET /csrf-token` with credentials and send `X-CSRF-Token`. CORS origin allowlisting does not replace CSRF validation, and this app does not currently exempt any non-cookie API authentication path.
- Listing discovery uses stable newest-first pagination (12 results per page). Booking creation/cancellation remain transactional, and the unique `ReservedNight` index prevents overlapping reservations.
- Render: set `NODE_ENV=production`, `TRUST_PROXY=1`, `ALLOWED_ORIGINS`, Atlas, Cloudinary, SMTP, `SESSION_SECRET`, and `OTP_SECRET`. Use `/health` for the health check.
- Razorpay is payment-model groundwork only; no live order, signature, webhook, or refund processing is implemented.

The historical owner-backfill migration is retained for databases created before listings had a required `owner` field. It uses `ATLASDB_URL` and refuses to run unless explicitly confirmed:

```bash
CONFIRM_LISTING_OWNER_BACKFILL=true node utils/backfillListingOwners.js
```

It assigns ownerless listings to the first existing user, so inspect the target database and back it up before running it.

## Routes

### React marketplace and JSON API

React handles all browser-facing routes in development and production, including `/`, `/search`, `/stays/:listingId`, `/saved`, `/login`, `/signup`, `/verify-email`, `/profile`, `/bookings`, `/bookings/:bookingId`, `/host/bookings`, `/host/bookings/:bookingId`, `/host/listings`, `/host/listings/new`, and `/host/listings/:listingId/edit`. Older `/listings` URLs remain client-side redirects to the matching React routes. Express serves the built React app for browser navigation and provides the same-origin `/api/v1` JSON API:

| Method | Route | Description | Auth required |
|---|---|---|---|
| GET | `/api/v1/session` | Current session user and email-verification state | No |
| GET | `/api/v1/listings` | Paginated listing search, filters, and availability | No |
| GET | `/api/v1/listings/:id` | Listing details, genuine reviews, and optional availability | No |
| POST | `/api/v1/auth/signup` and `/api/v1/auth/login` | Register or authenticate using the existing Passport session | No (CSRF required) |
| POST | `/api/v1/auth/logout` | End the current authenticated session | No (CSRF required) |
| POST | `/api/v1/auth/otp/request` and `/api/v1/auth/otp/verify` | Request or verify an email OTP | No authenticated user; CSRF required |
| POST, PUT, DELETE | `/api/v1/listings` and `/api/v1/listings/:id` | Create, update, and delete owned listings; image upload uses existing Cloudinary handling | Yes, verified; owner for update/delete |
| GET | `/api/v1/host/listings` | List the current host's listings | Yes, verified |
| POST | `/api/v1/listings/:id/bookings` | Request a booking; server calculates price | Yes, verified |
| GET | `/api/v1/bookings` and `/api/v1/bookings/:bookingId` | Guest bookings | Yes, verified |
| POST | `/api/v1/bookings/:bookingId/cancel` | Cancel a guest booking | Yes, verified |
| GET | `/api/v1/host/bookings` and `/api/v1/host/bookings/:bookingId` | Host reservations | Yes, verified |
| POST | `/api/v1/host/bookings/:bookingId/confirm` or `/cancel` | Manage a host reservation | Yes, verified |
| POST | `/api/v1/listings/:id/reviews` | Create a review | Yes, verified |
| DELETE | `/api/v1/listings/:id/reviews/:reviewId` | Delete the author's review | Yes, verified |

Unsafe API requests require a session-bound CSRF token from `GET /csrf-token` in `X-CSRF-Token`. The frontend client refreshes and retries once only when the server explicitly rejects a stale token. React's sign-up, sign-in, and email-verification flows reuse the existing Passport and OTP services. The saved-stay list is local to the browser and is not account-synced.

## 📌 Notes

- Prices are displayed in Indian Rupees (₹).
- Listings belong to one of three categories — Home, Experience, or Service — filterable from the navbar; listings created before categories existed still appear under "Homes".
- Deleting a listing also deletes all of its associated reviews and its Cloudinary image.

## 🤝 Contributing

Contributions, issues, and feature requests are welcome. Feel free to open a pull request or file an issue.

## 📄 License

This project is licensed under the ISC License.
