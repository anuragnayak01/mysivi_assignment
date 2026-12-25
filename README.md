# MySivi Ad Library Teardown

An n8n workflow that scrapes the Facebook Ad Library (Apify), has Gemini watch each video ad and extract its **hook, body and CTA**, and picks the **best ad** from market evidence first, with the LLM's opinion only as a tie-breaker.

**Survival first, craft second.** The Ad Library exposes no spend, CTR or ROAS for commercial ads, so a rubric score from an LLM is just an opinion. The only public signal that an ad works is that its advertiser keeps paying for it. That signal is computed in code; Gemini does what it is good at: watching video and structuring what it sees.

## Pipeline

```
Manual trigger → Config → Apify scrape → De-duplicate + evidence score
   → loop: Gemini watches each unique video (hook / body / CTA, fixed schema)
   → blind craft ranking of the top 3 → reconcile → HTML report
```

| Step | What happens |
|---|---|
| De-duplicate | Ads reusing the same media file collapse into one creative family (analysed once, counted as a signal) |
| Evidence score | `0.45` longevity + `0.25` Ad Library impressions position + `0.20` versions (log) + `0.10` still active. Code only, no LLM |
| Extraction | Gemini receives the video itself and answers in an enum-constrained JSON schema, so ads are comparable |
| Craft ranking | Separate Gemini call on the top 3, never shown run-time data |
| Reconcile | Evidence leader wins; craft breaks near-ties (score gap < 0.05) and the report flags disagreement |

Limit: "best" means most likely to be a winner, not proven.

## Repo layout

```
workflow/   n8n workflow JSON, the Code-node sources (code/), build script, offline tests
docker/     entrypoint that seeds credentials + imports the workflow on every start
Dockerfile  official n8n image + the workflow
render.yaml Render Blueprint (n8n on a free web service)
report/     make_pdf.py: turns the n8n run output into the submission PDF
site/       static page for Vercel (explains the method, embeds the latest report)
```

## Option A: run it in your own n8n (simplest, recommended for the demo)

1. n8n → **Workflows → Import from File** → `workflow/mysivi_ad_library_teardown.n8n.json`
2. Create two **Header Auth** credentials and select them on the HTTP nodes:
   - `Apify Bearer`: name `Authorization`, value `Bearer <your Apify token>`
   - `Gemini API Key`: name `x-goog-api-key`, value `<your Gemini key>`
3. Open **Config**, check the Ad Library URL, then **Execute workflow**.
4. Output: JSON ranking, plus an HTML report on the `data` binary field of the last node. Open it and print to PDF.

## Option B: deploy on Render (free)

1. Push this repo to GitHub.
2. Render → **New → Blueprint** → select the repo. Fill in `APIFY_TOKEN` and `GEMINI_API_KEY` when prompted.
3. Open the service URL, create the n8n owner account, open the **MySivi Ad Library Teardown** workflow, click **Execute workflow**.

Free-tier behaviour to know about:
- The free instance (512 MB RAM, 0.1 CPU) **spins down after 15 minutes without traffic** and takes about a minute to wake.
- Its filesystem is **ephemeral**, so n8n's database is wiped on every spin-down. That is why `docker/entrypoint.sh` re-creates the two credentials from your env vars and re-imports the workflow on each start. You will have to **re-create the owner account** after each cold start.
- Keep the n8n tab open during a run (about 3 minutes for 8 videos with the default pauses), and **download the report before the service sleeps**.
- It is a demo setup. For anything persistent, use a paid instance with a disk or a Postgres database.

## Option C: deploy the site on Vercel

Vercel hosts static files and short-lived functions, so it **cannot run n8n**. It hosts the explainer page in `site/`.

1. Vercel → **Add New → Project** → import the GitHub repo.
2. Framework Preset **Other**, root directory = repo root (`vercel.json` already points the output at `site/`).
3. After a run, save the HTML report as `site/report.html`, commit, and the page embeds it under "Latest run".

## Things to verify on your first run

- **Apify input fields.** The scrape node sends `startUrls`, `resultsLimit` and `activeStatus` to `apify~facebook-ads-scraper`. Confirm them against the actor's Input tab. Output field names are handled tolerantly, input names are not.
- **Impressions ordering.** The impressions-position signal assumes the scraper returns ads in your URL's sort order. If the first run looks shuffled, set `useRankSignal` to `false` in Config.
- **Gemini model and quota.** Config defaults to the `gemini-flash-latest` alias. Pin a specific model for a demo, and check your free-tier request limit in Google AI Studio. A default run makes about 9 Gemini requests.
- **Videos over about 18 MB** fall back to text-only analysis and are marked low confidence.

## Make the submission PDF

After a run, open the last node (**Reconcile and Build Report**) in n8n, copy its output JSON into `run.json`, then:

```bash
pip install reportlab
python report/make_pdf.py run.json --out MySivi_Ad_Teardown.pdf --repo https://github.com/<you>/<repo>
python report/make_pdf.py --template --out layout_preview.pdf   # placeholder layout, watermarked
```

The default font covers Latin text. If the ads contain other scripts, pass `--font path/to/font.ttf`.

## Tests

The Code-node logic is covered by an offline test (synthetic data only):

```bash
node workflow/test_logic.js
```

Rebuild the workflow JSON after editing a file in `workflow/code/`:

```bash
python3 workflow/build.py
```

## License

MIT
