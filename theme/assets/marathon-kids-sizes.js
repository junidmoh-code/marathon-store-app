/* Kids' sneaker sizes: show EU and UK together on the storefront (Junid, 5 Dec 2026).
 * DISPLAY ONLY. This file never changes text, values, ids or anything a form or the cart reads:
 * it only sets a data-mc-uk / data-mc-eu attribute, and CSS (injected below) paints
 * "/ UK 11" after a size, or "24 / UK" before a UK-stored size, with ::after / ::before.
 * Variant ids, option values and textContent are untouched, so selection, cart and checkout
 * behave exactly as before. If nothing matches, nothing happens.
 * The chart is Junid's, identical to src/utils/kidsSizeChart.js in the store app. */
(function () {
  "use strict";
  var EU_TO_UK = { "24": "5", "25": "6", "26": "7", "27": "8", "28": "9", "29": "10", "30": "11", "31": "12", "32": "13", "33": "1", "34": "2", "35": "2.5" };
  var UK_TO_EU = {}; Object.keys(EU_TO_UK).forEach(function (eu) { UK_TO_EU[EU_TO_UK[eu]] = eu; });
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var KIDS_WORD = /\bkids?\b/i;

  function raw(el) { return (el.getAttribute("data-mc-raw") || el.getAttribute("value") || el.textContent || "").replace(/\s*—\s*sold out\s*$/i, "").replace(/Variant sold out or unavailable/i, "").trim(); }

  // One product's size group: every label is a chart EU size  => kids, EU-stored.
  // A product titled with "Kids" and no EU size, with some chart UK sizes => kids, UK-stored.
  function scaleFor(raws, title) {
    if (raws.length < 2) return null;                         // a lone size is not a size run (a toy filed under footwear)
    var euAll = raws.every(function (s) { return has(EU_TO_UK, s); });
    if (euAll) return "eu";
    var euAny = raws.some(function (s) { return has(EU_TO_UK, s); });
    if (euAny) return null;                                   // mixed with EU values: leave alone
    var ukHits = raws.filter(function (s) { return has(UK_TO_EU, s); }).length;
    if (ukHits && raws.some(function (s) { return /^(8|9|10|11|12|13)$/.test(s); }) && KIDS_WORD.test(title || "")) return "uk";
    return null;
  }

  function mark(el, scale) {
    var s = el.getAttribute("data-mc-raw") || raw(el);
    if (scale === "eu" && has(EU_TO_UK, s)) el.setAttribute("data-mc-uk", EU_TO_UK[s]);
    else if (scale === "uk" && has(UK_TO_EU, s)) el.setAttribute("data-mc-eu", UK_TO_EU[s]);
  }

  function titleNear(el) {
    var box = el.closest("article, li, [class*='card'], form, section, main") || document;
    var h = box.querySelector("h1, h2, h3, [class*='title']");
    return (h && h.textContent) || document.title || "";
  }

  function run() {
    // Collection / home cards and the quick-view panel.
    document.querySelectorAll(".mc-sizes").forEach(function (group) {
      var chips = Array.prototype.slice.call(group.querySelectorAll("[data-mc-size]"));
      var scale = scaleFor(chips.map(raw), titleNear(group));
      if (scale) chips.forEach(function (c) { mark(c, scale); });
    });
    // Product page picker (radio pills).
    document.querySelectorAll("variant-selects fieldset").forEach(function (fs) {
      var legend = fs.querySelector("legend");
      if (legend && !/size/i.test(legend.textContent)) return;
      var inputs = Array.prototype.slice.call(fs.querySelectorAll("input[type=radio]"));
      var scale = scaleFor(inputs.map(function (i) { return (i.getAttribute("value") || "").trim(); }), (document.querySelector("h1") || {}).textContent || document.title);
      if (!scale) return;
      inputs.forEach(function (i) {
        var lab = i.id ? fs.querySelector('label[for="' + i.id.replace(/"/g, "") + '"]') : null;
        if (lab) { lab.setAttribute("data-mc-raw", (i.getAttribute("value") || "").trim()); mark(lab, scale); }
      });
    });
  }

  var css = document.createElement("style");
  css.textContent =
    '[data-mc-uk]::after{content:" / UK " attr(data-mc-uk);white-space:nowrap}' +
    '[data-mc-eu]::before{content:attr(data-mc-eu) " / UK ";white-space:nowrap}';
  (document.head || document.documentElement).appendChild(css);

  var queued = false;
  function later() { if (queued) return; queued = true; (window.requestAnimationFrame || setTimeout)(function () { queued = false; try { run(); } catch (e) {} }); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", later); else later();
  try { new MutationObserver(later).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
})();
