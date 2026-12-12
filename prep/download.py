#!/usr/bin/env python3
"""Stage 0: download NPPAD (the accident runs only) into data/raw/nppad-repo.

A sparse, blob-less clone of github.com/thu-inet/NuclearPowerPlantAccidentData at a pinned
commit, checking out Operation_csv_data/ (~600 MB) and Variable_Power_Data/ (~100 MB, kept
for a later RED follow-up). Rerunning reuses an existing clone.

    python prep/download.py
"""
import os, subprocess

REPO = "https://github.com/thu-inet/NuclearPowerPlantAccidentData.git"
COMMIT = "a8d54ed"
DST = os.path.join("data", "raw", "nppad-repo")


def git(*args, cwd=None):
    subprocess.run(["git", *args], cwd=cwd, check=True)


if not os.path.isdir(os.path.join(DST, ".git")):
    os.makedirs(os.path.dirname(DST), exist_ok=True)
    git("clone", "-q", "--filter=blob:none", "--sparse", "--no-checkout", REPO, DST)
git("sparse-checkout", "set", "Operation_csv_data", "Variable_Power_Data", cwd=DST)
git("checkout", "-q", COMMIT, cwd=DST)
runs = sum(len(f) for _, _, f in os.walk(os.path.join(DST, "Operation_csv_data")))
print(f"NPPAD at {COMMIT}: {runs} run files in {DST}/Operation_csv_data")
