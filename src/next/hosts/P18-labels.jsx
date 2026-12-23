// ─── P18-labels: THE BARCODES ENGINE, ONLY WHILE BARCODES IS OPEN (S145-REDESIGN) ──
// Today's BarcodeCatalog reads all of /stock and the location list while it is open,
// and its print writes the code reservation and the printer diagnostics. Its engine
// (lifted word for word: components/stock/BarcodeCatalog.engine.jsx) runs here, with
// the props App.jsx gives it today, so it reads only while Barcodes is open in the
// tab in front. A chosen set of sizes, or a print on its way, keeps it alive while
// another tab is in front (as a half-done job), so the choice is not lost.
import { useEffect } from "react";
import { createHost } from "../engine";
import { useBarcodeCatalogEngine } from "../../components/stock/BarcodeCatalog.engine.jsx";
import { catalogArgs } from "../screens/P18-labels-act.jsx";

const catalog = createHost(({ app, onExit, onHeld }) => {
  const E = useBarcodeCatalogEngine(catalogArgs(app, onExit));
  const held = E.busy || E.selList.length > 0;
  useEffect(() => { onHeld(held); }, [held, onHeld]);
  return E;
});
export const BarcodesHost = catalog.Host, useBarcodes = catalog.use;
