// ─── DISPLAY CHECKS — AVAILABILITY TAB ───────────────────────────────────────
// "Is it in stock, and where?" — three ways in, one result. Type a name, key a
// barcode, or scan with the camera / a handheld gun; get a live size table for
// the store in view, with an "Other stores" expander.
//
// COST MODEL (per §5/§6 of the design): name + barcode search run ENTIRELY
// client-side against the products list the app already holds in memory — zero
// added reads. Live quantities are the only reads: ONE get() on
// /stock/{store}/{productId} per lookup (and one more per store when "Other
// stores" is expanded). No listeners, no writes — Availability is pure read.
//
// Store keys are the long shop ids (marathon-pe | trophy | marathon-pine); size
// keys in the stock tree are encoded (decodeSizeKey) so "5.5" → "5_5", "_" =
// one-size.

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { ref, get } from "firebase/database";
import { Html5Qrcode, Html5QrcodeSupportedFormats } from "html5-qrcode";
import { database } from "../../firebase";
import { decodeSizeKey } from "../../utils/sizeKey";
import { shopIdsOf, SHOP_LABELS } from "../../utils/stores";
import { sectionOf } from "../../utils/networkRegistry";
import { currentNetwork } from "../../utils/networkStore";
import { installBarcodeListener, subscribeBarcode } from "../../components/stock/barcodeListener";
import { FONT, MONO, BLUE, BLUE_SOFT, INK, GLASS_BG, GLASS_BORDER, PANEL, META } from "./tokens";
import { dcSession } from "./session";
import { PrimaryPhoto } from "../../components/shared/PrimaryPhoto.jsx";
/*@engine*/
import {
  ScanCamera, useSizeTableEngine, useResultCardEngine, useAvailabilityEngine,
} from "./AvailabilityView.engine.jsx";
/*@engine end*/

const ZERO_RED = "rgba(255,120,120,.85)";
/*@lifted core1: CLOTHING_ORDER, sizeRank, sortSizes, isClothing, nameTokens and 2 more (AvailabilityView.engine.jsx)*/

// ── Live size table for one store ─────────────────────────────────────────────
function SizeTable({ product, sizes }) {/*@lifted useSizeTableEngine (AvailabilityView.engine.jsx)*/
  const {
    keys,
  } = useSizeTableEngine({ product, sizes });/*@back*/

  if (sizes === "loading") return <div style={{ ...META, color: "rgba(233,238,255,.4)", padding: "10px 0" }}>READING STOCK…</div>;
  // A failed read must NOT masquerade as all-zeros — say so plainly (Kimi P1).
  if (sizes === "error") return <div style={{ ...META, color: ZERO_RED, padding: "10px 0" }}>COULDN'T READ STOCK — TRY AGAIN</div>;
  if (!keys.length) return <div style={{ ...META, color: "rgba(233,238,255,.4)", padding: "10px 0" }}>NO SIZES ON RECORD</div>;

  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      {keys.map((sz) => {
        const qty = typeof sizes?.[sz] === "number" ? sizes[sz] : 0;
        const zero = qty <= 0;
        return (
          <div key={sz} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "9px 2px", borderBottom: "1px solid rgba(255,255,255,.05)" }}>
            <span style={{ fontFamily: MONO, fontSize: 14, fontWeight: 600, color: zero ? ZERO_RED : INK, letterSpacing: ".04em" }}>{sz === "_" ? "ONE SIZE" : sz}</span>
            <span style={{ fontFamily: MONO, fontSize: 15, fontWeight: 700, color: zero ? ZERO_RED : INK, fontVariantNumeric: "tabular-nums" }}>{qty}</span>
          </div>
        );
      })}
    </div>
  );
}

// ── Result card ───────────────────────────────────────────────────────────────
function ResultCard({ product, storeId, big }) {/*@lifted useResultCardEngine (AvailabilityView.engine.jsx)*/
  const {
    sizes, others, otherStoreIds, loadOthers, img,
  } = useResultCardEngine({ product, storeId, big });/*@back*/
  return (
    <div style={{ ...PANEL, padding: big ? 22 : 16, display: "flex", flexDirection: big ? "row" : "column", gap: big ? 22 : 14 }}>
      <div style={{ width: big ? 300 : "100%", flexShrink: 0 }}>
        <div style={{ width: "100%", aspectRatio: "1 / 1", borderRadius: 14, overflow: "hidden", background: "rgba(255,255,255,.04)", border: GLASS_BORDER, display: "flex", alignItems: "center", justifyContent: "center" }}>
          {img
            ? <img src={img} alt={product.name} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
            : <span style={{ ...META, color: "rgba(233,238,255,.3)" }}>NO IMAGE</span>}
        </div>
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: big ? 20 : 17, fontWeight: 750, color: INK, letterSpacing: "-0.01em", lineHeight: 1.25 }}>{product.name}</div>
        <div style={{ ...META, color: BLUE_SOFT, marginTop: 6, marginBottom: 8 }}>{SHOP_LABELS[storeId]?.toUpperCase() || "—"} · FLOOR</div>
        <SizeTable product={product} sizes={sizes} />

        {others === null ? (
          <button onClick={loadOthers} style={{ ...META, marginTop: 14, cursor: "pointer", background: GLASS_BG, border: GLASS_BORDER, borderRadius: 10, padding: "8px 12px", color: "rgba(233,238,255,.7)", letterSpacing: ".08em" }}>▸ OTHER STORES</button>
        ) : others === "loading" ? (
          <div style={{ ...META, marginTop: 14, color: "rgba(233,238,255,.4)" }}>READING OTHER STORES…</div>
        ) : (
          <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 12 }}>
            {otherStoreIds.map((s) => (
              <div key={s}>
                <div style={{ ...META, color: "rgba(233,238,255,.55)", marginBottom: 4 }}>{SHOP_LABELS[s]?.toUpperCase() || s}</div>
                <SizeTable product={product} sizes={others[s]} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Segmented control ─────────────────────────────────────────────────────────
export default function AvailabilityView({ store, products, wide, active }) {/*@lifted useAvailabilityEngine (AvailabilityView.engine.jsx)*/
  const {
    scanning, setScanning, notFound, selected, onScanDetected, inputPanel,
  } = useAvailabilityEngine({ store, products, wide, active });/*@back*/

  const resultPanel = notFound ? (
    <div style={{ ...PANEL, padding: "40px 24px", textAlign: "center" }}>
      <div style={{ ...META, color: ZERO_RED }}>NO MATCH</div>
      <div style={{ fontFamily: FONT, fontSize: 15, color: INK, marginTop: 10 }}>Nothing matched <b>{notFound}</b>.</div>
      <div style={{ fontFamily: FONT, fontSize: 13, color: "rgba(233,238,255,.5)", marginTop: 6 }}>Check the code, or type the product name instead.</div>
    </div>
  ) : selected ? (
    <ResultCard product={selected} storeId={store} big={wide} />
  ) : (
    <div style={{ ...PANEL, padding: "48px 24px", textAlign: "center", color: "rgba(233,238,255,.4)" }}>
      <div style={{ ...META, color: BLUE_SOFT }}>READY</div>
      <div style={{ fontFamily: FONT, fontSize: 14.5, color: INK, marginTop: 10 }}>Search, key a barcode, or scan to see live stock.</div>
    </div>
  );

  return (
    <>
      {scanning && <ScanCamera onDetected={onScanDetected} onClose={() => setScanning(false)} />}
      {wide ? (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(300px, 380px) 1fr", gap: 22, alignItems: "start" }}>
          <div>{inputPanel}</div>
          <div>{resultPanel}</div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {inputPanel}
          {resultPanel}
        </div>
      )}
    </>
  );
}
