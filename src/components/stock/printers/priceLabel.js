// ─── PRICE LABEL (name + price, no barcode) ──────────────────────────────────
// Free-text labels for the Price Labels card. The stock label renderers all need
// a barcode, so this sits beside them and only CALLS the existing connect /
// status / USB transfer code. The Phomemo M110 frame below mirrors phomemo.js
// (which does not export it): keep the two in step.

import { connectPhomemo } from "./phomemo";
import { connectXprinter, LABEL_GEOMETRY } from "./xprinter";
import { sendBulk } from "./usbDiscovery";
import { setPrinterStatus } from "./printerStatus";

export const MAX_PRICE_LABELS = 200;

/** 1299 → "R 1,299"; 89.5 → "R 89.50"; anything that is not a price → "". */
export function formatPrice(value) {
  const s = String(value ?? "").trim().replace(/^R\s*/i, "").replace(/\s/g, "");
  // "1,299" is thousands; "89,50" is a South African decimal comma.
  const plain = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(plain)) return "";
  const n = Math.round(Number(plain) * 100) / 100;
  const dp = Number.isInteger(n) ? 0 : 2;
  return `R ${n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
}

export function wrapText(text, fits) {
  const lines = []; let cur = "";
  for (let word of String(text).trim().split(/\s+/)) {
    const trial = cur ? `${cur} ${word}` : word;
    if (fits(trial)) { cur = trial; continue; }
    if (cur) lines.push(cur);
    while (!fits(word) && word.length > 1) {
      let n = word.length - 1;
      while (n > 1 && !fits(word.slice(0, n))) n--;
      lines.push(word.slice(0, n));
      word = word.slice(n);
    }
    cur = word;
  }
  if (cur) lines.push(cur);
  return lines;
}

// ── Raster (Phomemo, and ESC/POS USB printers) ───────────────────────────────
export function renderPriceBitmap({ name, price }, { widthDots, heightDots, contentWidthDots }) {
  const canvas = document.createElement("canvas");
  canvas.width = widthDots;
  canvas.height = heightDots;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, widthDots, heightDots);
  ctx.fillStyle = "#000";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const maxW = contentWidthDots - 24;
  const font = (px) => { ctx.font = `bold ${px}px sans-serif`; };
  const fits = (t) => ctx.measureText(t).width <= maxW;

  let pricePx = 72;
  for (font(pricePx); pricePx > 20 && !fits(price); font(--pricePx));
  // Largest name font whose full wrap fits the room left above the price.
  const room = heightDots - pricePx - 36;
  let px = 40, lines;
  for (;;) {
    font(px);
    lines = wrapText(name, fits);
    if (lines.length * (px + 4) <= room || px <= 14) break;
    px--;
  }
  lines = lines.slice(0, Math.max(1, Math.floor(room / (px + 4))));

  let y = Math.max(8, Math.floor((heightDots - lines.length * (px + 4) - 12 - pricePx) / 2));
  for (const line of lines) { ctx.fillText(line, widthDots / 2, y); y += px + 4; }
  font(pricePx);
  ctx.fillText(price, widthDots / 2, y + 12);

  const { data } = ctx.getImageData(0, 0, widthDots, heightDots);
  const bytesPerRow = Math.ceil(widthDots / 8);
  const mono = new Uint8Array(bytesPerRow * heightDots);
  for (let row = 0; row < heightDots; row++) {
    for (let x = 0; x < widthDots; x++) {
      const i = (row * widthDots + x) * 4;
      if (data[i + 3] > 128 && (data[i] + data[i + 1] + data[i + 2]) / 3 < 128) {
        mono[row * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }
  return { bytesPerRow, height: heightDots, mono };
}

const raster = ({ bytesPerRow, height, mono }, head, tail) => {
  const start = [...head, 0x1d, 0x76, 0x30, 0x00, bytesPerRow & 0xff, bytesPerRow >> 8, height & 0xff, height >> 8];
  const out = new Uint8Array(start.length + mono.length + tail.length);
  out.set(start); out.set(mono, start.length); out.set(tail, start.length + mono.length);
  return out;
};

// ── Phomemo M110 ─────────────────────────────────────────────────────────────
// Same geometry and frame as phomemo.js: 384-dot head, 30mm content, 240 lines;
// speed 5, darkness 15, gapped media; 1F F0 05 00 = print + feed to the gap.
const PHOMEMO = { widthDots: 384, heightDots: 240, contentWidthDots: 240 };
export const phomemoFrame = (bitmap) => raster(
  bitmap,
  [0x1b, 0x4e, 0x0d, 0x05, 0x1b, 0x4e, 0x04, 0x0f, 0x1f, 0x11, 0x0a],
  [0x1f, 0xf0, 0x05, 0x00],
);

async function writeBle(characteristic, bytes) {
  const acked = !!characteristic.properties?.write;
  for (let i = 0; i < bytes.length; i += 180) {
    const chunk = bytes.slice(i, i + 180);
    if (acked) await characteristic.writeValue(chunk);
    else {
      await characteristic.writeValueWithoutResponse(chunk);
      await new Promise((r) => setTimeout(r, 20));
    }
  }
}

// ── USB label printer ────────────────────────────────────────────────────────
const { widthMm, heightMm, gapMm, dotsPerMm, marginDots } = LABEL_GEOMETRY;
const W = widthMm * dotsPerMm;
const H = heightMm * dotsPerMm;
// TSPL built-in fonts: [id, scale, char width, char height], largest first.
const NAME_FONTS = [["4", 1, 24, 32], ["3", 1, 16, 24], ["2", 1, 12, 20], ["1", 1, 8, 12]];
const PRICE_FONTS = [["4", 2, 48, 64], ["3", 2, 32, 48], ["4", 1, 24, 32], ["3", 1, 16, 24], ["1", 1, 8, 12]];

export function tsplPriceLabel({ name, price }, copies) {
  const maxW = W - 2 * marginDots;
  const clean = String(name).replace(/["\\\r\n]/g, " ");
  const [pf, ps, pw, ph] = PRICE_FONTS.find((f) => price.length * f[2] <= maxW) || PRICE_FONTS.at(-1);
  const room = H - ph - 44;
  let font, lines;
  for (font of NAME_FONTS) {
    lines = wrapText(clean, (t) => t.length * font[2] <= maxW);
    if (lines.length * (font[3] + 4) <= room) break;
  }
  const [nf, , nw, nh] = font;
  lines = lines.slice(0, Math.max(1, Math.floor(room / (nh + 4))));
  const at = (w) => Math.max(marginDots, Math.round((W - w) / 2));
  let y = Math.max(8, Math.floor((H - lines.length * (nh + 4) - 16 - ph) / 2));
  const text = lines.map((l) => {
    const cmd = `TEXT ${at(l.length * nw)},${y},"${nf}",0,1,1,"${l}"`;
    y += nh + 4;
    return cmd;
  });
  return [
    `SIZE ${widthMm} mm,${heightMm} mm`, `GAP ${gapMm} mm,0 mm`, "DIRECTION 1", "CLS",
    ...text,
    `TEXT ${at(price.length * pw)},${y + 16},"${pf}",0,${ps},${ps},"${price}"`,
    `PRINT 1,${copies}`, "",
  ].join("\r\n");
}

function usbBytes(label, copies, language) {
  if (language !== "escpos") return new TextEncoder().encode(tsplPriceLabel(label, copies));
  const one = raster(renderPriceBitmap(label, { widthDots: W, heightDots: H, contentWidthDots: W }), [0x1b, 0x40], [0x1d, 0x0c]);
  const out = new Uint8Array(one.length * copies);
  for (let i = 0; i < copies; i++) out.set(one, i * one.length);
  return out;
}

// ── System print (no USB device could be claimed) ────────────────────────────
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// jobs: [{ name, price, copies }] — one page per label, in list order.
export function priceLabelHtml(jobs) {
  const pages = jobs.map(({ name, price, copies }) => {
    const nameMm = name.length <= 18 ? 4.6 : name.length <= 36 ? 3.6 : 2.8;
    return `<section class="label"><div class="name" style="font-size:${nameMm}mm">${esc(name)}</div><div class="price">${esc(price)}</div></section>`.repeat(copies);
  }).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Price labels</title><style>
@page { size: ${widthMm}mm ${heightMm}mm; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; color: #000; }
.label { width: ${widthMm}mm; height: ${heightMm - 0.2}mm; box-sizing: border-box; padding: 1.5mm 2mm; overflow: hidden;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2mm;
  font-family: Arial, Helvetica, sans-serif; text-align: center; font-weight: 800; }
.label + .label { page-break-before: always; break-before: page; }
.name { line-height: 1.12; max-width: 100%; overflow: hidden; word-break: break-word;
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; }
.price { font-size: 8mm; line-height: 1; white-space: nowrap; }
</style></head><body>${pages}</body></html>`;
}

async function printOs(jobs, total) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  await new Promise((resolve, reject) => {
    frame.onload = resolve;
    frame.onerror = () => reject(new Error("label page failed to load"));
    frame.srcdoc = priceLabelHtml(jobs);
    document.body.appendChild(frame);
  });
  frame.contentWindow.focus();
  frame.contentWindow.print();
  setTimeout(() => frame.remove(), 60000);
  return { ok: true, printed: total, routeLabel: "system print (check the labels came out)" };
}

/** A list line → a print job, or null when it cannot be printed as typed. */
export function toJob(line) {
  const name = String(line?.name || "").trim();
  const price = formatPrice(line?.price);
  const copies = Number(line?.count);
  if (!name || !price || !Number.isInteger(copies) || copies < 1 || copies > MAX_PRICE_LABELS) return null;
  return { name, price, copies };
}

/**
 * Print every line, each its own quantity, in one run over one connection.
 * Call straight from the tap: the connect is the first await, so the
 * Bluetooth / USB picker keeps its user gesture. Never throws.
 */
export async function printPriceLabels({ lines, transport }) {
  const jobs = (lines || []).map(toJob);
  if (!jobs.length || jobs.includes(null)) {
    return { ok: false, error: `Each ticked line needs a name, a price and a quantity of 1 to ${MAX_PRICE_LABELS}.` };
  }
  const total = jobs.reduce((n, j) => n + j.copies, 0);
  let printed = 0;
  try {
    if (transport === "phomemo") {
      const conn = await connectPhomemo();
      for (const job of jobs) {
        const frame = phomemoFrame(renderPriceBitmap(job, PHOMEMO));
        for (let i = 0; i < job.copies; i++, printed++) await writeBle(conn.characteristic, frame);
      }
      return { ok: true, printed, routeLabel: "Phomemo" };
    }
    const usb = await connectXprinter();
    if (usb.route === "usb") {
      let sent = 0;
      try {
        for (const job of jobs) {
          sent += await sendBulk(usb.device, usb.endpointNumber, usbBytes(job, job.copies, usb.language));
          printed += job.copies;
        }
        setPrinterStatus({ printed: "usb" });
        return { ok: true, printed, routeLabel: `USB → ${usb.name}` };
      } catch (err) {
        // Fall back to system print only if not one byte reached the printer,
        // or the labels that did come out would print twice.
        if (sent + (err?.sentBytes || 0) > 0) return { ok: false, error: `${err.message || err} — stopped part-way; check what printed before retrying.` };
      }
    }
    return await printOs(jobs, total);
  } catch (err) {
    const after = printed ? ` (${printed} of ${total} printed)` : "";
    return { ok: false, error: `${err?.message || err}${after}` };
  }
}
