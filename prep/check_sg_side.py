"""Can a simple rule tell which steam generator ruptured (SGATR vs SGBTR)?

For each A/B channel pair, the rule is: compare the change on side A with the change on side B
and call the side that moved in the fitted direction. The direction is fitted on library runs
only; accuracy is reported on validation + test + delivery runs.

Two forms:
  since-start   change from the run's first row to minute t (needs the event start)
  window        change across one 16-row window (160 s) ending at minute t (what a live app sees)
"""
import argparse
import glob
import os

import numpy as np
import pandas as pd

PAIRS = ["THA THB", "TCA TCB", "WRCA WRCB", "PSGA PSGB", "WFWA WFWB", "WSTA WSTB", "LSGA LSGB",
         "QMGA QMGB", "NSGA NSGB", "SCMA SCMB", "WRLA WRLB"]  # WTRA/WTRB left out: break flow names the side
MINUTES = [1, 2, 5, 10, 20, 30]
WINDOW = 16


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default="data/raw/nppad-repo/Operation_csv_data")
    ap.add_argument("--index", default="data/recordings/recordings.csv")
    a = ap.parse_args()

    role = pd.read_csv(a.index).set_index("recording")["role"].to_dict()
    runs = []
    for s, side in (("SGATR", 1), ("SGBTR", -1)):
        for f in glob.glob(f"{a.src}/{s}/*.csv"):
            rec = f"{s}_{int(os.path.basename(f)[:-4]):03d}"
            if rec in role:
                runs.append((rec, side, role[rec] == "library", pd.read_csv(f)))
    print(f"{len(runs)} SG runs: {sum(r[2] for r in runs)} library (fit direction), "
          f"{sum(not r[2] for r in runs)} held out (scored)\n")

    rows = []
    for form in ("since-start", "window"):
        for pair in PAIRS:
            ca, cb = pair.split()
            for m in MINUTES:
                end = m * 6
                if form == "window" and end < WINDOW:
                    continue
                start = 0 if form == "since-start" else end - WINDOW
                d = np.array([(df[ca].iloc[min(end, len(df) - 1)] - df[ca].iloc[start])
                              - (df[cb].iloc[min(end, len(df) - 1)] - df[cb].iloc[start]) for *_, df in runs])
                y = np.array([r[1] for r in runs])
                lib = np.array([r[2] for r in runs])
                sign = 1 if np.mean(np.sign(d[lib]) == y[lib]) >= 0.5 else -1
                pred = np.sign(d) * sign
                rows.append({"form": form, "pair": pair, "minute": m,
                             "direction": "A if A rises more" if sign == 1 else "A if A falls more",
                             "held_out_acc": np.mean(pred[~lib] == y[~lib]),
                             "ties": int(np.sum(d[~lib] == 0))})
    r = pd.DataFrame(rows)
    for form, g in r.groupby("form", sort=False):
        print(f"== {form}: held-out accuracy by minute ==")
        t = g.pivot(index="pair", columns="minute", values="held_out_acc")
        t["direction"] = g.groupby("pair")["direction"].last()
        print(t.sort_values(t.columns[-2], ascending=False).round(3).to_string(), "\n")


if __name__ == "__main__":
    main()
