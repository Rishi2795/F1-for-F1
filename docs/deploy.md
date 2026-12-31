# Deploying

**Vercel serves everything: the site and its data.** `frontend/vercel.json` runs `npm run build:site`, which builds the site
and copies `backend/data/published` next to it (`dist/data`). The pages read those files directly
(`frontend/src/lib/datafile.ts`), so there is no server to wake, protect or pay for.

* **Vercel settings**: Root Directory `frontend`, and "Include source files outside of the Root Directory in the Build Step"
  on (the default). `VITE_API_URL` is no longer used on Vercel and can be deleted.
* **New data** is a commit to `main` by the refresh job; Vercel deploys it like any other commit.
* **If the data is missing, the build fails** and the version that is live stays live.
* **Check it**: `python scripts/check_site.py https://f1-for-f1.vercel.app` and
  `python scripts/check_freshness.py https://f1-for-f1.vercel.app`. `monitor.yml` runs both every four hours.
* **Another host** (Cloudflare Pages, for example): run `npm run build:site` in `frontend`, publish `dist`, send unknown
  addresses except `/data/` and `/assets/` to `index.html`, and copy the headers from `vercel.json`.
* **Protection**: the data is public and read-only. Vercel's network handles HTTPS, caching and floods of requests.

The API below still works and is what the browser tests use, but the live site does not need it. Keep it only if you want to
offer the data to other programs.

## 1. Optional: the API on Render

Two ways; both end in the same settings.

**A. Keep your existing service (URL stays `https://f1-for-f1.onrender.com`)** → Dashboard → the service → Settings:

| Setting | Value |
|---|---|
| Root Directory | `backend` |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `uvicorn app.main:app --host 0.0.0.0 --port $PORT` |
| Health Check Path | `/health` |
| Auto-Deploy | After CI checks pass (or On commit) |

Environment (Settings → Environment):

| Variable | Value | Why |
|---|---|---|
| `PYTHON_VERSION` | `3.12.10` | Render ignores `runtime.txt`; the full version is required. Tested locally on 3.12.10 |
| `APP_ENV` | leave unset | On Render the API is in production mode by itself: `/docs` off, HSTS on |
| `ALLOWED_ORIGINS` | leave unset, or your domains | Defaults to `https://f1-for-f1.vercel.app` in production. Set it (comma-separated) when you add a custom domain |
| `TRUST_PROXY` | leave unset | On by default on Render, where visitors are told apart by the address Cloudflare reports |
| `RATE_LIMIT_PER_MINUTE` | `240` | Per visitor and minute. A replay counts as 10, laps and telemetry as 3; `0` disables |
| `LOG_LEVEL` | `INFO` | JSON logs to stdout |
| `LOG_IP_SALT` | any random string | Optional: stable hashed client ids across restarts |

Delete `MONGO_URI_NEW`. Then **Manual Deploy → Clear build cache & deploy**.

**B. New service from `render.yaml`** (New → Blueprint). Creates `f1-for-f1-api`; then point Vercel at its URL.

The published data (`backend/data/published`, ~3.6 MB) is committed, so a deploy carries the data
with it. Updating data = run the pipeline, commit, merge.

## 2. Optional: a site that uses the API

Build with `npm run build` instead of `build:site`, add the API's address to `connect-src` in `vercel.json`, and set `VITE_API_URL` to your API URL, e.g. `https://f1-for-f1.onrender.com` (with or without `/api`;
the API answers both), then redeploy. `frontend/vercel.json` adds security headers and an
**enforced** content security policy. It names the API's address: change `connect-src` there if the API moves. The browser
tests run under the same policy, so a page that breaks it fails before it is deployed. Photographs may only come from the hosts
listed in `img-src`: add a host there when you add a picture from a new site.

**Order matters:** deploy and verify the API *first*, then the frontend. The new frontend needs the
new API's data format; the old API makes race pages show "This page hit an error".

## 3. Prove it works

```bash
pip install certifi        # only if Python complains about certificates (common on macOS)
python scripts/check_deploy.py https://f1-for-f1.onrender.com \
    --origin https://f1-for-f1.vercel.app --expect-season 2026
```

It checks the new code is live, the data is published, the data format, caching (ETag/304), clean
errors (no stack traces), security headers, `/docs` disabled, and CORS (your site allowed,
strangers refused). Exit code 0 = all pass. The first request may take 30–60 s on the free tier
(Render sleeps when idle).

You can also run it from GitHub: **Actions → Check deployment → Run workflow**.

## 4. Free-tier behaviour to expect

- The service sleeps after ~15 min idle; the next request wakes it (cold start, tens of seconds).
  The frontend retries once, but the first visit after a quiet period is slow. Phase 1 (static
  files on a CDN) removes this.
- 512 MB RAM: the API uses ~55 MB.

## 5. Railway (or any other host also watching this repo)

If another service (e.g. a Railway project) is connected to the repo it will rebuild on every push to
`main` and report a failed deployment on commits. Disconnect it there, or in GitHub → Settings →
Integrations. The pinned `backend/.python-version` also lets such a host install a current Python.

## Refreshing data

One command does everything, in the right order (about 40 seconds with cached data):

```bash
python -m venv .venv && . .venv/bin/activate
pip install -r pipeline/requirements.txt
cd pipeline
python -m f1data refresh                     # results, qualifying/sprints, derived stats, ratings, forecasts, gates
```

It exits non-zero if any gate fails, so a bad refresh is never published. The pieces, if you want them separately:

```bash
python -m f1data ingest --seasons 2026       # results, laps, tyres, standings (cached; add --skip-sync to stay offline)
python -m f1data enrich                      # qualifying and sprint results (needs the network)
python -m f1data derive                      # worth-watching scores, teammate duels, circuit profiles (offline)
python -m f1data ratings                     # driver and car ratings
python -m f1data predict                     # race and championship forecasts, model card
python -m f1data validate                    # data-quality gate
python -m f1data verify-audit                # audit log hash chain
```

### Automatic refresh

`.github/workflows/refresh-data.yml` runs `refresh` every 20 minutes on race days (Sunday 05:00 UTC to Monday 04:00 UTC),
every three hours on Fridays and Saturdays, once a day at 06:30 UTC, and on demand from the Actions tab. Nothing needs a
secret or a person:

1. **build** (can only read the repository) refreshes the data, runs every data gate, and opens every page of the site on it.
2. **publish** commits the data to `main` and starts CI. Vercel deploys the commit. Headlines on their own are published
   at most every six hours, so a race Sunday does not cause a deploy every 20 minutes.
3. **alert** opens a GitHub issue if anything failed, and closes it when a later run works.

`.github/workflows/monitor.yml` looks at the live site every four hours: is a result missing two days after a race, are the
headlines old, are HTTPS and the security headers right. It opens and closes issues the same way. GitHub e-mails you
about issues if you **watch** the repository.

If you protect `main`, let GitHub Actions bypass the rule, or the publish step is refused (and you get an issue). GitHub
switches scheduled workflows off after 60 days without any commit in a public repository.

`python -m f1data telemetry --seasons 2023-2026` backfills fastest-lap telemetry (resumable, newest first; about a
minute and a half a race because OpenF1 rate-limits). The scheduled refresh only fetches the 3 newest races that lack it.

`python -m f1data replay --limit 2` builds the real-position replay (every car, once a second, with sensors) for the newest
races only: about 8 minutes a race, 2.7 MB (about 780 KB compressed). It needs OpenF1 to have published the race; until then
the site keeps its timing-only replay and the next scheduled run tries again. Older races are never backfilled. The same step fetches each race's race-control messages (`incidents/`), which explain
collisions, penalties and safety cars. To fill a whole season by hand: `python -m f1data replay --seasons 2026 --limit 30`
(resumable; about 20 to 25 minutes a race while OpenF1 rate-limits). `python scripts/verify_events.py 2026` cross-checks
results, pit stops and retirements.

### How the models are trained

Both models (driver and car ratings, race and championship forecasts) are fitted from the published race files on every
refresh, so there is no separate training environment and nothing to keep in sync. Everything is seeded, so the same
data gives the same numbers. `backend/data/published/predictions/model.json` is the trained model's record: the
weights, the settings chosen on 2021 to 2023, the fingerprint of the data it was trained on (`training.data_hash`), and
its accuracy on seasons it never saw. To retrain, run `python -m f1data predict`. See `docs/forecasting.md`.

Sources (all free, no login): Jolpica-F1, TracingInsights, OpenF1. Needs `git`.
Every run appends tamper-evident entries to `audit/`.

## How the API is protected

| Risk | What stops it |
|---|---|
| Changing data | There is nothing to change: the API only answers GET and HEAD, from files, with no database, login or secret |
| Flooding | A per-visitor limit that cannot be dodged with a made-up address, heavier files costing more, files compressed once |
| Other websites using it from a browser | CORS allows only your site, and responses refuse to be embedded elsewhere |
| Eavesdropping | HTTPS only (Render and Vercel redirect), with HSTS |
| Leaking internals | One error format without details, `/docs` off, secrets redacted from logs, addresses stored only as salted hashes |

The data itself is public: anyone can read it with a script, as with any site that needs no login. CORS is a browser rule,
not a lock. The limiter lives in one process and does not stop a large distributed attack; Render's and Vercel's networks do
the first line of that.
