# Perf harness (local only — never deployed, reads no live data)

Builds the real app (`src/main.jsx`, untouched) against a fake database and
drives it in headless Chrome: phone viewport, 4x CPU, Slow 4G's round trips and
bytes modelled in the fake.

    PERF_OUT=/tmp/perf npx vite build --config scripts/diag/perf/vite.config.mjs
    node scripts/diag/perf/run.mjs --dist /tmp/perf --seed seed.json --only sourceWalk,addProduct --out out.json

- `PERF_MIRROR=1` — the device has the offline mirror (the fleet's state).
- `PERF_SERVER_CREATE=1` — Add Product through the server-side save.
- `PERF_CONSOLE=1` — print the page's console and dialogs.

**The seed generator is not in the repo.** `--seed` is one JSON file holding the
whole synthetic database (3,000 products, 21,000 request rows, stock per
location, a row for every mirror leg, one user `harness`). A script that
writes it has to name the refill nodes, and the `junid-approved` guard
reserves every non-test file that names them for Junid's label — so it stays
out rather than around the guard. Any JSON of the app's shape works.

What it reports per step: time to first frame, time until the screen stops
changing, bytes by path, live listeners, and rows re-read from IndexedDB (the
one number that does not depend on the machine it runs on).
