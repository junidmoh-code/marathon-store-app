// The product edit page (AdminProductDetail in App.jsx) must read the product
// LIVE and save every field through saveProductPatch — the two halves of the
// 26 Sep 2026 "nothing saves" report. Read as text: App.jsx pulls Firebase in
// at import time.
import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const app = appSource();
const start = app.indexOf("function AdminProductDetail(");
const end = app.indexOf("\nfunction ", start + 10);
const body = app.slice(start, end);

describe("the product edit page", () => {
  it("draws the product the server holds", () => {
    expect(body).toMatch(/function AdminProductDetail\(\{ product: listProduct,/);
    expect(body).toMatch(/const product = useLiveProduct\(listProduct\);/);
  });
  it("saves type, sizes, hubs and shoebox through the one save path", () => {
    for (const re of [/changeProductType\(\{\s*id: product\.id, productType: nextType, deviceId: getDeviceId\(\), call: setProductTypeCall,/, /save\(\{ sizes: next \}/, /save\(\{ hubs: next \}/,
      /save\(\{ hasShoeBoxOption: next \}/]) expect(body).toMatch(re);
  });
  it("renames only through ProductNameEditor → setProductName (Edit → Save), never on blur", () => {
    expect(body).toMatch(/<ProductNameEditor key=\{product\.id\} product=\{product\} allProducts=\{allProducts\} call=\{setProductNameCall\}/);
    expect(app).toMatch(/const setProductNameCall = httpsCallable\(functions, "setProductName"\);/);
    expect(body).not.toMatch(/save\(\{ name:/);
    expect(body).not.toMatch(/onBlur=\{saveName\}/);
  });
  it("has no write on /products/{id} left that could fail silently", () => {
    // The photo goes through THE one write (setPrimaryPhoto, 25 Oct 2026):
    // history, archive-before-overwrite, thumbnail first, and a failure SHOWN.
    const direct = body.match(/update\(ref\(database, `products\/\$\{product\.id\}`\)[^;]*;/g) || [];
    expect(direct).toHaveLength(0);
    expect(body).toMatch(/setPrimaryPhotoInApp\(product\.id, \{\s*product, overwrites: productPhotoObjectPath\(product\.id\), source: "edit",/);
    expect(body).toMatch(/if \(!res\.ok\) throw new Error\(res\.message\);/);
    expect(body).not.toMatch(/updateProductSizes\(|updateProductHubs\(|console\.warn\("update hasShoeBoxOption/);
  });
  it("never writes productType itself — the Type goes through setProductType", () => {
    expect(body).not.toMatch(/const patch = \{ productType/);
    expect(body).not.toMatch(/save\(\{[^}]*productType/);
    expect(app).toMatch(/const setProductTypeCall = httpsCallable\(functions, "setProductType"\);/);
  });
  it("shows a failed save", () => {
    expect(body).toMatch(/\{saveError && \(/);
    expect(body).toMatch(/role="alert" data-product-save-error=""/);
  });
});
