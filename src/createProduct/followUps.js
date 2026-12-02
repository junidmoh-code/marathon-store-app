// ─── AFTER THE PRODUCT EXISTS — what the phone still owes it ─────────────────
//
// The createProduct function makes the product usable at once, without its
// photo. These are the things the old save did on the phone's own connection
// before it let go of the form; they now run behind it, each one remembered
// when it lands (`draft.follow`) so a retry never repeats a finished step:
//
//   photo    upload the (already compressed) photo, its offline thumbnail,
//            the source shot, the full-resolution master and the label photo;
//            then put the photo ON the product — only if it still has none
//            (someone may have added one from the edit page meanwhile);
//   sibling  the colourway answer, when the style code is another product's;
//   label    the label's other printed codes.
//
// A step that fails throws: the outbox retries the follow-ups with a growing
// wait. Steps the old save treated as best-effort (thumbnail, master, label
// photo, colours) stay best-effort here and never hold the photo back.
//
// Everything that touches Firebase is in `deps` (followUpsBrowser.js), so the
// order and the "only if it has none" rule are tested as written.
import { productPhotoObjectPath } from "../utils/productPhotoPaths";
import { cleanDominantColours } from "../utils/newProductRecord.js";

const isHttps = (u) => typeof u === "string" && /^https:/.test(u);

export async function runFollowUps(draft, deps) {
  const pid = draft.result && draft.result.productId;
  if (!pid) throw new Error("No product to finish.");
  const x = draft.extras || {};
  const form = x.form || {};
  const intake = x.intake || null;
  const follow = draft.follow || (draft.follow = {});
  const notes = [];

  if (!follow.photo) {
    const patch = {};
    // A product that got a photo some other way (another tab finishing this
    // same draft, a re-shoot) keeps it: nothing is uploaded over its file.
    const already = form.photoBlob && !follow.photoUrl ? await deps.readPhotoUrl(pid) : null;
    if (already) {
      notes.push("This product already had a photo, so the one taken on the form was not put over it.");
    } else if (form.photoBlob) {
      const master = form.photoMasterFile ? deps.uploadMaster(pid, form.photoMasterFile).catch(() => null) : null;
      const photoUrl = follow.photoUrl || await deps.uploadPhoto(productPhotoObjectPath(pid), form.photoBlob, { contentType: "image/jpeg", cacheControl: "public, max-age=604800" });
      follow.photoUrl = photoUrl;
      await deps.writeThumb(pid, form.photoBlob);                 // never throws (productThumb.js)
      patch.photoUrl = photoUrl;
      patch.photoUpdatedAt = deps.nowMs();
      if (form.photoSourceBlob) {
        try {
          patch.photoSourceUrl = await deps.uploadPhoto(`products/${pid}/source_photo.jpg`, form.photoSourceBlob, { contentType: "image/jpeg", cacheControl: "no-cache" });
        } catch (err) {
          // Footwear needs its source shot (the old save refused without it): try again.
          if (x.needsSources) throw err;
        }
      }
      const m = master ? await master : null;
      if (m && isHttps(photoUrl)) patch.photoMaster = m.record(photoUrl);
      try { const c = cleanDominantColours(await deps.extractColours(form.photoBlob)); if (c) patch.dominantColours = c; } catch { /* ordering signal only */ }
    } else if (isHttps(form.photoUrl)) {
      patch.photoUrl = form.photoUrl;
    }
    if (intake && intake.labelPhoto && intake.labelPhoto.blob && intake.styleCodeNormalised && draft.result.styleCodeNormalised) {
      try {
        patch.styleCodeLabelPhoto = await deps.uploadPhoto(`products/_intake/${intake.styleCodeNormalised}/${pid}.jpg`, intake.labelPhoto.blob,
          { contentType: "image/jpeg", cacheControl: "public, max-age=31536000, immutable" });
      } catch { /* evidence only — the old save carried on without it too */ }
    }
    if (Object.keys(patch).length) {
      if (patch.photoUrl && await deps.readPhotoUrl(pid)) {
        // The product got a photo some other way while this one was uploading.
        delete patch.photoUrl; delete patch.photoUpdatedAt; delete patch.photoSourceUrl; delete patch.photoMaster; delete patch.dominantColours;
        notes.push("This product already had a photo, so the one taken on the form was not put over it.");
      }
      if (Object.keys(patch).length) await deps.patchProduct(pid, patch);
    }
    follow.photo = true;
  }

  const taken = (draft.result.warnings || []).find((w) => w && w.kind === "style_code_taken");
  if (!follow.sibling && taken && intake && intake.sibling) {
    await deps.answerSibling({ action: "differentColourway", code: draft.result.styleCodeNormalised, productId: pid, otherId: intake.sibling.primaryId || taken.productId || null });
    follow.sibling = true;
  }
  if (!follow.label && draft.result.styleCodeNormalised && intake && Array.isArray(intake.labelOtherCodes) && intake.labelOtherCodes.length) {
    await deps.recordLabelCodes({ productId: pid, chosenCode: draft.result.styleCodeNormalised, otherCodes: intake.labelOtherCodes });
    follow.label = true;
  }
  return { notes };
}
