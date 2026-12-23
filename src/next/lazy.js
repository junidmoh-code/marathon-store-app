// A screen that is fetched the first time it is opened. load: () => import(file); name: what that file exports.
import { lazy } from "react";
export const screen = (load, name) => lazy(() => load().then((m) => ({ default: m[name] })));
