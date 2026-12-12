# Migration plan: EJS to React

## Goal and boundaries

Make the existing React/Vite application the sole user-facing interface. Keep Express, MongoDB, Passport/session authentication, CSRF, business rules, uploads, and all current `/api/v1` endpoints. Do not remove any backend business behavior.

The source and target coexist in the same repository/package topology during implementation. No new runtime or test dependency is planned. The user explicitly authorized retiring EJS; no unrelated product features are in scope.

## Dependency-ordered work items

| ID | Work item | Source evidence | Target design | Depends on | Validation | Status |
|---|---|---|---|---|---|---|
| M0 | Inventory and source baseline | 16 EJS templates, render branches in 4 controllers plus app error handler; existing React routes and 13 JSON endpoints | Inventory at `inventory.md`; preserve exact baseline evidence | None | Before edits: backend 61/61, frontend 9/9, build success; runtime-validator tool unavailable | complete (manual baseline); persisted baseline blocked |
| M1 | Add missing backend API boundaries | `api.js` lacked auth, OTP, listing writes, and host-listing routes; controllers already contain core business logic and API response branches | Added JSON auth/signup/logout/OTP endpoints, listing CRUD, and owner-filtered host listings; reused existing middleware/controllers and retained all current endpoints | M0 | Backend 66/66, including mocked transport, API auth/OTP, listing authorization, reviews, booking verification, CSRF and existing concurrency | implemented; manual/API tests pass |
| M2 | Add React auth/session/profile flows | No login/signup/verification/profile pages | Added shared auth context, login, signup, OTP verification, profile overview, and safe return paths | M1 | Frontend 10/10; browser route rendering and login continuation test; complete browser OTP flow not run | implemented; persisted runtime validation pending |
| M3 | Add listing-management and review UI | React previously had browse/detail only | Added host listing list/create/edit/delete screens and verified-user review create/delete controls; reused upload/validation/ownership APIs | M1, M2 | API owner/author and multipart upload tests pass; production build passes. Browser listing mutation was not submitted against the configured database or Cloudinary account. | implemented; browser mutation remains unverified |
| M4 | Add guest and host dashboard UI | APIs already provided guest/host booking list/detail/actions | Added guest booking history/detail/cancel and host reservation list/detail/confirm/cancel screens with authentication prompts | M2 | API authorization/concurrency suite passes; browser direct route behavior and unauthenticated booking prompt, disabled Reserve action, and retained dates checked. Authenticated dashboard actions were not browser-submitted. | implemented; authenticated browser parity remains unverified |
| M5 | Route and development/production cutover | Express previously rendered EJS on legacy routes; Vite previously proxied auth pages/assets to Express | React owns all browser routes; production Express serves the built shell and only `/api/v1` owns JSON endpoints; preserve client redirects for old listing URLs | M2–M4 | Production direct-route shell test passes; Vite and Express both respond; root `npm run dev` now waits for Express health before starting Vite | complete; manual runtime validation |
| M6 | Remove EJS-only source and dependencies | 16 templates, 3 static assets, EJS/form-only deps and middleware | Remove templates/assets and EJS/form-only middleware/dependencies after verifying no render path remains | M5 | 16 templates and 3 assets deleted; EJS/form-only middleware dependencies absent; manifest/lock roots match; backend tests and production build pass | complete |
| M7 | Final parity verification/report | Existing behavior and security tests | Complete test suite, build, auth/OTP/listing/booking/host/review browser flows, responsive checks, no unexpected EJS response | M1–M6 | Backend 67/67; frontend 10/10 across 6 files; production build successful. Browser verified listing discovery, search/detail/save, images, desktop/mobile, and 401 booking prompt. Backend tests cover auth/OTP, CRUD, authorization, and concurrency with isolated data/mocked transports. Full authenticated browser submissions and the skill-owned persisted runtime-validation result remain unavailable. | partially complete; limitations recorded below |

## Security and preservation constraints

- Keep `passport-local-mongoose` hashing, session store/cookies, Passport serialization, CSRF on every unsafe request, and CORS behavior unchanged.
- JSON login/signup/OTP must use the existing session and OTP lifecycle; no client-supplied verification or user IDs.
- Listing mutation APIs must use `isLoggedIn`, `isVerified`, owner checks, Joi validation, Multer limits/filtering, Cloudinary helpers, and current cleanup semantics.
- Review mutations continue to use verified-session and review-author middleware.
- Guest/host booking APIs continue to use current ownership filters, transactional booking/cancellation utilities, snapshot DTOs, and unique reserved-night protection.
- Keep API route contracts additive. Do not remove any existing `/api/v1` endpoint.
- Preserve `backend/public` assets until searches and browser checks prove they have no React/API consumer.

## Contract changes

| Contract | Source value | Target value | Why required | Alternatives considered | Validation evidence | Approval status |
|---|---|---|---|---|---|---|
| User-facing renderer | EJS pages on legacy Express routes; React on 4 routes | React Router pages in Vite; production Express serves the React build for browser routes | Explicit one-frontend requirement | Keep EJS fallback; rejected as final state | Express production direct-route shell test passes; Vite root and health probes pass | approved change; manually validated |
| Legacy path behavior | EJS pages/forms on `/listings*`, `/login`, `/signup`, `/verify-email`, `/bookings*` | React pages and client redirects for prior listing URLs; `/api/v1` remains JSON | Preserve existing links and refresh behavior without EJS | Return 404 for old paths; rejected | Production direct-route test and Vite detail navigation pass | approved change; manually validated |
| `/api/v1` surface | 13 session/listing/review/booking routes | Preserve all 13 and add 9 routes for auth/OTP, listing CRUD, and host listings | React needs session-backed actions absent from current API | Remove endpoints that have old EJS forms; rejected | Backend 66/66 including JSON auth/OTP, listing/review/booking auth and concurrency | preserved + additive |
| Production dependencies | EJS and EJS/form-only middleware dependencies installed | Remove `ejs`, `ejs-mate`, `method-override`, and `connect-flash` from manifest and lockfile | Renderer retirement | Leave unused dependencies installed; rejected | Manifest/lock roots match, package entries absent, tests/build pass. npm uninstall could not resolve the pre-existing Cloudinary peer mismatch; fresh install not rerun. | approved change; manual lockfile update |
| Runtime floor | Node 24.14.0 | Node 24.14.0 | Migration does not require a runtime raise | Raise to latest; unnecessary | Baseline on current environment; exact floor validation pending | preserved |
| Stable scripts | `start`, `dev`, `build`, `test`, `test:frontend` | Same public commands; root `dev` starts backend then Vite after `/health` is ready | Preserve and provide one-command local startup | Separate terminals only; rejected by explicit request | Root `npm run dev` starts Express on 8080 then Vite on 5173 without startup proxy errors | preserved; root `dev` added |
| Coverage/test output | Node test runner and Vitest output | Preserve existing runners and command outputs; add API/UI assertions without changing runners | Backend behaviors remain authoritative while page assertions move to React | Replace test framework; unrelated | Backend 66/66, frontend 10/10, build successful | preserved |

## Current implementation checkpoint

- React now includes account/OTP/profile, review, host listing, guest booking, and host reservation pages; existing discovery/detail/save behavior remains.
- The API reuses Passport, OTP storage/mailer, CSRF, Joi, Multer/Cloudinary, verified-user middleware, ownership checks, booking transactions, and review-author checks. No existing API endpoint was removed.
- Manual browser checks against the configured MongoDB inventory showed 24 homepage cards, all 24 displayed images loaded, three Goa search results, detail navigation, save/unsave, and no horizontal overflow at desktop and mobile widths.
- Clicking Reserve while anonymous produced an expected API 401; React showed the sign-in prompt, disabled Reserve, and retained the property/dates in the sign-in return URL. The browser reported the expected 401 resource error only; no page errors or failed network requests were observed in the initial homepage pass.
- Root `npm run dev` starts the backend first, waits for `/health`, then starts Vite, avoiding the startup proxy errors observed before the readiness gate was added.
- Backend tests: 67/67 passed. Frontend tests: 10/10 across 6 files passed. Production build passed. Production Express SPA shell tests passed for root, client routes, and legacy listing routes.
- The staged index contains 54 pure file moves and no `node_modules` entries. No generated API-contract document was present under `.github/modernize/assessment/engines/facts/`.
- All 16 EJS templates, three EJS-only assets, EJS render routes/configuration, and four EJS/form-only dependencies have been removed. `/api/v1` endpoints and backend behavior remain.

## Cutover gate

The user explicitly authorized retiring EJS and said missing optional migration tooling must not automatically block the work, so the route cutover and EJS cleanup proceeded after repository tests and manual runtime checks passed. The `typescript_validate_runtime` MCP tool was not exposed in the available tool catalog; no standalone result was fabricated. Authenticated browser submission of signup/OTP/login and account CRUD/review/booking/host-dashboard actions remains unverified. Backend integration tests cover those APIs with isolated test data and mocked email/upload transports. Fresh dependency installation also remains unverified because npm's resolver reports the pre-existing `multer-storage-cloudinary@4` peer mismatch with Cloudinary 2.x.
