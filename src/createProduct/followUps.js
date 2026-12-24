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
/** Is this download URL the file THIS product's form photo is uploaded to? */
export function isOwnPhotoUrl(url, pid) {
  if (!isHttps(url)) return false;
  let path = "";
  try { path = decodeURIComponent(new URL(url).pathname); } catch { return false; }
  return path.endsWith(`/o/${productPhotoObjectPath(pid)}`);
}

export async function runFollowUps(draft, deps, { checkpoint = null } = {}) {
  const save = async () => { if (checkpoint) { try { await checkpoint(); } catch { /* the step is still done in memory */ } } };
  const pid = draft.result && draft.result.productId;
  if (!pid) throw new Error("No product to finish.");
  const x = draft.extras || {};
  const form = x.form || {};
  const intake = x.intake || null;
  const follow = draft.follow || (draft.follow = {});
  const notes = [];

  if (!follow.photo) {
    if (form.photoBlob) {
      // ── 1. THE APP PHOTO, ON THE PRODUCT AT ONCE (S25-FASTSAVE) ──────────
      // The small photo (35-200 KB) goes first and is put on the product the
      // moment it lands, so the product shows its picture within seconds even
      // when the 1-8 MB camera master behind it takes minutes on a weak signal.
      // A product that got a photo some other way (another tab finishing this
      // same draft, a re-shoot) keeps it: nothing is put over it.
      if (follow.placed === undefined) {
        const before = !follow.photoUrl ? await deps.readPhotoUrl(pid) : null;
        if (before && isOwnPhotoUrl(before, pid)) {
          // Our own photo, placed by an earlier try whose checkpoint never
          // reached the disk (Sonnet review, #1106): carry on from it.
          follow.photoUrl = before;
          follow.placed = true;
        } else if (before) {
          follow.placed = false;
        } else {
          const photoUrl = follow.photoUrl || await deps.uploadPhoto(productPhotoObjectPath(pid), form.photoBlob, { contentType: "image/jpeg", cacheControl: "public, max-age=604800" });
          follow.photoUrl = photoUrl;
          await save();
          const cur = await deps.readPhotoUrl(pid);
          if (cur && cur !== photoUrl) follow.placed = false;
          else {
            if (!cur) await deps.patchProduct(pid, { photoUrl, photoUpdatedAt: deps.nowMs() });
            follow.placed = true;
          }
        }
        await save();
      }
      if (follow.placed === false) {
        notes.push("This product already had a photo, so the one taken on the form was not put over it.");
      } else {
        // ── 2. EVERYTHING BEHIND IT: thumbnail, source shot, master, colours ─
        // Re-shot from the edit page meanwhile? Then nothing below is ours to write.
        const stillOurs = async () => (await deps.readPhotoUrl(pid)) === follow.photoUrl;
        if (!follow.thumb && await stillOurs()) { await deps.writeThumb(pid, form.photoBlob); follow.thumb = true; }   // never throws (productThumb.js)
        const patch = {};
        if (follow.photoSourceUrl) patch.photoSourceUrl = follow.photoSourceUrl;
        else if (form.photoSourceBlob) {
          try {
            patch.photoSourceUrl = await deps.uploadPhoto(`products/${pid}/source_photo.jpg`, form.photoSourceBlob, { contentType: "image/jpeg", cacheControl: "no-cache" });
            follow.photoSourceUrl = patch.photoSourceUrl;
            await save();
          } catch (err) {
            // Footwear needs its source shot (the old save refused without it): try again.
            if (x.needsSources) throw err;
          }
        }
        if (form.photoMasterFile) {
          const m = await deps.uploadMaster(pid, form.photoMasterFile).catch(() => null);   // best-effort, as before (it retries once itself)
          if (m && isHttps(follow.photoUrl)) patch.photoMaster = m.record(follow.photoUrl);
          // No master: the product stays in the Photo Replacement queue, which
          // is where a person retakes it — the same as the old save.
          else if (!m) notes.push("The full-size camera photo did not upload. The product is saved with its photo; it is listed in Photo Replacement for a retake.");
        }
        try { const c = cleanDominantColours(await deps.extractColours(form.photoBlob)); if (c) patch.dominantColours = c; } catch { /* ordering signal only */ }
        if (Object.keys(patch).length) {
          // Someone re-shot the product while these were uploading: they belong to the old photo.
          if (await stillOurs()) await deps.patchProduct(pid, patch);
        }
      }
    } else if (isHttps(form.photoUrl)) {
      if (!(await deps.readPhotoUrl(pid))) await deps.patchProduct(pid, { photoUrl: form.photoUrl });
      else notes.push("This product already had a photo, so the one taken on the form was not put over it.");
    }
    if (intake && intake.labelPhoto && intake.labelPhoto.blob && intake.styleCodeNormalised && draft.result.styleCodeNormalised) {
      try {
        const styleCodeLabelPhoto = await deps.uploadPhoto(`products/_intake/${intake.styleCodeNormalised}/${pid}.jpg`, intake.labelPhoto.blob,
          { contentType: "image/jpeg", cacheControl: "public, max-age=31536000, immutable" });
        await deps.patchProduct(pid, { styleCodeLabelPhoto });
      } catch { /* evidence only — the old save carried on without it too */ }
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
