# Operational State Monitoring on a nuclear power plant (NPPAD)

> **New to Newton?** [Request a free 14-day trial](https://www.archetypeai.io/try-newton?utm_source=github&utm_campaign=free-trial&utm_content=operational-state-monitoring-agent-example-nppad-quickstart&utm_medium=readme) to get an API key. No credit card needed.

## TL;DR

- **What:** an agent that labels each 160 s window of a pressurized water reactor's plant data
  with the **accident in progress**, one of 10 types.
  - **Input:** 12 control-room channels at 0.1 Hz.
  - **Model:** frozen Omega 1.5 embeddings and the platform's kNN.
- **Data:** [NPPAD](#data-attribution) (MIT), simulated with PCTRAN. 1,193 accident runs,
  each starting from 100% power with the accident at t = 0, at a range of severities.
- **Scope:** diagnosis within the **first 30 minutes** of an accident.
- **Result:** macro-F1 **0.756** on the test runs and **0.787** on the delivery runs. LOCA, SGTR
  and LLB score above 0.9; the reactivity accidents (RI, RW, MD) score lowest, 0.57–0.68.
- **App:** [`app-serving/`](app-serving/README.md) replays the delivery runs through a serving
  session and shows the agent's call window by window. The truth is hidden until each run ends.
- **Layout:** follows the
  [LARCO quickstart](https://github.com/archetypeai/operational-state-monitoring-agent-example-larco-quickstart):
  `prep/` for Stages 0–3, `fit/` for the platform stages, `app-serving/` for the live app.

![The app mid-run: a loss-of-coolant accident, window 6 of 11, the agent calls LOCA and the truth is still hidden](docs/app-mid-run.png)

| stage | what happens | time |
|---|---|---|
| 0 | download NPPAD's accident runs (~700 MB) | ~2 min |
| 1a | convert runs: timestamps, labels, 30-min cap, merges, 12 channels, split by run | ~30 s |
| 1b | resample onto an exact 10 s grid | ~10 s |
| 1c–1d | check that the accident types can be told apart; the SG side rule | ~2 min |
| 2 | build the files the platform receives | ~15 s |
| 3 | check them against the platform's rules | ~20 s |
| 4 | **Optimize:** train on the library, score 3 settings on validation | ~3 min |
| 5 | **promote** the best setting, **test** it once with the Evals API | ~4 min |
| 6 | **deliver:** package, batch deployment, a session over the delivery runs | ~4 min |
| 7 | **score** the delivery against the held-back labels | seconds |
| 8 | **serve** it, one window per query, checked against Stage 6 (optional) | |
| 9 | **watch it in a browser:** the library view, then the served model live | ~6 min, then live |

Platform times are from production on 2026-12-11. They depend on the queue.

The scripts call the platform with the official python client, `archetypeai`. Run again on
2026-12-29 before and after that change, Stages 4 to 9 gave identical results on production.

**Free trial:** every stage also runs on a free-trial key (`try.archetypeai.app`, 2026-12-14),
with the same scores at every stage and about the same times. The one difference is in
Stage 9: see its fallback.

## The scenario

- **A plant operator needs to know which accident is in progress** as early as possible, from
  the instruments they already have.
- **We report how the agent does on runs it has never seen** (the test). These are different
  severities of the same accident types.
- **We then run it over a held-back set** (the delivery) with its labels hidden, and score it
  afterwards.

### The states

| state | accident | runs |
|---|---|---|
| `FLB` | feedwater line break | 100 |
| `LLB` | letdown line break in the auxiliary building | 101 |
| `LOCA` | loss of coolant, **hot or cold leg** (merged, see below) | 200 |
| `LR` | load rejection | 99 |
| `MD` | moderator dilution | 100 |
| `RI` | rod insertion | 82 |
| `RW` | rod withdrawal | 100 |
| `SGTR` | steam generator tube rupture, **A or B** (merged, see below) | 210 |
| `SLBIC` | steam line break inside containment | 101 |
| `SLBOC` | steam line break outside containment | 100 |

**Left out:**
- **One-run scenarios** (ATWS, LACP, LOF, SP, TT, normal operation). A single run can't be
  split into training, validation, test and delivery.
- **18 large rod insertions** (`RI_-100` … `RI_-83`). Each is only 11 rows long, shorter than
  one window.

### Three choices made from the separability checks

As-is, a local kNN on held-out runs scored **0.80** balanced accuracy
(`data/reports/separability_uncapped_w32.json`). The misses had two causes
(`data/reports/severity_uncapped.txt`):

1. **The plant settles.** MD, LLB and LR stop changing 20–35 min in, then sit flat for another
   hour, and flat windows look alike. MD scored 1.00 in its first 15 min but 0.27 after.
   **→ Keep the first 30 minutes of every run.**
2. **Hot- and cold-leg LOCA look alike** (~50/50 confusion at every severity and time).
   The plant variables don't show where the break is. **→ Merge them into `LOCA`.**

`data/reports/cap_and_merge_variants.txt` has the check for each cap and merge tried.

A third choice came after the first Optimize:

3. **The model can't tell SG A from SG B tube rupture.** With 11 states, SGATR and SGBTR scored
   0.56 and 0.54 on validation, almost all of their misses going to each other. That was the
   largest loss. **→ Merge them into `SGTR`, and name the side with a rule.**

**The side rule** (`prep/check_sg_side.py`, `data/reports/sg_side_rule.txt`): the ruptured
generator's level rises more than the other's.
- **Fitting:** the rule's direction was fitted on the 126 library SG runs and scored on the 84
  held-out ones.
- **Since the accident started:** the change in narrow-range level (`NSGA` vs `NSGB`) named
  the side right in **84 of 84** held-out runs from minute 2 to minute 30. At minute 1 nothing
  has moved yet (0.52).
- **Within one 160 s window:** it is right only in the first 10 minutes, then fades to chance.
  The app therefore measures the change since the start of the run.

After the merge, the local check gives SGTR 1.00 and balanced accuracy **0.96**
(`data/reports/separability_w16_sgtr.txt`). This is a quick local check, not a forecast of the
platform.

### The channels: what a control room measures, and only 12 of them

The Omega encoder takes **at most 64 channels** a window. The first Optimize failed every
trial on 89: "wider than the Omega engine's max_batch_size of 64 channel rows".

**First cut, to 56 channels:** drop the 33 that only the simulator knows.

| dropped | channels | why |
|---|---|---|
| the break itself | `WLR WTRA WTRB WBK MBK WFLB HLW RBLK SGLK` | leak and break flows **name the accident**: label leakage |
| computed core state | `RH* TF* TPCT FRCL DNBR FRZR MH2 HUP` | reactivity terms, fuel and clad temperatures: not instrumented |
| release / debris | `STRB STSG STTB DTHY DWB TDBR TSLP` | off-site release and dose estimates, severe-accident debris |
| redundant | `RRCA RRCB RRCO` | ratios of the loop flows `WRCA WRCB` |

**Second cut, to 12:** on 56 channels the platform scored only **0.63** macro-F1 on
validation. The kNN compares whole windows across every channel, so dozens
of channels that barely move in a given accident drown out the few that do.

`prep/rank_channels.py` adds channels one at a time, each time the one that most raises the
local check (`data/reports/channel_ranking.txt`). The curve flattens at 12, so `convert.py
--keep` keeps these:

| unit | channels |
|---|---|
| reactor, pressurizer | `VOID` RCS void · `LVPZ` pressurizer level · `HTR` pressurizer heater |
| steam generators | `NSGA` `NSGB` SG A / B narrow-range level |
| turbine | `TBLD` turbine load |
| containment, ECCS | `LWRB` containment sump level · `TKLV` RWST volume |
| radiation monitors | `RM1` containment air · `RM2` steam line · `RM3` condenser off-gas · `RM4` aux building air |

With 12 channels and 11 states, the platform scored 0.739 on validation. It scored 0.795 after
the SGTR merge. Switching to the `l1` metric or distance weights did not help.

### The roles

Runs are split **by run**, at random within each accident type (seed 20261211), so every type
appears in every role. Hot- and cold-leg LOCA, and SG A and B ruptures, are split separately
before merging.

| role | runs | files | windows | labels |
|---|---|---|---|---|
| library (training) | 716 | **10, one per state** | 1,000 of 32 rows (100 per state) | the state, by filename |
| validation | 178 | 178 | 887 of 32 rows | `label` column |
| ↳ search subset | 36 (3 per source type) | | | scored during Optimize |
| test | 178 | 178 | 1,932 platform windows of 16 | `label` column |
| delivery | 121 | 121 | 1,318 platform windows of 16 | none (held back in `delivery_labels/`) |

## Setup

```sh
cd nppad-osm
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt    # numpy, pandas, pyarrow, scipy, the official python client
cp .env.example .env               # then set ATAI_API_KEY (needed from Stage 4 on); for a free-trial key, use its endpoint
```

### Shortcut: skip Stages 0–3

`data/roles/` is committed: the files built by Stage 2 and checked by Stage 3 (14 MB, 610 files).
With them you can go straight to [Stage 4](#stage-4-optimize), and the app's replayer
reads its delivery runs from there.

```sh
python prep/preflight_roles.py      # Stage 3, to confirm: RESULT: PASS
```

| path | what it holds |
|---|---|
| `manifest.json` | the states, the channels, and every file and library piece with its source run |
| `zscore_stats.json` | the library's per-channel mean and standard deviation, used to z-score every role |
| `library/<state>__library.csv` | 10 files, 100 windows of 32 rows each |
| `validation/`, `test/` | one file per run, with a `label` column |
| `delivery/` | one file per run, **without** labels |
| `delivery_labels/` | the delivery labels, row for row: held back from the model, used only to score Stage 7 |

Without `data/prepared/`, which only Stages 0–1 make, the preflight skips the two checks that
compare the role files with it. To rebuild everything from NPPAD's raw runs, run Stages 0–3:
they give these same files.

## The stages

Every script runs from the repo root, takes this project's settings as its defaults, and is
safe to rerun. `--help` lists each script's options.

### Stage 0: download

```sh
python prep/download.py
```

This makes a sparse clone of the NPPAD repo at commit `a8d54ed`, with two folders:
- `Operation_csv_data/`: the runs;
- `Variable_Power_Data/`: kept for a later rare-event follow-up.

**Expect:** `NPPAD at a8d54ed: 1217 run files`.

### Stage 1: convert, prepare, check

```sh
python prep/convert.py         # 1a: runs → data/recordings/, the roles assigned
python prep/prepare.py         # 1b: an exact 10 s grid → data/prepared/
python prep/check_states.py    # 1c: can the 12 channels tell the 10 states apart?
python prep/check_sg_side.py   # 1d (optional): the SG A / B side rule
```

- **1a** writes one parquet per run to `data/recordings/`. Its defaults are this README's
  choices: `--max-minutes 30`, `--merge LOCAC=LOCA SGATR=SGTR SGBTR=SGTR`, and `--keep` with
  the 12 channels.
  - **Timestamps** are epoch ms, one day apart per run, so no two runs overlap.
  - **Labels:** `label` is the accident type, after the merges.
  - **Channels:** it keeps the 12 channels above.
  - **Recording names** are `<NPPAD type>_<run number>`, e.g. `SGBTR_042`; the run number is
    the severity.
  - **Roles:** it writes `recordings.csv` with the roles, and `search_validation.txt`.
- **1b** checks each run's 10 s grid and cuts it into segments wherever the grid breaks. NPPAD's
  grid is already exact. **Expect:** `1193 recordings, 212,855 rows`.
- **1c** is a quick local kNN at window 16, leaving each run out in turn. **Expect:** every state
  `ok`, balanced accuracy **0.96**. The lowest are RI 0.92 (mostly RW) and LLB 0.94 (mostly LR).
  **Writes:** `data/reports/separability_w16_sgtr.json`.
- **1d** reads the raw runs, so it can test SG channel pairs that aren't among the 12.
  **Writes:** `data/reports/sg_side_rule.txt`.

**How the choices were made** (optional, and they change `data/recordings/`: rerun 1a–1b
after them):

```sh
python prep/convert.py --max-minutes 0 --merge --keep all && python prep/prepare.py
python prep/check_severity.py --merge LOCAC=LOCA     # whole runs: recall by severity and time into the run
python prep/convert.py --keep all --merge LOCAC=LOCA && python prep/prepare.py
python prep/rank_channels.py                         # 30 min, 11 states, 56 channels: added one at a time
```


### Stage 2: build the role files

```sh
python prep/build_roles.py     # → data/roles/
```

- **Normalisation:** z-scored with the library runs' statistics only.
- **Library:** 100 windows of 32 rows per state, spread across the library runs as continuous
  pieces with real timestamps.
- **The platform window** (chosen in Optimize) should divide 32: so 16 or 32.
- **Search subset:** the 36 validation runs in `data/recordings/search_validation.txt`, 3 per
  NPPAD type, are the ones Optimize scores.

**Expect:** 10 library files of 100 windows; `validation 178 files … 887 windows`,
`test 178 … 882`, `delivery 121 … 602` (in windows of 32 rows).

### Stage 3: preflight

```sh
python prep/preflight_roles.py
```

**Expect:** every check `PASS`, `config size ~29 KiB for 46 examples`, then
`RESULT: PASS, ready for Stage 4`.

### Before Stage 4: the platform scripts

`fit/` holds the platform scripts, Stages 4–9, which read `data/roles/manifest.json`
directly. They take `ATAI_API_KEY` and `ATAI_API_ENDPOINT` from `.env`, but **a variable
exported in your shell wins**. If your shell has another deployment's key, prefix every
command with `env -u ATAI_API_KEY -u ATAI_API_ENDPOINT`, or `unset` both. Every script
prints, on its first line, where the endpoint and key came from.

Run them from the project root. Their defaults are this project's:

| option | default | what it is |
|---|---|---|
| `--roles` | `data/roles` | the role files |
| `--out` | `fit/out` | results, ids, the upload cache and logs |
| `--name` | `nppad-osm` | prefixes every platform object the stages make (blueprints, packages) |

Pass your own `--name` if several people work in one organization, so each person's objects are
easy to find and clean up. Pass the same name to every stage.

### Stage 4: Optimize

```sh
python fit/optimize.py --dry-run          # the plan; no uploads, no jobs
python fit/optimize.py --background       # log fit/out/optimize.log
```

1. **Project:** it creates the project `OSM NPPAD` (or reuses yours of that name). It copies
   the canonical `osm` blueprint into it as `nppad-osm-base` (`POST /api/projects`,
   `POST /api/agents/blueprints/osm/copy`). An optimization lands in its blueprint's project,
   and so does everything made from it. **Writes:** `fit/out/project_state.json`.
2. **Upload:** it uploads the 10 library files and the 36 search-validation files once
   (4 MB). The ids are cached in `fit/out/uploads.json`.
3. **Optimize:** it creates an optimization on that copy.
   - **Pinned values:** the 12 channels as `data_columns`, the `timestamp_column`, and the 10
     `states`. A package can't add values later, and Stage 8's serving source reads them from
     the blueprint.
   - **Training:** each library file is a training example, labelled by its state.
   - **Scoring:** each validation file is scored on its `label` column, each window by its last
     row.
4. **Search space** (the defaults): window 16 rows (160 s), step 16, cosine, uniform, with
   **k = 5, 15 and 31**. The platform embeds every window with Omega 1.5, fits a kNN on the library and
   reports macro-F1 on validation for each.

**Why these settings:**
- **Window:** 16 rows scored higher than 32 on every earlier run (on 56 channels: 0.63 against
  0.57), and it gives a call every 160 s rather than every 320 s.
- **Metric and weights:** `l1` and distance weights did not beat cosine and uniform on the
  12 channels.

Try others with `--k`, `--windows`, `--steps`, `--metrics`, `--weights`. A window must
divide the library's 32.

**Expect:** `10 library files (FLB, …, SLBOC), 36 validation files; 3 trial(s) of a 3-point
space (every point)`, then a ranking by macro-F1. Ours took 3 minutes:

```
  #1   w=16    step=16    k=15  cosine uniform  completed macro-F1 0.7947  FLB 0.85  LLB 1.00  LOCA 0.96  LR 0.77  MD 0.67  RI 0.68  RW 0.62  SGTR 0.93  SLBIC 0.75  SLBOC 0.73  windows 391
  #3   w=16    step=16    k=5   cosine uniform  completed macro-F1 0.7733  FLB 0.80  LLB 1.00  LOCA 0.91  LR 0.67  MD 0.68  RI 0.70  RW 0.64  SGTR 0.93  SLBIC 0.75  SLBOC 0.65  windows 391
  #2   w=16    step=16    k=31  cosine uniform  completed macro-F1 0.7701  FLB 0.88  LLB 1.00  LOCA 0.98  LR 0.75  MD 0.61  RI 0.65  RW 0.63  SGTR 0.93  SLBIC 0.69  SLBOC 0.58  windows 391
```

**Writes:** `fit/out/optimize_<optimization id>.json`.

### Stage 5: promote, then test once

```sh
python fit/test.py --background         # log fit/out/test.log
```

1. **Promote** the best trial from Stage 4 to a blueprint in the project, under the
   platform's key, `nppad-osm-base-otr_<trial>`. The trial's id makes the key unique per run.
   The trial's setting and fitted kNN become a reusable model.
   - `--trial otr_…` picks another trial.
   - `--blueprint-key` chooses the key, which needs the admin role.
2. **Upload** the 178 test runs.
3. **Evaluate** them **once** with the Evals API, which scores the blueprint on runs it has
   never seen. Ours took 3 minutes.

**Expect** (ours):

```
test, 178 files: macro-F1 0.7558  FLB 0.75  LLB 0.92  LOCA 0.95  LR 0.66  MD 0.67  RI 0.59  RW 0.62  SGTR 0.88  SLBIC 0.79  SLBOC 0.71  windows 1,932
```

This is the one-shot test. Once you've seen its number, the setting is frozen: going back to
tune it would make the test number optimistic.

**Writes:** `fit/out/test.json`, and `fit/out/test_state.json` with the ids. A rerun resumes
instead of testing again.

### Stage 6: deliver the held-back runs

```sh
python fit/deliver.py --background      # log fit/out/deliver.log
```

1. **Package** Stage 5's blueprint, unchanged (`POST /api/agents/packages`, target
   `platform`). The encoder and the fitted kNN are resolved once, so every run of it is the
   same. A package carries no values.
2. **Deploy** it as `batch` (`POST /api/agents/deployments`), ready at once.
3. **Upload** the 121 delivery runs, which have no labels.
4. **Run** a session over the files (`POST /api/agents/sessions`, the files as source
   connectors). It writes one output per file. Each window gets its `predicted_state`, its
   `finish_timestamp`, an `invalid` flag and a probability per state.
5. **Download** the outputs (`/api/agents/sessions/{id}/results`). Outputs don't name their
   inputs, so the script matches each output row to its run by timestamp.

**Expect:** `package pkg_… from nppad-osm-base-otr_…, batch deployment dpl_…`, one session
over 121 files, then:

```
121 of 121 files have predictions: 1,318 windows (0 invalid); 0 rows matched no file; incomplete outputs: none -> fit/out/delivery/
```

Ours took about 4 minutes, 3.5 of them in the session.

**About the end-of-output check:** a session can report `completed` before its last output is
fully written, so the script waits until each run's predictions reach that run's last row.
A run's last 1–15 rows never fill a 16-row window, so its last prediction can end up to a
window before the run does: the check allows one window span plus a minute.

**Writes:** `fit/out/delivery/<run>.csv` and `fit/out/delivery/runs.json`. `--resume` collects
the sessions without starting new ones.

### Stage 7: score the delivery

```sh
python fit/score_delivery.py
```

- **Pairing:** each prediction is paired with the held-back label at its window's last row
  (`data/roles/delivery_labels/`).
- **Left out and counted:** windows the platform marked invalid.
- **Reported:** macro-F1 and F1 per state over every window, next to Stage 5's test number.
  Then one line per run: how many of its windows were called right, and what the others
  were called. A run is one accident, so a macro-F1 per run would be capped at 0.1.

**Expect** (ours):

```
delivery: 121 recordings, 121 files, 1,318 windows scored; left out {'invalid': 0, 'no label at finish time': 0}
  all          macro-F1 0.7865  FLB 0.85  LLB 0.94  LOCA 0.99  LR 0.73  MD 0.68  RI 0.63  RW 0.57  SGTR 0.93  SLBIC 0.83  SLBOC 0.72  windows 1,318
  per run: windows called right, and what the others were called
    FLB_015      FLB    10/11   else LR 1
    FLB_031      FLB    10/11   else SLBIC 1
    ...
    SLBOC_099    SLBOC   8/11   else LR 3
next to the test: macro-F1 0.7558
```

The delivery scores a little above the test. Both are other severities of the same accidents
on the same plant, so the difference is mostly which runs fell in which set. The weak states
are the same in both: RI, RW, MD and LR.

**Writes:** `fit/out/delivery/scores.json`.

### Stage 8: serve it, one window per query (optional)

```sh
python fit/serve.py                              # every delivery run, every window
python fit/serve.py --files LOCAC_037            # one run (11 windows)
python fit/serve.py --windows-per-query 4        # several windows a query
```

Stage 6 delivers in batch: upload the files, run a session, and download the outputs when it's
done. **Agent serving** keeps an agent loaded and answers a window in one round trip, with no
upload, queue or polling. That is how a plant computer would ask every 160 s about the latest
16 rows.

1. **Package:** Stage 5's blueprint as it is. Its serving source reads `data_columns` and
   `timestamp_column` from the values pinned at Stage 4. Batch reads them from the CSV header,
   and a served query has none.
2. **A serving deployment and a session on it:**
   - **Deployment:** `POST /api/agents/deployments` with `kind: "serving"` places the agent on a
     worker and loads it, in seconds.
   - **Session:** `POST /api/agents/sessions` opens a session on it. Once the session is
     `running`, it answers over `POST /api/agents/sessions/{id}/query`.
3. **Each delivery run replayed a window at a time.** Each query carries one window: 16 rows of
   the 12 channels, one list per channel. A served agent keeps nothing between queries, so a
   query must hold the whole window.
4. **Every answer against Stage 6:** `predicted_state` and the ten probabilities (to within
   10⁻⁴), and the macro-F1 against the held-back labels, served and batch. It exits 1 if more
   than 0.1% of the states differ.
5. **Cleanup:** the session, deployment and package are deleted however the replay ends
   (Ctrl-C, SIGTERM and SIGHUP included). Their ids stay in `fit/out/serve_state.json` until
   then.

We didn't run this stage for the numbers above. The app (Stage 9) runs the same serving path,
with embeddings on: on one full delivery run (LOCA, cold leg, 11 windows) every served state
and probability matched Stage 6 exactly, at about 200 ms a window.

**Writes:** `fit/out/serving/serve_<N>files_wpq<W>.csv` (a row per window) and `.json` (the
summary).

### Stage 9: watch it in a browser

```sh
python fit/library_embeddings.py                 # after each Stage 5: the embeddings blueprint and the library view
cd app-serving && npm install && npm run dev                        # http://localhost:5183; npm run stop to end
```

[`app-serving/`](app-serving/README.md) replays the delivery runs through a serving session on
the Stage 5 model. It shows the plant, the twelve instruments, the accident the agent calls
each 160 s, the ten probabilities, a timeline, the embedding space and a log of state changes.
The truth stays hidden until each run ends.

| mid-run: the call, the truth hidden | the embedding space | the run ended: the truth revealed |
|---|---|---|
| ![Mid-run](docs/app-mid-run.png) | ![Embedding space](docs/app-embedding.png) | ![End of run](docs/app-end-of-run.png) |

- **Mid-run:** the agent calls LOCA from the first window. The plant diagram tints the
  containment, pressurizer and steam generators, where the instruments have moved most.
- **The embedding space:** the 2,000 library windows on the two directions that best separate
  the states, with the trail of this run's windows landing in the LOCA cloud.
- **The run ended:** the page reveals the accident (a cold-leg LOCA, 11% of a 100 cm² break)
  and how many windows the agent called right, 11 of 11.

- **An embeddings blueprint.** The app's embedding trail and the library view need each
  window's embeddings.
  - **Why:** an agent returns embeddings only when its blueprint has
    `output_embeddings: true`. Stage 5's has it off, and a package has no values to switch it
    on.
  - **How:** `fit/library_embeddings.py` registers a **custom blueprint** in the project
    (`POST /api/agents/blueprints`, key `<Stage 5 key>-embeddings`). Its document is Stage 5's,
    with that value on, and it keeps the same fitted kNN.
  - **Why not a copy:** copying the blueprint with the value as an override is refused, because
    the fitted model depends on the values.
  - **Fallback:** a 1-trial optimization at the promoted setting runs if creating it is refused (403), or with
    `--refit`. The free trial refuses it ("Creating blueprints is not available in the free
    trial"), so there the script takes the fallback by itself: about 2½ more minutes, and the
    same view.
- **The library view.** The model is a registry artifact, so the library it compares windows
  with can't be read back.
  - **What the script does:** it runs the 10 library files through the embeddings blueprint in
    batch (a package, one batch deployment, a session per file). It writes their 2,000 windows,
    on the two directions that best separate the ten states, to
    `app-serving/static/library-view.{json,bin}`.
  - **Resuming:** ids go to `fit/out/library_state.json`, so a rerun resumes.
  - **Already in the repo:** the view from this README's model. The bridge still needs your own
    embeddings blueprint for the live trail, so run the script once after each Stage 5.
- **The app** serves the embeddings blueprint from a serving deployment while it runs. If there
  is none for the current Stage 5 blueprint, it serves Stage 5's without the live trail.
  - **Stopping:** Ctrl-C or `npm run stop` deletes its session, deployment and package.
  - **Ids:** they sit in `fit/out/app_serving_state.json` until then.

**Expect** from the library run: `library: 2,000 windows (FLB 200, …, SLBOC 200), window 16,
step 16` and `2 discriminant axes: 72% of the windows nearest their own state's centre`. Ours
took 6 minutes.

Needs Node 20+ and mosquitto (`brew install mosquitto`). The app's README has the
architecture, the settings and the ports.

### Cleanup

```sh
python fit/cleanup.py            # what would be deleted, and what stays
python fit/cleanup.py --yes      # delete it
```

It deletes the sessions, deployments and packages left on the platform, starting from the ids
the stages recorded in `fit/out/`:
- **Stage 6's delivery:** its outputs are already in `fit/out/delivery/`.
- **Stage 8's:** if `fit/serve.py` was killed before it could clean up.
- **Stage 9's:** the library runs, and the app's if its bridge was killed the same way.

For each package it lists the deployments and their sessions, so ones a stage never recorded
are found too. Sessions go first, then deployments, then packages, since each holds the next.
A serving deployment holds a serving worker until it is stopped.

**What stays:**
- the project and its copy of `osm`;
- the promoted blueprints (Stage 5's and the embeddings one);
- the optimizations and the eval.

After a cleanup, `fit/deliver.py --resume` can't collect again.

To see whether any serving deployment of yours is still up, holding a worker:

```sh
set -a; source .env; set +a
curl -s "${ATAI_API_ENDPOINT%/api}/api/agents/deployments?status=ready&limit=100" -H "Authorization: Bearer $ATAI_API_KEY" \
  | jq -c '.data[] | select(.kind=="serving") | {id, package_id, project_id, created_at}'
```

## Results

Validation is the 36-run search subset; test and delivery are pooled over every window of
every run. Macro-F1, then F1 per state:

| | macro-F1 | FLB | LLB | LOCA | LR | MD | RI | RW | SGTR | SLBIC | SLBOC |
|---|---|---|---|---|---|---|---|---|---|---|---|
| validation (k 15) | 0.795 | 0.85 | 1.00 | 0.96 | 0.77 | 0.67 | 0.68 | 0.62 | 0.93 | 0.75 | 0.73 |
| **test** (once) | **0.756** | 0.75 | 0.92 | 0.95 | 0.66 | 0.67 | 0.59 | 0.62 | 0.88 | 0.79 | 0.71 |
| **delivery** | **0.787** | 0.85 | 0.94 | 0.99 | 0.73 | 0.68 | 0.63 | 0.57 | 0.93 | 0.83 | 0.72 |

- **Setting:** window 16 rows (160 s), step 16, k 15, cosine, uniform weights. k 5 scored
  0.773 and k 31 0.770 on validation.
- **Delivery:** 121 runs, 1,318 windows, none invalid.
- **Where it misses:** the reactivity accidents. Rod insertion, rod withdrawal and moderator
  dilution all start as a power change with little else moving, and are confused with each
  other and with load rejection.
- **Every window counts, including the first.** The first window of a run often comes before
  the plant has visibly moved, so a per-run "final call" would score higher than these numbers.

## Caveats

- **Simulated data.** It's one simulator's model of one PWR design. Real plant data will have
  noise, sensor faults and operator actions that PCTRAN doesn't.
- **No normal operation.** The agent always names an accident. Telling "something is wrong"
  from normal would need an AD agent on real normal-operation data.
- **Test vs delivery** are both other severities of the same accidents on the same plant, so
  neither is a "new plant" number.
- **The SG side is a rule, not the model.** It needs the run's first row, which a live system
  has only if it knows when the accident started (a trip or an alarm would mark it).

## Repo layout

| path | what it is |
|---|---|
| `requirements.txt`, `.env.example` | setup: a Python environment; the key and endpoint |
| `prep/download.py` | Stage 0: a sparse clone of NPPAD at a fixed commit |
| `prep/convert.py`, `prep/prepare.py` | Stage 1: runs → recordings with roles; an exact 10 s grid |
| `prep/check_states.py`, `prep/check_sg_side.py` | Stage 1: separability; the SG A / B side rule |
| `prep/check_severity.py`, `prep/rank_channels.py` | how the 30-minute cap, the merges and the 12 channels were chosen |
| `prep/build_roles.py`, `prep/preflight_roles.py`, `prep/osm_common.py` | Stages 2 and 3 |
| `fit/atai_api.py`, `fit/common.py`, `fit/background.py` | platform helpers on the official python client, the manifest, `--background` |
| `fit/optimize.py` | Stage 4 |
| `fit/test.py` | Stage 5: promote, then test once |
| `fit/deliver.py` | Stage 6 |
| `fit/score_delivery.py` | Stage 7 |
| `fit/serve.py` | Stage 8 |
| `fit/library_embeddings.py`, `app-serving/` | Stage 9: the embeddings blueprint and the library view; the live app ([README](app-serving/README.md)) |
| `fit/cleanup.py` | delete the sessions, deployments and packages Stages 6, 8 and 9 left on the platform |
| `data/roles/` | Stage 2's output: the role files Stages 3–9 read, and the held-back delivery labels |
| `data/reports/` | the checks behind every choice: separability, severity, channel ranking, the SG rule, preflight |
| `data/LICENSE-NPPAD.txt` | NPPAD's licence, for the data in `data/` |
| `docs/` | the app's screenshots |

`data/raw/`, `data/recordings/`, `data/prepared/` and `fit/out/` are rebuilt by the stages and not
committed.

## Licence

The code is under the [Apache License 2.0](LICENSE). The NPPAD data, and the files derived from it
in `data/`, stay under NPPAD's MIT licence: see [Data attribution](#data-attribution).

## Data attribution

NPPAD: *An open time-series simulated dataset covering various accidents for nuclear power
plants*, Scientific Data (2022),
[doi:10.1038/s41597-022-01879-1](https://doi.org/10.1038/s41597-022-01879-1).
Data from [thu-inet/NuclearPowerPlantAccidentData](https://github.com/thu-inet/NuclearPowerPlantAccidentData),
MIT licence, copyright (c) 2022 qiben-jy: see [`data/LICENSE-NPPAD.txt`](data/LICENSE-NPPAD.txt).

The role files in `data/roles/` are derived from NPPAD's runs and stay under that licence. They
are cut to the first 30 minutes, reduced to 12 channels, relabelled with the two merges,
put onto a timestamp grid, and z-scored. The code is under the repo's
[Apache License 2.0](LICENSE).
