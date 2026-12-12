#!/usr/bin/env python3
"""Stage 1d: where do the separability misses come from? Recall by severity (run number) and by time into the run.

Same features and kNN as the data-prep skill's check_states.py, but 5-fold grouped by run
(not leave-one-out) so it runs in seconds, on library + validation runs.
"""
import argparse, os, sys
import numpy as np, pandas as pd

ap = argparse.ArgumentParser()
ap.add_argument("--index", default="data/recordings/recordings.csv")
ap.add_argument("--prepared", default="data/prepared")
ap.add_argument("--window", type=int, default=32)
ap.add_argument("--max-minutes", type=float, help="keep only the first N minutes of each run")
ap.add_argument("--merge", nargs="*", default=[], metavar="FROM=TO", help="relabel a state, e.g. LOCAC=LOCA")
ap.add_argument("--states", nargs="+", default=["LLB", "LOCA", "LOCAC", "LR", "MD"])
a = ap.parse_args()
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from check_states import features, knn  # noqa: E402
from osm_common import load_prepared, read_index  # noqa: E402

merge = dict(m.split("=") for m in a.merge)
idx = read_index(a.index)
idx = idx[idx.role.isin(["library", "validation"])]
F, y, rec, pos = [], [], [], []
for r in idx.recording:
    df = load_prepared(a.prepared, r)
    if a.max_minutes:
        df = df.iloc[: int(a.max_minutes * 6)]
    x = df.drop(columns=["timestamp", "label", "segment"]).to_numpy(np.float64)
    lab = merge.get(df.label.iloc[0], df.label.iloc[0])
    for i, s in enumerate(range(0, len(x) - a.window + 1, a.window)):
        F.append(features(x[s:s + a.window])); y.append(lab); rec.append(r); pos.append(i)
F, y, rec, pos = np.array(F), np.array(y), np.array(rec), np.array(pos)

rng = np.random.default_rng(0)
runs = np.unique(rec); rng.shuffle(runs)
fold = {r: i % 5 for i, r in enumerate(runs)}
fo = np.array([fold[r] for r in rec])
pred = np.empty_like(y)
for k in range(5):
    tr, te = fo != k, fo == k
    n = min((y[tr] == s).sum() for s in np.unique(y))
    pick = np.concatenate([rng.choice(np.flatnonzero(tr & (y == s)), n, replace=False) for s in np.unique(y)])
    pred[te] = knn(F[pick], y[pick], F[te], 15)

sev = np.array([int(r.split("_")[1]) for r in rec])
d = pd.DataFrame({"state": y, "pred": pred, "sev": sev, "pos": pos, "ok": y == pred})
print(f"overall balanced accuracy {d.groupby('state').ok.mean().mean():.2f}\n")
for s in a.states:
    if s not in set(y):
        continue
    q = d[d.state == s].copy()
    q["severity"] = pd.qcut(q.sev.rank(method="first"), 4, labels=["lowest", "low", "high", "highest"])
    q["when"] = pd.cut(q.pos, [-1, 0, 2, 1e9], labels=["first window", "windows 2-3", "later"])
    print(f"{s}: recall {q.ok.mean():.2f}, runs {q.sev.min()}..{q.sev.max()}")
    print("  by severity quartile:", q.groupby("severity", observed=True).ok.mean().round(2).to_dict())
    print("  by time into run:   ", q.groupby("when", observed=True).ok.mean().round(2).to_dict())
    print("  misses go to:       ", q[~q.ok].pred.value_counts().head(3).to_dict())
