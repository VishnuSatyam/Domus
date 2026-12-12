# Migration inventory: EJS to React

Date: 2026-12-12

## Scope and baseline

- Repository root: `C:\Domus`.
- Backend package: `backend/` (Express 5, MongoDB/Mongoose, Passport sessions).
- Frontend package: `frontend/` (React 19, React Router 7, Vite 8).
- Migration: retire the EJS user interface while preserving Express business logic and the `/api/v1` contract. The target is the existing React application in `frontend/`, not a new package.
- The source tree is a previously uncommitted B1/B2 hybrid: both EJS and React are present. No source code was changed for this migration before this inventory.
- Baseline state: `pristine-baseline` for the current hybrid tree (no migration repair was needed). The Git worktree was already dirty from the preceding B1/B2 work.
- Manual baseline evidence: backend `npm test` passed 61/61; frontend `npm run test:frontend` passed 9/9 across 5 files; `npm run build` succeeded (Vite transformed 2,232 modules). These were run immediately before migration edits.
- Runtime-validation limitation: the required `typescript_validate_runtime` tool was not exposed in the available tool catalog. No eval-plan result was fabricated. The previous B1/B2 session had verified Express/Vite startup, API-backed React listing discovery, booking authorization, and desktop/mobile layouts, but that is not a persisted migration baseline.
- This inventory records the pre-migration source state. The final implementation outcome and fresh validation evidence are recorded below under **Final migration evidence**.

## Source framework and configuration

- Express configures `ejs-mate`, sets `view engine` to `ejs`, and points views to `backend/views`.
- `backend/app.js` mounts server-rendered listing, booking, review, and user routers. Development `GET /` renders EJS; production `GET /` serves the React build when it exists.
- React is already served from `frontend/dist` in production and used through Vite in development. Its current routes are `/`, `/search`, `/stays/:listingId`, and `/saved`, plus a client-side wildcard page.
- `frontend/vite.config.js` proxies JSON API, CSRF, health, auth-page, and legacy EJS asset paths to Express. Auth-page and EJS-asset proxy entries must be removed or replaced when React owns those routes.
- Stable commands to preserve: root `npm start`, `npm run dev:backend`, `npm run dev:frontend`, `npm run build`, `npm test`, and `npm run test:frontend`. Backend Node engine is pinned to 24.14.0; this migration does not require a runtime change.
- Official target guidance consulted: React Router declarative routing documentation at `https://reactrouter.com/start/declarative/routing`. The migration skill has no curated EJS-to-React pair guide.

## Legacy page and feature inventory

There are exactly 16 EJS templates:

| Family | Count | Templates / behavior | React replacement status before migration |
|---|---:|---|---|
| Auth and verification | 3 | `users/login.ejs`, `users/signup.ejs`, `users/verify-email.ejs` | Missing. `/api/v1/session` exists; there are no JSON login/signup/OTP endpoints or React forms. |
| Listings | 4 | `listings/index.ejs`, `show.ejs`, `new.ejs`, `edit.ejs` | Discovery and detail exist in React. Create/edit/delete screens and corresponding JSON write APIs are missing. |
| Guest bookings | 2 | `bookings/index.ejs`, `bookings/show.ejs` | JSON APIs exist; React list/detail/cancel screens are missing. |
| Host reservations | 2 | `hostBookings/index.ejs`, `hostBookings/show.ejs` | JSON APIs exist; React list/detail/confirm/cancel screens are missing. |
| Home | 1 | `home.ejs` | Replaced by `HomePage.jsx`. |
| Shared layout/navigation | 3 | `layouts/boilerplate.ejs`, `includes/navbar.ejs`, `includes/footer.ejs` | Replaced by `App.jsx`, `SiteHeader.jsx`, and `SiteFooter.jsx`. |
| Error page | 1 | `error.ejs` | React wildcard page exists; Express error handler still renders EJS for non-API errors. |
| **Total** | **16** |  |  |

Reviews are embedded in `listings/show.ejs`. The JSON read DTO includes reviews and POST/DELETE review APIs exist, but React currently renders reviews only and has no create/delete controls.

There is no EJS user-profile page or profile-edit feature. The session endpoint exposes username, email, and verification state; a React profile overview can use that existing behavior without inventing account-edit semantics.

## Express route and controller inventory

| Route family | Existing user-facing behavior | Existing backend/API behavior |
|---|---|---|
| `/` | EJS in development; React build in production | `homeController.index` performs featured/category queries for EJS only. |
| `/listings` and `/listings/:id` | EJS browse/detail pages; POST create, PUT update, DELETE; `/new` and `/:id/edit` render forms | `/api/v1/listings` and `/api/v1/listings/:id` provide filtered search, safe DTOs, reviews, and availability. No JSON listing write or host-listings endpoints. |
| `/listings/:id/reviews` and `/:id/reviews/:reviewId` | EJS forms/redirects | Same routes are reused beneath `/api/v1`; JSON create/delete, verified-session and author checks already exist. |
| `/bookings`, `/bookings/:bookingId`, `/host/bookings...` | EJS guest/host dashboards and action forms | Same handlers are reused beneath `/api/v1`; guest/host list/detail, cancel, confirm, and transactional booking APIs exist. |
| `/login`, `/signup`, `/logout`, `/verify-email...` | EJS forms and redirects | Passport local auth, signup hashing, OTP lifecycle, session regeneration, and CSRF exist only through form routes. No JSON equivalents exist. |

Controller render branches exist in `home`, `listing`, `bookings`, and `users`; the app error handler also renders `error.ejs`. Authorization and business logic live in `middleware.js`, controllers, models, and booking utilities and must remain.

## EJS-only assets and dependency preflight

- EJS-only backend assets: `backend/public/css/style.css`, `backend/public/css/rating.css`, and `backend/public/js/script.js`. React imports its own `frontend/src/styles.css`; no React source references those backend assets.
- EJS-related backend dependencies: `ejs` and `ejs-mate`.
- `method-override` only supports legacy form PUT/DELETE; `connect-flash` is used by EJS controller redirects/layouts. Remove them only after their EJS paths are retired and no active backend consumer remains.
- `backend/package.json` and its lockfile root match; `frontend/package.json` and its lockfile root match.
- Lockfile preflight found no non-registry package sources. Lifecycle packages are `mongodb-memory-server` (backend) and `fsevents` (frontend); tests use the configured local MongoDB binary where available. No dependency installation was needed for the source baseline.
- Production/static dependencies also used by React/API behavior—Express, sessions, Passport, Mongoose, Joi, Multer, Cloudinary, and Nodemailer—are not EJS-only and must remain.

## Existing API surface (must remain)

The current `/api/v1` router exposes 13 routes:

1. `GET /session`.
2. `GET /listings` and `GET /listings/:id`.
3. Guest booking list/detail/create/cancel.
4. Host booking list/detail/confirm/cancel.
5. Review create/delete.

All unsafe requests use the session-bound CSRF token. Booking and review mutations require authenticated, verified users; ownership and review-author middleware remain enforced. The unique `ReservedNight` index and booking/cancellation transactions remain unchanged.

The React client currently wraps session lookup, listing search/detail, and booking creation only. It does not yet wrap auth/OTP, listing CRUD, reviews, booking management, or host listing operations.

## Contract changes

| Contract | Source value | Target value | Why required | Alternatives considered | Validation evidence | Approval status |
|---|---|---|---|---|---|---|
| User-facing renderer | EJS templates on legacy routes; React on 4 routes | React Router owns all browser pages; Express serves the React build in production and retains JSON/business APIs | Explicit request for one React frontend | Keep EJS fallback; rejected because it leaves a second frontend | Baseline tests/build pass; target route validation is pending | approved change |
| Public paths | Legacy `/listings`, `/login`, `/signup`, `/verify-email`, booking pages render EJS | React routes own paths; legacy listing URLs should redirect to React equivalents; `/api/v1` remains stable | Keep direct links and refresh behavior without EJS | Delete legacy paths; rejected because it breaks existing links | To be validated with direct refresh and route/API tests | approved change |
| Production dependencies | `ejs`, `ejs-mate`; form-only `method-override`/`connect-flash` | Remove only after all EJS consumers are gone | Retire renderer and legacy form-only glue | Keep unused packages; rejected as unnecessary | Lockfile consistency and full tests/build after uninstall | approved change |
| Runtime floor | Backend Node engine 24.14.0 | Preserve Node 24.14.0 | No target-framework need to raise it | Raise runtime; unnecessary | Baseline passes on current configured environment; minimum-version validation remains required | preserved |
| Public scripts | Existing root/backend start, dev, build, and test scripts | Preserve names and behavior; production start serves React build | Avoid disrupting developer/CI consumers | Rename or replace commands; unnecessary | To be rerun after cutover | preserved |
| Backend/API security | Session cookies, CSRF, Passport, verified-user and ownership checks, transactional bookings | Preserve; add JSON endpoints only for missing React interactions | React needs API access without weakening existing protections | Client-side-only auth/authorization; rejected | Existing security tests pass at baseline; new API regression tests required | preserved |

## Final migration evidence

- **Cutover:** Express serves React's built shell for browser routes; `/api/v1` remains mounted and unknown API paths do not fall through to the SPA. React Router retains client-side redirects for prior `/listings` URLs.
- **Removed:** all 16 templates listed above; the three EJS-only CSS/JS assets; `backend/controllers/home.js`; `backend/routes/user.js`; and backend dependencies `ejs`, `ejs-mate`, `method-override`, and `connect-flash`.
- **Preserved:** Express business logic, Passport and Mongo-backed sessions, OTP, CSRF/CORS, listing CRUD and uploads, review authorization, booking transactions, availability indexes, and host/guest authorization.
- **Validation:** backend 67/67; frontend 10/10 across 6 files; Vite production build successful. Express `/health` and the Vite shell both returned 200 under root `npm run dev`. The seed database returned 26 listings; the homepage rendered 24 cards and all 24 displayed images loaded. Goa search returned 3 results. Save/unsave persisted in the browser, detail navigation worked, and unauthenticated reserve returned 401, displayed the sign-in prompt, disabled Reserve, and retained selected dates in the return URL. Desktop and mobile widths had no horizontal overflow.
- **Limitations:** authenticated end-to-end browser submission of signup/OTP/login and account mutations was not run against the configured database. Backend integration tests exercise auth/OTP, listing/review mutations, booking authorization, and concurrency using isolated test data and mocked email/upload transports. The `typescript_validate_runtime` MCP tool remains unavailable, so no standalone persisted result exists. Dependency installation was not re-run: npm's uninstall command is blocked by the pre-existing `multer-storage-cloudinary@4` peer requirement for Cloudinary 1.x versus the project's Cloudinary 2.x; the manifest/lockfile roots now match and EJS package entries are absent.
