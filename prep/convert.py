#!/usr/bin/env python3
"""Stage 1a: convert NPPAD accident runs into OSM data-prep input: one parquet per run + recordings.csv.

Each run gets epoch-ms timestamps (base per run, one day apart, so no two overlap) and
label = its accident type. Roles are assigned per state at random with a fixed seed, so
every state appears in every role. Channels constant across all runs are dropped.

--max-minutes keeps only the start of each run (MD, LLB and LR settle after 20-35 min and
are indistinguishable once flat). --merge relabels a state after roles are assigned, so
each source type still appears in every role (LOCAC=LOCA: hot and cold leg breaks look alike).
"""
import argparse, glob, os
import numpy as np, pandas as pd

STATES = ["FLB", "LLB", "LOCA", "LOCAC", "LR", "MD", "RI", "RW", "SGATR", "SGBTR", "SLBIC", "SLBOC"]
BASE_MS = 1767225600000  # 2026-01-01T00:00:00Z
DAY_MS = 86_400_000
MIN_ROWS = 32  # one library window; shorter runs (18 large rod insertions, 11 rows) are dropped

# Keep what a control room measures; drop what only the simulator knows. The Omega encoder
# also takes at most 64 channels a window (the platform's max_batch_size).
DROP = {
    # the break itself: these name the accident (label leakage)
    "leak": ["WLR", "WTRA", "WTRB", "WBK", "MBK", "WFLB", "HLW", "RBLK", "SGLK"],
    # computed core and fuel state, not instrumented
    "core": ["RHBR", "RHMT", "RHFL", "RHRD", "RH", "TFSB", "TFPK", "TF", "TPCT", "FRCL", "DNBR",
             "FRZR", "MH2", "HUP"],
    # severe-accident debris and off-site release / dose estimates
    "release": ["TDBR", "TSLP", "STRB", "STSG", "STTB", "DTHY", "DWB"],
    # ratios that repeat the loop flows WRCA / WRCB
    "redundant": ["RRCA", "RRCB", "RRCO"],
}
# The 12 channels kept (data/reports/channel_ranking.txt) and the merges, as in the README.
KEEP = ["NSGA", "RM2", "LWRB", "LVPZ", "NSGB", "TBLD", "RM3", "HTR", "RM1", "TKLV", "RM4", "VOID"]
MERGE = ["LOCAC=LOCA", "SGATR=SGTR", "SGBTR=SGTR"]
FRACTIONS = {"library": 0.6, "validation": 0.15, "test": 0.15, "delivery": 0.10}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default="data/raw/nppad-repo/Operation_csv_data")
    ap.add_argument("--out", default="data/recordings")
    ap.add_argument("--seed", type=int, default=20261211)
    ap.add_argument("--max-minutes", type=float, default=30, help="keep only the first N minutes of each run (0: all)")
    ap.add_argument("--search-per-type", type=int, default=3,
                    help="validation runs per source type scored during the Optimize search")
    ap.add_argument("--keep", nargs="+", metavar="CHANNEL", default=KEEP,
                    help="keep only these channels (default: the 12 of the README; 'all': the 56 instrumented)")
    ap.add_argument("--merge", nargs="*", default=MERGE, metavar="FROM=TO",
                    help="relabel a state (default: LOCAC=LOCA SGATR=SGTR SGBTR=SGTR; none: no arguments)")
    a = ap.parse_args()
    if a.keep == ["all"]:
        a.keep = None
    if not a.max_minutes:
        a.max_minutes = None
    os.makedirs(a.out, exist_ok=True)

    runs = []
    for s in STATES:
        files = sorted(glob.glob(f"{a.src}/{s}/*.csv"), key=lambda f: int(os.path.basename(f)[:-4]))
        loaded = [(s, int(os.path.basename(f)[:-4]), pd.read_csv(f)) for f in files]
        short = [r for _, r, d in loaded if len(d) < MIN_ROWS]
        if short:
            print(f"{s}: dropping {len(short)} run(s) under {MIN_ROWS} rows: {short}")
        runs += [x for x in loaded if len(x[2]) >= MIN_ROWS]

    common = set.intersection(*(set(d.columns) for _, _, d in runs)) - {"TIME"}
    order = [c for c in runs[0][2].columns if c in common]
    allx = pd.concat([d[order] for _, _, d in runs])
    channels = [c for c in order if allx[c].std() > 1e-9]
    print(f"{len(order)} common channels, {len(order) - len(channels)} constant dropped:",
          sorted(set(order) - set(channels)))
    for why, cols in DROP.items():
        print(f"  dropping {len(cols)} {why}: {cols}")
        channels = [c for c in channels if c not in cols]
    if a.keep:
        unknown = set(a.keep) - set(channels)
        assert not unknown, f"--keep names channels not available: {sorted(unknown)}"
        channels = [c for c in channels if c in a.keep]
    print(f"-> {len(channels)} channels")
    assert len(channels) <= 64, "the Omega encoder takes at most 64 channels a window"

    rng = np.random.default_rng(a.seed)
    role_of = {}
    for s in STATES:
        ids = [r for st, r, _ in runs if st == s]
        rng.shuffle(ids)
        n = len(ids)
        cuts = np.cumsum([round(FRACTIONS[k] * n) for k in ("library", "validation", "test")])
        for i, r in enumerate(ids):
            role_of[(s, r)] = "library" if i < cuts[0] else "validation" if i < cuts[1] else "test" if i < cuts[2] else "delivery"

    merge = dict(m.split("=") for m in a.merge)
    rows = []
    for i, (s, r, d) in enumerate(runs):
        rec = f"{s}_{r:03d}"
        if a.max_minutes:
            d = d.iloc[: int(a.max_minutes * 6)]
        out = pd.DataFrame({"timestamp": BASE_MS + i * DAY_MS + np.round(d.TIME.to_numpy() * 1000).astype(np.int64)})
        out[channels] = d[channels].astype(np.float64)
        out["label"] = merge.get(s, s)
        out.to_parquet(f"{a.out}/{rec}.parquet", index=False)
        rows.append({"recording": rec, "file": f"{rec}.parquet", "role": role_of[(s, r)], "group": rec, "source": s})
    idx = pd.DataFrame(rows)
    idx.to_csv(f"{a.out}/recordings.csv", index=False)
    search = (idx[idx.role == "validation"].groupby("source").sample(a.search_per_type, random_state=a.seed)
              .recording.sort_values())
    search.to_csv(f"{a.out}/search_validation.txt", index=False, header=False)
    print(f"search validation: {len(search)} runs ({a.search_per_type} per source type) -> {a.out}/search_validation.txt")
    print(idx.pivot_table(index="source", columns="role", values="recording", aggfunc="count").to_string())


if __name__ == "__main__":
    main()
