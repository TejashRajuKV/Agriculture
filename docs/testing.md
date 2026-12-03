# Testing

```bash
cd backend
npm test
```

This uses Node's built-in test runner. Database suites call the Express app over HTTP on a random port and seed a separate `agriloop_test` database. Set `TEST_MONGODB_URI` if MongoDB uses another port. The connection suite starts Express without MongoDB to check readiness, CSV fallback and upload routing.

Run the frontend checks from `frontend` with the API and web server running. The browser suite uses the seeded farmer account.

```bash
npm test
npx playwright install chromium --only-shell
npm run test:e2e
```

Set `TEST_WEB_URL` to exercise a preview server on a different port.

The expansion browser suite expects the sample harvest, buyer request, FPO lot and residue pickups from `npm run seed:expansion` in `backend`. The backend expansion suite creates these fixtures in `agriloop_test`.

| File | Covers |
|---|---|
| auth.test.js | login per role, same 401 for a wrong password or unknown email, validation, no self-registration as staff, forged or tampered tokens |
| procurement.test.js | queue state from the database, token and booking-number formats, double booking, concurrent bookings never overbook and tokens stay unique, invalid dates and quantities, queue position and wait, manager step order, ₹ amount (472 × 24 = 11,328), payment once only, wallet credit, cross-role and cross-centre authorisation |
| marketplace.test.js | listing validation and ownership, inventory decrease, simultaneous orders never oversell, sold out, minimum order, order status machine, pay on delivery, cancel restocks, private residue bids, accept locks the lot, money and carbon points |
| waste-profile.test.js | household waste flow (roles, validation, one plant wins, only the claimer confirms, points), waste never appears in the marketplace, profile editing (role and email stay fixed), public stats, residue sales in the earnings chart |
| notifications.test.js | stored booking and queue notifications, read and read-all, no access to others' notifications, mock SMS adapter |

Tests book tomorrow's slots, so they pass at any time of day. The older scripts in `tests/*.js` are manual checks from earlier versions; run them with `npm run test:legacy`.

## Phase 2 suites
- `prices-payments.test.js`: centre prices and moisture limits, manager-only edits, farmer payment list, delay reasons.
- `pools.test.js`: village straw pools (progress, join/leave, validation, private bids, locking, pro-rata payout, cancel).
- `mandi.test.js`: live mandi prices with `fetch` mocked (no key, normalisation, caching, upstream failure). The real data.gov.in API has not been called from this project.
- `otp-assisted.test.js`: phone-code login (single use, rate limit, lockout, no enumeration) and booking on a farmer's behalf.
- `phase4.test.js`: FPO workspace and membership, glut alerts, machine rental (including two simultaneous accepts), scheme catalogue and reminder delivery.
- `logistics.test.js`: route planner properties (precedence, capacity, determinism, never worse than one-by-one, refusals), vehicle rules, trip creation and claiming, running a trip with payment, cancel, tracking.
- `intelligence.test.js`: Node prediction matches the Python trainer's saved fixtures, honest accuracy fields, 7-day forecast shape, real intake replacing simulated days, refusal on thin history, price guidance.
- `admin.test.js`: every admin endpoint closed to others, overview and attention data, centre health, suspend/restore (token stops working), self-protection, staff creation and centre assignment, audit log.
- `auth.test.js` also covers login throttling (8 wrong passwords per email and address, then a wait) and the security headers.
- `ledger.test.js`: farm notebook totals, automatic AgriLoop income, ownership, validation, closing and deleting.
- `wanted.test.js`: buyer requests, offers with price and stock rules, accepting into a real order, partial fills, failed orders rolling back, privacy and notifications.
- `today.test.js`: the Today list for farmers (payments, slots, reminders, orders, buyer requests, machines), role limits, ordering.
- `weather.test.js`: rain forecast lookup (cache, failure, switched off) and the rain warning on the Today list, with the forecast service mocked. Tests never call the real service.
- `waste-profile.test.js` also covers the public listing page: no personal details leak, only active produce is shown.
- `reviews.test.js`: who can review, validation, once per order, seller averages on listings and the public page, privacy of review text, seller notification.
- `reviews.test.js` also covers admin hiding and restoring reviews, with the audit log.
- `fpo-lots.test.js`: collective lots, listing, buyers paying, settling per kilogram with a fee, no double payment, a member seeing only their own line, and the payout appearing in the farm notebook.
- `receipts.test.js`: moisture and photo at the counter, the limit kept for the day, owner-only receipts, the public link (no personal details, no guessing, live payment status) and switching it off.
- `pin.test.js`: setting a PIN (password required, weak PINs refused), phone and PIN login, identical failures, the five-try lock, changing and removing, shared numbers and suspension.
