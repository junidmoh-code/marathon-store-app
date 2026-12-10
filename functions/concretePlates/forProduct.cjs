// ── A CONCRETE PHOTO FOR THE SHOPIFY PUBLISHER'S AI STUDIO (Junid, 30 Nov 2026) ──
// generateProductPhotos with style "concrete": the same Concrete engine the New Arrivals and Black Friday cards use
// (newArrivals/studio/concrete.mjs) — one Gemini call that steams the garment (or cleans the bag / accessory) onto
// white, then code hangs it on (or stands it on) the APPROVED Concrete plate. Files go to products/{pid}/concrete/. → { url, usd, res }; a failure after the image was
// made carries err.costUSD (it was paid for).
async function concreteForProduct({ db, bucket, apiKey, pid, product, sourceUrl = null, now = Date.now }) {
  const e = require("../newArrivals/studio.js").engine;
  const { gemini, record } = await e.mods();
  const c = await import("../newArrivals/studio/concrete.mjs");
  // A named photo (the publishing strip's slot) is the photo to work from; otherwise the product's original.
  const prod = sourceUrl ? { ...product, photoUrl: sourceUrl, photoUrlOriginal: null, photoSourceUrl: null } : product;
  const costOf = async (usage, model) => {
    const fx = await e.usdZarToday(db, now()).catch(() => ({ rate: e.prices.usdToZar, fallback: true }));
    return record.generationCost({ model, usage, prices: e.prices, fx, imageSize: e.generation.imageSize }).usd;
  };
  // The bottom-blur gate (11 Dec 2026): this path calls the Concrete engine directly, so the photo is looked at here.
  const stored = new Map();
  const upload = async (path, buf, mime) => { const r = await e.uploadImmutable(bucket, String(path).replace("/new_arrivals/", "/concrete/"), buf, mime); if (r?.url) stored.set(r.url, buf); return r; };
  try {
    let res = await c.concreteGenerate({
      item: { pid, categoryKey: prod.categoryKey || null, name: prod.name || null }, product: prod, genId: `c${now()}`,
      deps: {
        fetchBytes: e.fetchBytes, cutout: e.cutout,
        image: e.atModelCall(db, (m, parts, cfg, o) => gemini.streamImage(m, parts, cfg, { ...o, apiKey })),
        upload,
        now, generation: e.generation, loadConcretePlate: (which) => e.loadConcretePlate(db, bucket, which),
      },
    });
    const gate = await import("../lib/bottom-blur.mjs");
    const buf = stored.get(res.generated.url);
    if (buf) res = { ...res, ...gate.blurFields(await gate.safeBottomBlur(buf), res.note) };
    return { url: res.generated.url, usd: await costOf(res.usage, res.model), res };
  } catch (err) {
    // Paid: the image was made (the cut-out or the plate step failed), or the model handed back the staff photo.
    if (err && (err.paid || err.echo)) err.costUSD = await costOf(err.usage, e.generation.imageModel).catch(() => 0);
    throw err;
  }
}
module.exports = { concreteForProduct };
