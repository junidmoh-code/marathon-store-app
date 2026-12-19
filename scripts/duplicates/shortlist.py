# [S127-DUPLICATES] Step 4 maths - cosine top-15 neighbours per eligible pid from the DINOv2 vectors.
# Run:  ~/marathon-dm-agent/.venv/bin/python -I scripts/duplicates/shortlist.py <STATE_DIR> [DINO_MIN=0.80]
# Reads <STATE>/shortlist-input.json {pid: photoKey} (eligible pids, written by shortlist.mjs) and emb/*.
# Writes <STATE>/pairs.json  [[a, b, dinoCos, colourSim], ...] with a < b.
import json, os, sys

TOPK = 15
BLOCK = 1024


def main():
    import numpy as np
    state = sys.argv[1]
    dino_min = float(sys.argv[2]) if len(sys.argv) > 2 else 0.80
    elig = json.load(open(os.path.join(state, "shortlist-input.json")))
    emb = os.path.join(state, "emb")
    rows = json.load(open(os.path.join(emb, "rows.json")))
    dino = np.load(os.path.join(emb, "dino.npy"))
    col = np.load(os.path.join(emb, "colour.npy"))
    pick = {}  # one photo per pid: the row whose photoKey is the product's current one
    for i, r in enumerate(rows):
        if elig.get(r["pid"]) == r["photoKey"]:
            pick[r["pid"]] = i
    pids = sorted(pick)
    n = len(pids)
    out = {}
    if n >= 2:
        idx = [pick[p] for p in pids]
        X = dino[idx].astype(np.float32)
        C = col[idx].astype(np.float32)
        k = min(TOPK + 1, n)
        for s in range(0, n, BLOCK):
            sims = X[s:s + BLOCK] @ X.T
            for j in range(sims.shape[0]):
                sims[j, s + j] = -1.0  # not itself
            top = np.argpartition(-sims, k - 1, axis=1)[:, :k]
            for j in range(sims.shape[0]):
                i = s + j
                for t in top[j]:
                    d = float(sims[j, t])
                    if d < dino_min or t == i:
                        continue
                    a, b = (i, int(t)) if pids[i] < pids[int(t)] else (int(t), i)
                    key = (a, b)
                    if key not in out:
                        out[key] = (d, float(C[a] @ C[b]))
    pairs = [[pids[a], pids[b], round(d, 5), round(c, 5)] for (a, b), (d, c) in sorted(out.items())]
    tmp = os.path.join(state, "pairs.json.tmp")
    json.dump(pairs, open(tmp, "w"))
    os.replace(tmp, os.path.join(state, "pairs.json"))
    print(json.dumps({"eligibleWithEmbedding": n, "pairs": len(pairs)}))


if __name__ == "__main__":
    main()
