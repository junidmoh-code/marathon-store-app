# [S127-DUPLICATES] Step 3 - DINOv2 embedding + colour descriptor for every photo not yet in emb/rows.json.
# Run:  ~/marathon-dm-agent/.venv/bin/python -I scripts/duplicates/embed.py <STATE_DIR>
# READ-ONLY use of that venv (torch / timm / numpy / PIL already installed; the DINOv2 weights are in the HF cache).
# Exit codes: 0 ok, 3 memory pressure (free < 30 %), 1 error. Last stdout line is a JSON summary.
import json, os, re, subprocess, sys, time

MIN_FREE_PCT = 30
BATCH = 16
CHECKPOINT_BATCHES = 20
MODEL = "vit_base_patch14_dinov2.lvd142m"
# [S127 tuning, 19 Dec] Every studio photo shares one scene (slat wall, brand box, white shelf), so whole-frame
# embeddings matched almost every shoe with every other. The product is cropped first: footwear sits on the shelf
# in a fixed band; clothing fills the middle. Colour is taken from the product's centre only. Rows of an older
# EMBED_VERSION are recomputed.
EMBED_VERSION = "crop1"
CROP = {True: (0.04, 0.27, 0.96, 0.64), False: (0.08, 0.04, 0.92, 0.96)}
COLOUR_CROP = {True: (0.15, 0.33, 0.85, 0.60), False: (0.30, 0.25, 0.70, 0.70)}


def crop_frac(img, box):
    w, h = img.size
    return img.crop((int(box[0] * w), int(box[1] * h), int(box[2] * w), int(box[3] * h)))


def free_pct():
    try:
        out = subprocess.run("memory_pressure | tail -1", shell=True, capture_output=True, text=True, timeout=30).stdout
        m = re.search(r"(\d+)\s*%", out)
        return int(m.group(1)) if m else None, out.strip()
    except Exception as e:  # noqa
        return None, str(e)


def colour_descriptor(img):
    """111-bin Hellinger colour histogram of the foreground (pixels far from the border colour)."""
    import numpy as np
    im = img.convert("RGB")
    im.thumbnail((128, 128))
    rgb = np.asarray(im, dtype=np.float32)
    h, w, _ = rgb.shape
    b = 4
    border = np.concatenate([rgb[:b].reshape(-1, 3), rgb[-b:].reshape(-1, 3), rgb[:, :b].reshape(-1, 3), rgb[:, -b:].reshape(-1, 3)])
    med = np.median(border, axis=0)
    dist = np.sqrt(((rgb - med) ** 2).sum(axis=2))
    fg = dist > 40
    if fg.sum() < 0.01 * h * w:  # nothing stands out from the border: use the whole frame
        fg = np.ones((h, w), dtype=bool)
    hsv = np.asarray(im.convert("HSV"), dtype=np.float32)[fg] / 255.0
    hh, ss, vv = hsv[:, 0], hsv[:, 1], hsv[:, 2]
    vbin = np.minimum((vv * 3).astype(int), 2)
    grey = ss < 0.15
    hist = np.zeros(111, dtype=np.float64)
    hb = np.minimum((hh * 12).astype(int), 11)
    sb = np.minimum((ss * 3).astype(int), 2)
    idx = (hb * 9 + sb * 3 + vbin)[~grey]
    np.add.at(hist, idx, 1)
    np.add.at(hist, 108 + vbin[grey], 1)
    total = hist.sum()
    if total > 0:
        hist /= total
    hist = np.sqrt(hist)
    n = np.linalg.norm(hist)
    return (hist / n if n > 0 else hist).astype(np.float32)


def atomic_save_npy(np, path, arr):
    tmp = path + ".tmp"
    with open(tmp, "wb") as f:
        np.save(f, arr)
    os.replace(tmp, path)


def main():
    state = sys.argv[1]
    emb = os.path.join(state, "emb")
    photos = os.path.join(state, "photos")
    os.makedirs(emb, exist_ok=True)
    pct, raw = free_pct()
    if pct is not None and pct < MIN_FREE_PCT:
        print(json.dumps({"stopped": "memory", "freePct": pct}))
        print("embed: memory pressure, free %d%% < %d%% - stopping cleanly" % (pct, MIN_FREE_PCT), file=sys.stderr)
        return 3
    import numpy as np
    from PIL import Image

    rows_path, dino_path, col_path = [os.path.join(emb, n) for n in ("rows.json", "dino.npy", "colour.npy")]
    rows, dino, col = [], np.zeros((0, 768), dtype=np.float16), np.zeros((0, 111), dtype=np.float32)
    if os.path.exists(rows_path) and os.path.exists(dino_path) and os.path.exists(col_path):
        rows = json.load(open(rows_path))
        dino, col = np.load(dino_path), np.load(col_path)
        # a checkpoint writes the vectors first and rows.json LAST, so after a crash the arrays may be LONGER than rows:
        # the extra tail has no row and is cut off. Shorter than rows means a damaged store: start over.
        if len(dino) >= len(rows) and len(col) >= len(rows):
            dino, col = dino[:len(rows)], col[:len(rows)]
        else:
            rows, dino, col = [], dino[:0], col[:0]
    files = {f for f in os.listdir(photos) if f.endswith(".jpg") and not f.startswith(".")} if os.path.isdir(photos) else set()
    keep = [i for i, r in enumerate(rows) if r["file"] in files and r.get("v") == EMBED_VERSION]
    dropped = len(rows) - len(keep)
    rows, dino, col = [rows[i] for i in keep], dino[keep], col[keep]
    have = {r["file"] for r in rows}
    # photos that could not be read are skipped until their file changes (size + mtime signature)
    unread_path = os.path.join(emb, "unreadable.json")
    try:
        unread = json.load(open(unread_path))
    except Exception:  # noqa
        unread = {}

    def sig(f):
        st = os.stat(os.path.join(photos, f))
        return "%d-%d" % (st.st_size, int(st.st_mtime))

    unread = {f: v for f, v in unread.items() if f in files and v == sig(f)}
    todo = sorted(f for f in files - have if f not in unread)
    try:
        prods = json.load(open(os.path.join(state, "products.json")))
    except Exception:  # noqa
        prods = {}

    def footwear_of(f):
        return bool((prods.get(f[:-4].rpartition("-")[0]) or {}).get("footwear"))
    summary = {"existing": len(rows), "dropped": dropped, "new": 0, "failed": 0, "device": None, "seconds": 0}
    t0 = time.time()
    if todo:
        if os.environ.get("HF_HUB_OFFLINE") is None:
            os.environ["HF_HUB_OFFLINE"] = "1"  # the weights are already downloaded; never reach for the network (set BEFORE the imports read it)
        import torch, timm
        try:
            model = timm.create_model(MODEL, pretrained=True, num_classes=0, img_size=224)
        except Exception:
            os.environ.pop("HF_HUB_OFFLINE", None)
            model = timm.create_model(MODEL, pretrained=True, num_classes=0, img_size=224)
        model.eval()
        device = "mps" if torch.backends.mps.is_available() else "cpu"
        model.to(device)
        summary["device"] = device
        cfg = timm.data.resolve_data_config({}, model=model)
        cfg["input_size"] = (3, 224, 224)
        tf = timm.data.create_transform(**cfg)
        new_rows, new_d, new_c = [], [], []

        def checkpoint():
            """Vectors first, rows.json LAST (see the loader: a longer-than-rows tail is simply cut off after a crash)."""
            nonlocal rows, dino, col, new_rows, new_d, new_c
            if new_rows:
                rows = rows + new_rows
                dino = np.concatenate([dino, np.stack(new_d)]) if len(dino) else np.stack(new_d)
                col = np.concatenate([col, np.stack(new_c)]) if len(col) else np.stack(new_c)
                summary["new"] += len(new_rows)
                new_rows, new_d, new_c = [], [], []
            atomic_save_npy(np, dino_path, dino.astype(np.float16)); atomic_save_npy(np, col_path, col.astype(np.float32))
            tmp = rows_path + ".tmp"; json.dump(rows, open(tmp, "w")); os.replace(tmp, rows_path)
            tmp = unread_path + ".tmp"; json.dump(unread, open(tmp, "w")); os.replace(tmp, unread_path)

        for s in range(0, len(todo), BATCH):
            chunk, tensors, cols = [], [], []
            for f in todo[s:s + BATCH]:
                try:
                    img = Image.open(os.path.join(photos, f)); img.load()
                    fw = footwear_of(f)
                    rgb = img.convert("RGB")
                    tensors.append(tf(crop_frac(rgb, CROP[fw]))); cols.append(colour_descriptor(crop_frac(rgb, COLOUR_CROP[fw]))); chunk.append(f)
                except Exception as e:  # noqa
                    summary["failed"] += 1
                    try:
                        unread[f] = sig(f)
                    except Exception:  # noqa
                        pass
                    print("embed: %s unreadable: %s" % (f, str(e)[:80]), file=sys.stderr)
            if not chunk:
                continue
            with torch.no_grad():
                v = model(torch.stack(tensors).to(device)).float()
                v = torch.nn.functional.normalize(v, dim=1).cpu().numpy()
            for f, vec, c in zip(chunk, v, cols):
                pid, _, key = f[:-4].rpartition("-")
                new_rows.append({"pid": pid, "photoKey": key, "file": f, "v": EMBED_VERSION}); new_d.append(vec.astype(np.float16)); new_c.append(c)
            if ((s // BATCH) + 1) % CHECKPOINT_BATCHES == 0:
                checkpoint()
        checkpoint()
    summary["seconds"] = round(time.time() - t0, 1)
    if not todo and dropped:
        atomic_save_npy(np, dino_path, dino.astype(np.float16)); atomic_save_npy(np, col_path, col.astype(np.float32))
        tmp = rows_path + ".tmp"; json.dump(rows, open(tmp, "w")); os.replace(tmp, rows_path)  # rows last
    summary["total"] = len(rows)
    print(json.dumps(summary))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:  # noqa
        print("embed: failed: %s" % e, file=sys.stderr)
        sys.exit(1)
