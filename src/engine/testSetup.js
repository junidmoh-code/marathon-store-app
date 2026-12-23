// Runs before every test file (vite.config.js, test.setupFiles). Around 100 tests
// read App.jsx as text to pin its rules. Pieces of it now live in src/engine/, so
// a read of src/App.jsx is answered with the whole text, every piece in its place.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { appSource } from "./appSource.js";
const real = fs.readFileSync;
if (!real.wholeApp) {
  let whole = null;
  fs.readFileSync = function readFileSync(file, opt) {
    if (/[\\/]src[\\/]App\.jsx$/.test(String(file?.pathname || file)) && opt) return (whole ||= appSource());
    return real.apply(this, arguments);
  };
  fs.readFileSync.wholeApp = true;
  syncBuiltinESMExports();
}
