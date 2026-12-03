# AgriLoop repair plan

- [x] Baseline: identify the existing entry points, reproduce the frontend failure, and confirm the API can reach MongoDB.
- [x] Setup and connections: a clean install and a production build succeeded. The proxy served live API and upload responses and returned JSON when the API was down.
- [x] Regression tests: 115 backend and 3 frontend unit tests passed.
- [x] Browser integration: 6 Chromium tests passed on both Vite development and production preview, covering desktop, mobile, shared links and outage recovery.
- [x] Handoff: verified the app at `http://localhost:3000` and the API at `http://localhost:5001/api/health`. See [testing.md](testing.md) for the commands.

The running demo uses an isolated, seeded MongoDB instance on port 27018 because the Windows MongoDB service stopped after the C: drive ran out of space. Start the API with `MONGODB_URI=mongodb://127.0.0.1:27018/agriloop` to reuse the running demo database. For tests, set `TEST_MONGODB_URI=mongodb://127.0.0.1:27018/agriloop_test`.
