# AgriLoop expansion

## Try the workflows

- Sign in as `ravi@agriloop.demo` and open **More → Harvest planner**. Pick the Mandya tomato plan, enter transport and fees, then prepare a booking, listing, or buyer offer.
- Sign in as `buyer.hotel@agriloop.demo` to copy a buyer request, repeat an order, or report a fulfilment issue. Administrators resolve issues from **Admin → Order issues**.
- Sign in as `fpo.mandya@agriloop.demo` to view supply and demand, share a published lot as a QR label, and open **Marketplace → Village pools** to schedule or reschedule collection. The assigned collector weighs the pickup and the coordinator confirms it. **More → Circularity** shows aggregate results with a CSV export.

The demo password is `AgriLoop@2026`. From `backend`, run `npm run seed:expansion` to add the scenarios to a previously seeded demo database. It adds sample records without resetting the database. Repeated runs preserve edits to those records.

## API changes

| Workflow | Endpoints and data |
|---|---|
| Harvest plans | `GET/POST /api/harvest`, `GET/PUT/DELETE /api/harvest/:id`, `POST /api/harvest/:id/compare`. Create requests carry a `creationKey`. Comparisons accept costs keyed by option ID. |
| Harvest actions | Existing produce listings and bookings accept optional `harvestPlanId` for the same owner and crop. Produce listing creation also accepts `creationKey`. |
| Buyer tools | `GET /api/wanted/:id`, `GET /api/orders/:id/reorder`, `POST /api/orders/:id/issue`. Admins list and resolve issues through `/api/admin/order-issues`. |
| FPO tools | `GET /api/fpo/supply-board`, `POST/DELETE /api/fpo/lots/:id/trace-link`, `GET /api/public/lots/:token`. |
| Pickup and reporting | `PUT /api/pools/:id/pickup`, `GET /api/pools/:id/pickup/weather`, `POST /api/pools/:id/pickup/weigh` and `/confirm`, `GET /api/pools/circularity?format=csv`. |

Currency values are in rupees and quantities in kilograms unless an existing listing or pool uses another unit. Historical market benchmarks carry their observation dates. Current FPO stock is assigned to the current week and unfilled requests to their delivery week. Reports count confirmed weights and recorded simulated payments. Legacy pools can still settle through their original workflow.

## Pilot measurements

- Harvest conversion is the share of plans with a linked listing or booking. Count one conversion per plan.
- Buyer request fill rate is fulfilled kilograms divided by requested kilograms for requests due during the pilot period.
- Pickup delay is the difference between the scheduled day and the weigh date, with unweighed overdue pickups counted separately. Confirmed residue kilograms use the coordinator-confirmed weights.

Use [the testing guide](testing.md) for the backend, frontend, and Chromium commands.
