#!/usr/bin/env python3
"""Stage 1e: rank channels by how much they add to telling the states apart.

Greedy forward selection: start empty, add the channel that most raises the balanced accuracy
of the separability check's kNN (same per-channel features), 5-fold grouped by run on the
library + validation runs. Writes the order and the curve to data/reports/channel_ranking.json.

    python prep/rank_channels.py --max 32
"""
import argparse, json, os, sys
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from check_states import features, knn  # noqa: E402
from osm_common import load_prepared, read_index  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--index", default="data/recordings/recordings.csv")
ap.add_argument("--prepared", default="data/prepared")
ap.add_argument("--window", type=int, default=16)
ap.add_argument("--max", type=int, default=32)
ap.add_argument("--k", type=int, default=15)
ap.add_argument("--out", default="data/reports/channel_ranking.json")
a = ap.parse_args()

idx = read_index(a.index)
idx = idx[idx.role.isin(["library", "validation"])]
blocks, y, rec, channels = [], [], [], None
for r in idx.recording:
    df = load_prepared(a.prepared, r)
    channels = channels or [c for c in df.columns if c not in ("timestamp", "label", "segment")]
    x = df[channels].to_numpy(np.float64)
    for s in range(0, len(x) - a.window + 1, a.window):
        f = features(x[s:s + a.window])                 # [level per channel, bands per channel]
        n = len(channels)
        blocks.append(np.stack([f[:n], *f[n:].reshape(-1, n)], 1))   # (channel, features)
        y.append(df.label.iloc[0]); rec.append(r)
X, y, rec = np.array(blocks), np.array(y), np.array(rec)
print(f"{len(y)} windows of {a.window} rows, {len(channels)} channels, {X.shape[2]} features each")

rng = np.random.default_rng(0)
runs = np.unique(rec); rng.shuffle(runs)
fold = np.array([dict(zip(runs, np.arange(len(runs)) % 5))[r] for r in rec])
states = np.unique(y)
picks = []
for k in range(5):
    tr = fold != k
    n = min((y[tr] == s).sum() for s in states)
    picks.append(np.concatenate([rng.choice(np.flatnonzero(tr & (y == s)), n, replace=False) for s in states]))


def score(cols):
    F = X[:, cols, :].reshape(len(X), -1)
    pred = np.empty_like(y)
    for k in range(5):
        pred[fold == k] = knn(F[picks[k]], y[picks[k]], F[fold == k], a.k)
    return float(np.mean([(pred[y == s] == s).mean() for s in states]))


chosen, curve = [], []
left = list(range(len(channels)))
while left and len(chosen) < a.max:
    best = max(left, key=lambda c: score(chosen + [c]))
    chosen.append(best); left.remove(best)
    curve.append(score(chosen))
    print(f"  {len(chosen):2d}  +{channels[best]:<6} balanced accuracy {curve[-1]:.3f}", flush=True)
print(f"  all {len(channels)} channels: {score(list(range(len(channels)))):.3f}")
json.dump({"window": a.window, "k": a.k, "order": [channels[c] for c in chosen], "curve": curve},
          open(a.out, "w"), indent=1)
print(f"wrote {a.out}")
