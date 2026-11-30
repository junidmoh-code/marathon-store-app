#!/usr/bin/env python3
"""Concrete TV board assets from Junid's mockup (concrete-tv-mockup.jpg, 1760x894).

Reproducible and local: OpenCV + NumPy only, fixed seed, no network, no image
generation service. Run from the repo root:

    python3 -I scripts/tv/concrete-tv-assets.py ~/Downloads/concrete-tv-mockup.jpg

Writes
  public/tv/concrete/plate-3840.jpg     clean background plate, 3840x2160 (16:9)
  public/tv/concrete/plate-thumb.jpg    its 320x180 Workshop thumbnail
  public/tv/concrete/logo-c.png         the metallic C, transparent PNG
  src/components/tv/concreteWordmark.js the CONCRETE wordmark traced to SVG paths
  docs/tv-concrete/before-after-*.png   crops for the PR (mockup | clean plate)

How the plate is cleaned
  1. Masks: the logo, wordmark and bar texts sit on smooth dark background, so
     a box around each (glow included) is filled. The clock's box is clipped to
     below the bright arc that runs behind it, plus its glyph pixels (white
     top-hat; any piece touching the search box is the arc, not a glyph). The
     bar's rounded outline is a 7 px stroke mask (the stroke and its dark halo).
  2. Fill: the bar outline's long edges are interpolated along the light
     beams' own angle (so a beam crossing the bar keeps its sharp edge); its
     dark corners by Navier-Stokes. Every box (logo, wordmark, clock clipped
     below the arc, the bar texts) gets Telea as a starting guess and then a
     harmonic (Laplace) solve: the surrounding gradient, smooth, no streaks.
  3. The bar's glass darkened what was under it by a few percent: undone with a
     per-column gain measured just outside vs just inside the bar.
  4. Grain matching the photo's own noise is added to filled pixels only, so a
     fill is not suspiciously smooth.
  5. 16:9: the mockup is ~1.97:1, so the plate is the centred 16:9 window
     (about 85 px off each side), lightly de-blocked (bilateral), upscaled with
     Lanczos to 3840x2160, then given a faint fixed-seed grain that dithers
     away banding in the dark gradients on a 10-bit TV panel.
"""
import os
import sys

import cv2
import numpy as np

SEED = 20261129
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))

# Mockup coordinates (1760x894).
LOGO_BOX = (55, 18, 290, 180)
WORD_BOX = (495, 32, 1292, 120)
CLOCK_BOX = (1500, 45, 1726, 170)
BAR_TEXT_BOXES = [(58, 812, 322, 858), (1458, 811, 1712, 859)]
BAR = (49, 805, 1719, 864, 12)  # x0, y0, x1, y1, corner radius (outline centre)
# The light beams and the arc by the clock run up-right at the same angle:
# measured on the mockup, an edge moves 2.45 px left per row down.
BEAM_RUN_PER_ROW = 2.45
ARC_X0, ARC_Y_AT_X0 = 1456, 110  # a point on the arc's lower edge by the clock


def rounded_outline(mask, x0, y0, x1, y1, r, th):
    cv2.line(mask, (x0 + r, y0), (x1 - r, y0), 255, th)
    cv2.line(mask, (x0 + r, y1), (x1 - r, y1), 255, th)
    cv2.line(mask, (x0, y0 + r), (x0, y1 - r), 255, th)
    cv2.line(mask, (x1, y0 + r), (x1, y1 - r), 255, th)
    for cx, cy, a in [(x0 + r, y0 + r, 180), (x1 - r, y0 + r, 270), (x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90)]:
        cv2.ellipse(mask, (cx, cy), (r, r), a, 0, 90, 255, th)


def glyph_mask(gray, box, k=25, t=22, dil=3):
    """Bright thin things (text) inside box; pieces touching the box edge dropped."""
    x0, y0, x1, y1 = box
    sub = gray[y0:y1, x0:x1]
    th = cv2.morphologyEx(sub, cv2.MORPH_TOPHAT, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    m = (th > t).astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m, 8)
    keep = np.zeros_like(m)
    h, w = m.shape
    for i in range(1, n):
        x, y, bw, bh, _a = stats[i]
        if x == 0 or y == 0 or x + bw >= w or y + bh >= h:
            continue  # touches the search box: the arc / a beam, not a glyph
        keep[lab == i] = 255
    keep = cv2.dilate(keep, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * dil + 1, 2 * dil + 1)))
    out = np.zeros(gray.shape, np.uint8)
    out[y0:y1, x0:x1] = keep
    return out


def harmonic_fill(img, mask, iters=9000):
    """Laplace solve over mask, per channel, on the mask's bbox. The starting
    guess is Telea blurred hard inside the mask, so no trace of what was under
    the mask (a glyph's outline) survives into the converged fill."""
    out = cv2.inpaint(img, mask, 7, cv2.INPAINT_TELEA).astype(np.float32)
    soft = cv2.GaussianBlur(out, (0, 0), 18)
    out = np.where(mask[..., None] > 0, soft, out)
    ys, xs = np.nonzero(mask)
    y0, y1 = max(ys.min() - 1, 0), min(ys.max() + 2, img.shape[0])
    x0, x1 = max(xs.min() - 1, 0), min(xs.max() + 2, img.shape[1])
    sub = out[y0:y1, x0:x1]
    m = mask[y0:y1, x0:x1] > 0
    for _ in range(iters):
        avg = 0.25 * (np.roll(sub, 1, 0) + np.roll(sub, -1, 0) + np.roll(sub, 1, 1) + np.roll(sub, -1, 1))
        sub[m] = avg[m]
    out[y0:y1, x0:x1] = sub
    return out


def fill_regions(img, masks):
    out = img.astype(np.float32)
    for m in masks:
        n, lab = cv2.connectedComponents(m, 8)
        for i in range(1, n):
            part = (lab == i).astype(np.uint8) * 255
            out = harmonic_fill(np.clip(out, 0, 255).astype(np.uint8), part)
    return out


def noise_sigma(img_f, mask):
    """The photo's own high-frequency noise, measured in a ring around the mask."""
    ring = cv2.dilate(mask, np.ones((25, 25), np.uint8)) & ~cv2.dilate(mask, np.ones((7, 7), np.uint8))
    hp = (img_f - cv2.GaussianBlur(img_f, (0, 0), 1.5)).mean(axis=2)
    v = hp[ring > 0]
    # Median absolute deviation, not std: the ring crosses beam edges, which
    # would read as "noise" and make the fill grainier than the photo.
    return float(1.4826 * np.median(np.abs(v - np.median(v)))) if v.size else 1.0


def directional_line_fill(img_f, bar, half=3, k=BEAM_RUN_PER_ROW):
    """Fill the bar's top/bottom outline rows by interpolating between the clean
    rows just outside the stroke, sampled along the beam direction."""
    x0, y0, x1, y1, r = bar
    out = img_f.copy()
    xs = np.arange(x0 + r + 1, x1 - r, dtype=np.float32)
    for yc in (y0, y1):
        yt, yb = yc - half - 1, yc + half + 1
        for y in range(yc - half, yc + half + 1):
            t = (y - yt) / (yb - yt)
            # up the beam = to the right; down the beam = to the left
            a_x = (xs + (y - yt) * k).reshape(1, -1)
            b_x = (xs - (yb - y) * k).reshape(1, -1)
            a = cv2.remap(img_f, a_x, np.full_like(a_x, yt), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)[0]
            b = cv2.remap(img_f, b_x, np.full_like(b_x, yb), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)[0]
            out[y, x0 + r + 1:x1 - r] = (1 - t) * a + t * b
    return out


def bar_gain(img_f, x0, y0, x1, y1):
    """Undo the glass tint inside the bar: per-column outside/inside ratio, smoothed."""
    g = img_f.mean(axis=2)
    above_out, above_in = g[y0 - 9:y0 - 4], g[y0 + 5:y0 + 10]
    below_in, below_out = g[y1 - 9:y1 - 4], g[y1 + 5:y1 + 10]
    top = (above_out.mean(0) + 1) / (above_in.mean(0) + 1)
    bot = (below_out.mean(0) + 1) / (below_in.mean(0) + 1)
    ratio = np.clip((top + bot) / 2, 0.85, 1.2)
    ratio = cv2.GaussianBlur(ratio.reshape(1, -1).astype(np.float32), (0, 0), 40).ravel()
    out = img_f.copy()
    inner = slice(y0 + 3, y1 - 2)
    cols = slice(x0 + 3, x1 - 2)
    out[inner, cols] *= ratio[x0 + 3:x1 - 2][None, :, None]
    # feather the two horizontal seams
    for yy in (y0 + 3, y1 - 3):
        out[yy - 2:yy + 3, cols] = cv2.GaussianBlur(out[yy - 6:yy + 7, cols], (1, 5), 0)[4:9]
    return out


def trace_svg(fg_gray, scale, thresh, min_area):
    """Bright shapes → one SVG path (even-odd), coordinates in source pixels."""
    big = cv2.resize(fg_gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    big = cv2.GaussianBlur(big, (0, 0), scale * 0.45)
    m = (big > thresh).astype(np.uint8) * 255
    contours, _ = cv2.findContours(m, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    parts = []
    for c in contours:
        if abs(cv2.contourArea(c)) < min_area * scale * scale:
            continue
        a = cv2.approxPolyDP(c, 0.35 * scale, True).reshape(-1, 2) / scale
        parts.append("M" + "L".join(f"{x:.2f} {y:.2f}" for x, y in a) + "Z")
    return "".join(parts)


def main(src):
    im = cv2.imread(src)
    if im is None or im.shape[:2] != (894, 1760):
        sys.exit(f"expected the 1760x894 mockup, got {None if im is None else im.shape}")
    gray = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
    H, W = gray.shape

    # Box fills (harmonic): logo, wordmark, the two bar texts, and the clock —
    # whose box is clipped to below the arc (plus its glyph pixels, which reach
    # a little closer to the arc than the clip line).
    box_mask = np.zeros((H, W), np.uint8)
    for x0, y0, x1, y1 in (LOGO_BOX, WORD_BOX, *BAR_TEXT_BOXES):
        cv2.rectangle(box_mask, (x0, y0), (x1, y1), 255, -1)
    cx0b, cy0b, cx1b, cy1b = CLOCK_BOX
    yy, xx = np.mgrid[0:H, 0:W]
    below_arc = yy > (ARC_Y_AT_X0 - (xx - ARC_X0) / BEAM_RUN_PER_ROW + 6)
    clock_box = (xx >= cx0b) & (xx <= cx1b) & (yy >= cy0b) & (yy <= cy1b) & below_arc
    box_mask |= (clock_box.astype(np.uint8) * 255) | glyph_mask(gray, CLOCK_BOX)
    line_mask = np.zeros((H, W), np.uint8)
    rounded_outline(line_mask, *BAR, th=7)
    all_mask = box_mask | line_mask

    # The bar outline first: its long top and bottom edges are filled along the
    # light beams' own direction (they cross the bar at ~23°, so an isotropic
    # fill would notch the beam's sharp edge); the dark corners and ends by
    # Navier-Stokes. Then the boxes, whose edges may touch the filled outline.
    filled = directional_line_fill(im.astype(np.float32), BAR)
    bx0, by0, bx1, by1, br = BAR
    corner_mask = np.zeros((H, W), np.uint8)
    rounded_outline(corner_mask, bx0, by0, bx1, by1, br + 3, th=11)  # the real corners are rounder than 12
    corner_mask[:, bx0 + br + 1:bx1 - br] = 0
    filled = cv2.inpaint(np.clip(filled, 0, 255).astype(np.uint8), corner_mask, 4, cv2.INPAINT_NS)
    filled = fill_regions(filled, [box_mask])
    x0, y0, x1, y1, _r = BAR
    filled = bar_gain(filled, x0, y0, x1, y1)

    rng = np.random.default_rng(SEED)
    sigma = noise_sigma(im.astype(np.float32), all_mask)
    grain = rng.normal(0, sigma, (H, W, 1)).astype(np.float32)
    filled = np.where(box_mask[..., None] > 0, filled + grain, filled)
    clean = np.clip(filled, 0, 255).astype(np.uint8)

    # 16:9 window, de-block, Lanczos to 3840x2160, faint grain.
    cw = round(H * 16 / 9)
    cx0 = (W - cw) // 2
    win = clean[:, cx0:cx0 + cw]
    win = cv2.bilateralFilter(win, 5, 6, 3)
    plate = cv2.resize(win, (3840, 2160), interpolation=cv2.INTER_LANCZOS4).astype(np.float32)
    plate += rng.normal(0, 0.9, (2160, 3840, 1)).astype(np.float32)
    plate = np.clip(plate, 0, 255).astype(np.uint8)

    pub = os.path.join(REPO, "public", "tv", "concrete")
    docs = os.path.join(REPO, "docs", "tv-concrete")
    os.makedirs(pub, exist_ok=True)
    os.makedirs(docs, exist_ok=True)
    cv2.imwrite(os.path.join(pub, "plate-3840.jpg"), plate,
                [cv2.IMWRITE_JPEG_QUALITY, 90, cv2.IMWRITE_JPEG_PROGRESSIVE, 1, cv2.IMWRITE_JPEG_OPTIMIZE, 1])
    # The Workshop grid's 320 px thumbnail (the first Concrete photo).
    cv2.imwrite(os.path.join(pub, "plate-thumb.jpg"), cv2.resize(plate, (320, 180), interpolation=cv2.INTER_AREA),
                [cv2.IMWRITE_JPEG_QUALITY, 82])

    # The C: light over the clean background (additive), un-multiplied to RGBA.
    lx0, ly0, lx1, ly1 = LOGO_BOX
    S = 3
    o = cv2.resize(im[ly0:ly1, lx0:lx1], None, fx=S, fy=S, interpolation=cv2.INTER_LANCZOS4).astype(np.float32)
    b = cv2.resize(clean[ly0:ly1, lx0:lx1], None, fx=S, fy=S, interpolation=cv2.INTER_LANCZOS4).astype(np.float32)
    fg = np.clip(o - b - 3, 0, 255)
    a = fg.max(axis=2)
    a = np.where(a < 6, 0, a)  # JPEG noise floor
    alpha = np.clip(a / 255.0, 0, 1)
    rgb = np.where(alpha[..., None] > 0, np.clip(fg / np.maximum(alpha[..., None], 1e-3), 0, 255), 0)
    rgba = np.dstack([rgb, alpha * 255]).astype(np.uint8)
    ys, xs = np.nonzero(rgba[..., 3] > 0)
    pad = 4
    rgba = rgba[max(ys.min() - pad, 0):ys.max() + pad, max(xs.min() - pad, 0):xs.max() + pad]
    cv2.imwrite(os.path.join(pub, "logo-c.png"), rgba, [cv2.IMWRITE_PNG_COMPRESSION, 9])

    # The wordmark: bright letters + the dimmed left stem of the N, as SVG paths.
    wx0, wy0, wx1, wy1 = WORD_BOX
    wfg = np.clip(im[wy0:wy1, wx0:wx1].astype(np.float32) - clean[wy0:wy1, wx0:wx1].astype(np.float32), 0, 255)
    wg = wfg.mean(axis=2).astype(np.uint8)
    bright = trace_svg(wg, 6, 150, 12)
    # The N's darker left stem: a tall narrow bar of faint light that is not
    # part of (or the glow around) a bright letter. Emitted as its rectangle,
    # with its measured brightness as the opacity.
    near_bright = cv2.dilate((wg > 110).astype(np.uint8), np.ones((3, 3), np.uint8))
    faint = ((wg > 20) & (near_bright == 0)).astype(np.uint8)
    # keep only tall vertical structure (glow halos are thin, the stem is a bar)
    faint = cv2.morphologyEx(faint, cv2.MORPH_OPEN, np.ones((25, 5), np.uint8))
    n, lab, stats, _ = cv2.connectedComponentsWithStats(faint, 8)
    dim, dim_opacity = "", 0.0
    for i in range(1, n):
        x, y, bw, bh, area = stats[i]
        mid = slice(y + bh // 3, y + 2 * bh // 3)
        left, right = max(x - 4, 0), min(x + bw + 3, wg.shape[1] - 1)
        # glow beside a letter's stem has that bright stem right next to it;
        # the N's own dim stem is dark on both sides at mid-height
        lonely = wg[mid, left].max() < 60 and wg[mid, right].max() < 60
        if lonely and bh >= 25 and bh >= 3 * bw and 5 <= bw <= 16 and area >= 0.7 * bw * bh:
            dim = f"M{x} {y}H{x + bw}V{y + bh}H{x}Z"
            dim_opacity = round(float(np.median(wg[lab == i])) / 255.0 / max(float(np.percentile(wg, 99.5)) / 255.0, 1e-3), 2)
            # the stem runs up behind the bright top of the N
            top = int(np.nonzero(near_bright[:, x:x + bw].any(axis=1))[0].min()) if near_bright[:, x:x + bw].any() else y
            dim = f"M{x} {min(y, top)}H{x + bw}V{y + bh}H{x}Z"
            break
    js = (
        "// GENERATED by scripts/tv/concrete-tv-assets.py from Junid's mockup — do not edit by hand.\n"
        "// The CONCRETE wordmark traced to SVG (even-odd paths), in mockup pixels.\n"
        "// `dim` is the darker left stem of the N, drawn at `dimOpacity`.\n"
        f"export const CONCRETE_WORDMARK = Object.freeze({{\n"
        f"  width: {wx1 - wx0}, height: {wy1 - wy0},\n"
        f"  bright: \"{bright}\",\n"
        f"  dim: \"{dim}\",\n"
        f"  dimOpacity: {dim_opacity},\n"
        "});\n"
    )
    with open(os.path.join(REPO, "src", "components", "tv", "concreteWordmark.js"), "w") as f:
        f.write(js)

    # Before/after crops for the PR: mockup on the left, clean plate (same pixels) on the right.
    for name, (bx0, by0, bx1, by1) in {
        "logo": (30, 0, 330, 200), "wordmark": (480, 20, 1310, 135), "clock": (1440, 30, 1760, 185),
        "bar-left": (20, 780, 640, 894), "bar-right": (1080, 780, 1760, 894),
    }.items():
        pair = np.hstack([im[by0:by1, bx0:bx1], np.full((by1 - by0, 6, 3), 255, np.uint8), clean[by0:by1, bx0:bx1]])
        pair = cv2.resize(pair, None, fx=2, fy=2, interpolation=cv2.INTER_NEAREST)
        cv2.imwrite(os.path.join(docs, f"before-after-{name}.png"), pair)
    # Brightened copies make a ghost impossible to miss.
    for name, (bx0, by0, bx1, by1) in {"wordmark": (480, 20, 1310, 135), "clock": (1440, 30, 1760, 185)}.items():
        boost = np.clip(clean[by0:by1, bx0:bx1].astype(np.float32) * 4, 0, 255).astype(np.uint8)
        cv2.imwrite(os.path.join(docs, f"plate-x4-brightness-{name}.png"), cv2.resize(boost, None, fx=2, fy=2, interpolation=cv2.INTER_NEAREST))
    print("noise sigma", round(sigma, 2), "plate", plate.shape, "logo", rgba.shape)


if __name__ == "__main__":
    main(os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 else "~/Downloads/concrete-tv-mockup.jpg"))
