# NPPAD Monitor: the tested model, served, on a reactor in an accident

A browser workbench that replays the delivery runs, accidents the model never saw a run
of, in plant time. For each 160 s window it shows the accident a **serving session**
on the Archetype AI platform calls: one of the ten states, from feedwater line break to
steam generator tube rupture. This is Stage 8 (`fit/serve.py`) made visible: the same
promoted model and the same queries, one window at a time, as the plant data arrives.

> The app holds a serving deployment while it runs and deletes it when it stops
> ([Stop and clean up](#stop-and-clean-up)).

![Mid-run: the agent calls LOCA at window 6 of 11; the truth is hidden](../docs/app-mid-run.png)

| the embedding space, with this run's trail | the run ended: the truth revealed |
|---|---|
| ![Embedding space](../docs/app-embedding.png) | ![End of run](../docs/app-end-of-run.png) |

- **Input:** the twelve control-room channels the agent is given, in their own units, grouped
  by plant unit. Each shows its trace since the accident started and its change in the library's
  standard deviations. A two-loop PWR diagram tints each unit by how far its instruments have
  moved.
- **Output:** the agent's call, the ten probabilities and a timeline of the run's calls. There
  is also the embedding space and a log of state changes.
- **The truth is hidden until the run ends**, as a crew in the control room wouldn't know it.
  When a run ends, or when you press Reveal, the page shows what the accident was and how many
  windows the agent called right. It never colours a call by the truth.
- **Which steam generator** is shown alongside an SGTR call. The model has a single
  `SGTR` state, and a rule names the side: the ruptured generator's narrow-range level rises
  more than the other's since the accident started. That rule was right on all 84 held-out SG
  runs from minute 2 (`data/reports/sg_side_rule.txt`). It is a rule, not the model, and the
  page says so.

## Architecture

```
  data/roles/delivery/<run>.csv
                 │
                 ▼
        ┌──────────────────┐  nppad/sensors   ┌───────────┐  nppad/sensors  ┌────────────────┐  POST /query  ┌───────────────┐
        │ replayer (node)  │ ───────────────► │ mosquitto │ ──────────────► │ serving bridge │ ────────────► │ serving agent │
        │ a 16-row window  │ ◄─────────────── │ tcp :1893 │ ◄────────────── │ (node)         │ ◄──────────── │ the platform  │
        │ (160 s of plant) │  nppad/control   │ ws  :9011 │  nppad/results  │ holds the key  │               └───────────────┘
        └──────────────────┘  nppad/results   └───────────┘  nppad/agent    └────────────────┘
                  │ nppad/raw · status · history     ▲   │
                  └──────────────────────────────────┘   │ WebSockets
                                                         ▼
                                               web app (this page, :5183)
```

- **The replayer** (`scripts/replayer.js`) plays the 121 delivery runs in a fixed shuffled
  order (`RUN 001` … `RUN 121`, seed 20261211), so a run's name doesn't give the accident
  away.
  - **Windows:** one window at a time, 16 rows z-scored as the model was fitted, sent to
    `nppad/sensors`. The same rows go to `nppad/raw` in engineering units, for the page.
  - **Pace:** a window every 160 s divided by the speed. It never runs more than a few windows
    ahead of the agent's answers, and sends none while the bridge has no running session.
  - **End of a run:** the replay stops and waits for Next run.
  - **Catching up:** a page that opens mid-run sends `sync` and gets the run so far on
    `nppad/history`.
- **The serving bridge** (`scripts/serving-bridge.js`) is the only process that talks to the
  platform, with the key from the repo's `.env`; the browser never sees it.
  - **Start:** it packages the embeddings blueprint (see [The embedding space](#the-embedding-space)),
    deploys it as `serving` and opens a session.
  - **Queries:** each query carries 1 to 8 whole consecutive windows (Settings → Windows per
    query). Each record goes back to `nppad/results` with its run, window index and timestamps.
  - **Status:** `nppad/agent` (retained) says what it is doing: starting, running, waiting for
    a free worker, replacing an ended session, or stopped.
  - **No embeddings blueprint:** it serves the promoted blueprint instead and says so. The app
    works, but the embedding trail stays empty.
- **The page** subscribes to the broker over WebSockets; there is no backend.

**The served agent is the batch model.** On a full delivery run, every served state and
probability was identical to Stage 6's batch output for the same windows. Answers took
about 200 ms a window on production.

## The embedding space

The Embedding tab draws the library the model compares each window with: 2,000 windows,
200 a state (window 16, step 16), projected onto two directions of their Omega embeddings.
- **Library:** a dot per window and a density per state.
- **Trail:** the current run, each point in the state the agent called.
- **How it was computed:** the model is a registry artifact with no download route, so the
  library's embeddings were recomputed on the platform.
- **Shipped files:** `static/library-view.{json,bin}` (about 135 KB), from the promoted model
  (k 15, cosine) on production, 2026-12-12. Without them the tab says so and the rest of the app
  works.

To recompute it, for instance after promoting another model:

```sh
python fit/library_embeddings.py      # from the repo root
```

1. **Embeddings blueprint:** registers the promoted blueprint's document, with
   `output_embeddings: true`, as a custom blueprint in the project (`<promoted key>-embeddings`).
   It keeps the promoted blueprint's fitted kNN.
2. **Library runs:** packages it and runs one batch session per library file.
3. **Resuming:** the ids go in `fit/out/library_state.json`, so a rerun resumes.
4. **Cleanup:** `python fit/cleanup.py --yes` deletes the sessions, deployment and package. The
   blueprint stays.

The two directions are the ones that best separate the ten states. Each embedding is scaled
to unit length (the model compares by cosine), reduced to 50 dimensions with PCA, then to 2
with linear discriminant analysis. 72% of library windows sit nearest their own state's
centre. `--view` redraws the view from the saved outputs in `fit/out/library_embeddings/`,
with no platform calls.

It is a cross-section, not the model: the kNN compares all 9,216 dimensions (12 channels ×
768), and only two directions are drawn. A window can sit in one state's cloud here and still
be called another.

## Run it

Needs:
- Stage 5 run (`fit/out/test_state.json`);
- the role files in `data/roles/`;
- Node 20+;
- mosquitto (`brew install mosquitto`).

```sh
cd app-serving
npm install
npm run dev                  # broker, bridge, replayer and the page: http://localhost:5183
```

If your shell exports another deployment's `ATAI_API_KEY` or `ATAI_API_ENDPOINT`, start it with
`env -u ATAI_API_KEY -u ATAI_API_ENDPOINT npm run dev`. The agent takes a minute or so to start;
the badge in the menubar turns to `platform · serving` once it runs. The replay starts on its own.

- **Run:** the selector in the Input panel, or Next run. `RUN=12` in `app-serving/.env` starts on
  `RUN 012`.
- **Speed** (Settings): 40×, 80× (default), 160× or 320× plant time, or Max, as fast as the agent
  answers. At 80× a 160 s window comes every 2 s, and a 30-minute run takes about 22 s.
- **Windows per query** (Settings): 1 is live, as a plant computer would ask every 160 s.
  Larger values wait for that many windows before asking, but cost less per window.

## Stop and clean up

**To stop it:** Ctrl-C in the `npm run dev` terminal, or `npm run stop` from another. The bridge
cancels its session, stops its deployment, and deletes both and its package.
`npm run stop` waits for that and checks the ports are free.

**Check nothing is left:**

```sh
ls ../fit/out/app_serving_state.json      # gone once the bridge cleaned up
```

If it is still there, the bridge couldn't finish (after a `kill -9`, say). Run
`python fit/cleanup.py --yes` from the repo to delete what it lists. Until then a serving
deployment holds a worker, and the bridge refuses to start while the file is there.

## Ports

|          | MQTT TCP | MQTT WS | Web  |
| -------- | -------- | ------- | ---- |
| this app | 1893     | 9011    | 5183 |

These come after the LARCO serving app's ports (`mosquitto/mosquitto.conf` has the table), so
the two can run side by side.

## Layout

| path                                                     | what it is                                                                           |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `scripts/serving-bridge.js`                              | the bridge: the package, the serving deployment and session, queries and cleanup     |
| `scripts/replayer.js`                                    | the replay: run order, windows, pace, the truth at the end, history for a new page   |
| `scripts/common.js`                                      | the repo path, the broker, the two `.env` files                                      |
| `scripts/run-broker.sh`, `scripts/stop.sh`, `mosquitto/` | the broker; stop everything and check the ports                                      |
| `src/lib/api/nppad.svelte.js`                            | the page's MQTT store                                                                |
| `src/lib/states.js`                                      | the ten states, the channels and plant units, the SG side rule                       |
| `src/lib/components/ui/custom/`                          | the panels: plant, instruments, diagnosis, probabilities, timeline, embedding, log   |
| `src/lib/components/ui/patterns/pane/`                   | the workbench pane                                                                   |
| `CLAUDE.md`, `ds-manifest.json`, `components.json`       | the design system's agent config and component catalogue (`@archetypeai/ds-cli`)     |

Built on the Archetype AI design system (`@archetypeai/ds-ui-svelte-console` and `-labs` 0.19),
with Geist in place of the licensed brand faces. It departs from the installed `CLAUDE.md` in
two ways:
- the API key stays with the bridge rather than being pasted into the page, so the browser never
  holds it;
- the theme's own `@import 'tailwindcss'` is the only Tailwind entry (two entries drop the DS base
  typography in dev).

## Licence and data

The code is under the repo's [Apache License 2.0](../LICENSE). NPPAD is MIT-licensed: see the
repo README's [Data attribution](../README.md#data-attribution).
