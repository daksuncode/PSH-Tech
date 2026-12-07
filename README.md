# PSH-Tech

A map of Peak Sun Hours (PSH) across Indonesia, by regency/city and district, for planning
rooftop solar (PLTS atap).

PSH is daily solar irradiation divided by 1 kW/m², so 4.8 kWh/m²/day equals 4.8 PSH.
System output follows from it: `PSH × kWp × performance ratio`.

## Features

- PSH map by regency/city (kabupaten/kota) or district (kecamatan), land only, as an annual
  average or per month.
- Two data sources, NASA POWER and Global Solar Atlas, plus a difference mode (GSA − NASA).
- Region panel with both sources' values and a 12-month chart.
- Solar calculator: monthly output from a given kWp, or the kWp needed for a monthly kWh usage.
- AI features, shown only when the backend has an API key:
  - a consultation assistant that looks up region data and computes kWp, cost and payback with
    the calculator in code, not model guesses;
  - an explanation of one region's numbers;
  - reading kWh usage from a photo of a PLN electricity bill to fill in the calculator.

## Data sources

| Data | Source | Resolution | License |
|---|---|---|---|
| Irradiation | [NASA POWER](https://power.larc.nasa.gov) `ALLSKY_SFC_SW_DWN`, long-term average | 1° (~110 km) | public |
| Irradiation | [Global Solar Atlas 2.0](https://globalsolaratlas.info) (World Bank/ESMAP, © Solargis): GHI and PVOUT | ~280 m (GHI), ~1 km (PVOUT) | CC BY 4.0 |
| Boundaries | BPS via [OCHA HDX COD-AB](https://data.humdata.org/dataset/cod-ab-idn), [geoBoundaries](https://www.geoboundaries.org) gbHumanitarian copy: 34 provinces, 522 regencies/cities, 7,069 districts | | CC BY 3.0 IGO |
| Basemap | [OpenFreeMap](https://openfreemap.org) (© OpenStreetMap) | | ODbL |

Notes:

- GSA publishes monthly values only for PVOUT, so monthly GSA PSH is estimated as
  annual GHI × (that month's PVOUT ÷ annual PVOUT).
- The 1° NASA grid is too coarse to tell neighbouring districts apart. Use GSA mode for that.
- Some very small islands (e.g. Kepulauan Seribu) fall outside the GSA raster.
- BMKG is not used: its public API only has 3-day weather forecasts, no irradiation. BMKG
  station sunshine records are useful for validation, not for the map.

## Stack

React + Vite (TypeScript) and MapLibre GL JS on the frontend. One Cloudflare Worker serves the
static build and the `/api/*` routes (Hono; Claude, GPT, Gemini or DeepSeek). Per-request metrics go to Workers
Analytics Engine and are monitored in Grafana (`monitoring/`).

## Running locally

Requires Node 20.19 or newer.

```bash
npm install
npm run dev        # http://localhost:5173, without AI features
```

Region data is committed in `public/data/`, so nothing needs to be downloaded.

With the AI backend:

```bash
cp .dev.vars.example .dev.vars   # set the API key for your AI_MODEL
npm run dev:api                  # build + Worker at http://localhost:8787
npm run dev                      # in another terminal; /api is proxied to :8787
```

`npm test` runs the Worker unit tests, `npm run typecheck` checks both frontend and Worker.

## API

| Endpoint | Purpose |
|---|---|
| `POST /api/chat` | Consultation assistant (SSE). Tools: `cari_wilayah` for PSH data, `hitung_plts` for the calculator. |
| `POST /api/explain` | Explanation of one region (SSE). |
| `POST /api/bill` | PLN bill or token receipt photo → JSON. Photos are not stored. |
| `GET /api/health` | Worker status and whether the API key is set. |

- The model is set with `AI_MODEL` in `wrangler.jsonc` (default `claude-opus-5-5`). Its prefix
  picks the provider, and only that provider's key is needed:

  | `AI_MODEL` | Provider | Secret |
  |---|---|---|
  | `claude-…` | Anthropic, with server-side fallback | `ANTHROPIC_API_KEY` |
  | `gpt-…`, `o…` | OpenAI | `OPENAI_API_KEY` |
  | `gemini-…` | Google Gemini (OpenAI-compatible endpoint) | `GEMINI_API_KEY` |
  | `deepseek-…` | DeepSeek | `DEEPSEEK_API_KEY` |

  DeepSeek has no image input, so bill reading is off with a DeepSeek model. Cost estimates in
  Grafana only cover Claude models.
- Input is validated with Zod. Rate limit is 10 requests per minute per IP per endpoint, and
  conversation length and image size are capped.
- A chat question usually calls the model 1–3 times, at most 6. Watch cost in Grafana and set a
  spend limit with your provider. For public use, use Workers Paid because of the free plan's
  CPU time limit.

## Updating the data

```bash
npm run data:fetch     # NASA POWER grid -> data/psh-grid.json
npm run data:gsa       # GSA rasters for Indonesia (~330 MB) -> .cache/gsa/, not committed
npm run data:regions   # boundaries + average PSH -> public/data/*.topo.json
```

`data:regions` simplifies the boundaries, computes each region's NASA value by bilinear
interpolation of the grid at sample points inside the polygon, and its GSA value as the mean of
pixels inside the polygon. If `data:gsa` was skipped, only NASA values are written. Commit the
output so the Cloudflare build doesn't need to download anything.

## Deploying to Cloudflare

From GitHub: in the Cloudflare dashboard, Workers & Pages → Create → Import a repository, then
set the build command to `npm run build` and the deploy command to `npx wrangler deploy`. Every
push to the production branch deploys to `psh-tech.<account>.workers.dev`.

From your machine:

```bash
npx wrangler login
npm run deploy
```

After the first deploy, set the API key once:

```bash
npx wrangler secret put ANTHROPIC_API_KEY   # or OPENAI_, GEMINI_, DEEPSEEK_API_KEY
```

Grafana runs separately with docker compose, see [`monitoring/README.md`](monitoring/README.md).

## Layout

```
src/components/       UI: PshExplorer (main state), PshMap, MonthlyChart, Calculator, AiChat, ExplainCard
src/lib/              region data types and loader, AI API client
shared/               types and formulas used by both frontend and Worker
worker/src/           Worker: routes (chat, explain, bill), tools, prompts, metrics
worker/test/          unit tests (vitest)
scripts/              NASA POWER and GSA downloaders, region data builder
data/psh-grid.json    NASA POWER grid, build input
public/data/          region TopoJSON and region index for the AI backend
monitoring/           Grafana + dashboard
```

## Roadmap

- Search by district/regency name
- Validation against BMKG station sunshine data

## License

MIT
