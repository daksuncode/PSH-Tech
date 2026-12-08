# PSH-Tech

A map of Peak Sun Hours (PSH) across Indonesia, by regency/city and district, for planning
rooftop solar (PLTS atap).

PSH is daily solar irradiation divided by 1 kW/m², so 4.8 kWh/m²/day equals 4.8 PSH.
System output follows from it: `PSH × kWp × performance ratio`.

## Features

- English (default) or Indonesian, switched with EN/ID in the panel header. AI answers and API
  error messages follow the chosen language (sent as `Accept-Language`).
- PSH map by regency/city (land only), as an annual average or per month. Click a regency/city
  to list its districts in the side panel; picking a district zooms the map to it.
- Floating card at the bottom left: data source (NASA POWER, Global Solar Atlas, or the
  difference GSA − NASA), period, colour scale and a switch to turn map colours off.
- PV system type below the location: residential (PLN tariff R-1), commercial (B-2) or
  ground-mounted large scale (I-3). It sets the calculator defaults (tariff, cost per kWp,
  example bill, daytime-use share, roof/land area per panel, panel cooling).
- Region panel tabs:
  - **Ringkasan**: both sources' values and a 12-month chart;
  - **Tren**: the last 7 days of PSH from the Himawari-9 satellite, the last 12 months
    (NASA POWER daily) and the next 12 months (ECMWF SEAS5 seasonal forecast), with an
    optional AI analysis;
  - **Penjelasan**: an AI explanation of the region's numbers;
  - **Kalkulator**: monthly PLN bill and 25-year spend with and without solar, install cost and
    payback, using `hitungPlts` in `shared/solar.ts` (the same calculator the AI uses). Only
    daytime use can be replaced, since exports no longer reduce the bill (Permen ESDM 2/2024).
    Also a 3-day output forecast from tilted-panel irradiance, air temperature and wind, with
    hourly panel temperature correction (Faiman model, −0.4%/°C).
- Draw a roof or plot of land on the map (click its corners, with edge lengths in metres); the
  panel shows its area, how many panels fit and the kWp, which can be used in the calculator.
- Technical report for engineers: printing (Save as PDF) opens every section and adds
  "Detail teknis" blocks with sources, resolution, formulas, constants and assumptions.
- AI features, shown only when the backend has an API key:
  - a consultation assistant that looks up region data and computes kWp, cost and payback with
    the calculator in code, not model guesses;
  - an explanation of one region's numbers, and an analysis of its 12-month trend;
  - reading kWh usage from a photo of a PLN electricity bill to fill in the calculator.

## Data sources

| Data | Source | Resolution | License |
|---|---|---|---|
| Irradiation | [NASA POWER](https://power.larc.nasa.gov) `ALLSKY_SFC_SW_DWN`, long-term average | 1° (~110 km) | public |
| Irradiation | [Global Solar Atlas 2.0](https://globalsolaratlas.info) (World Bank/ESMAP, © Solargis): GHI and PVOUT | ~280 m (GHI), ~1 km (PVOUT) | CC BY 4.0 |
| Boundaries | BPS via [OCHA HDX COD-AB](https://data.humdata.org/dataset/cod-ab-idn), [geoBoundaries](https://www.geoboundaries.org) gbHumanitarian copy: 34 provinces, 522 regencies/cities, 7,069 districts | | CC BY 3.0 IGO |
| Recent and forecast | [Open-Meteo](https://open-meteo.com): Satellite Radiation (Himawari-9, JMA/JAXA), Forecast, Seasonal (ECMWF SEAS5), fetched from the browser | ~5 km (satellite) | CC BY 4.0; free API is non-commercial only |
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
| `POST /api/outlook` | Analysis of a region's 12-month trend (SSE). |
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
  | `@cf/…`, e.g. `@cf/deepseek-ai/deepseek-v4.1-flash-1017` (production) | Workers AI (`AI` binding) | none |
  | `vendor/model`, e.g. `deepseek/deepseek-v4.1-flash` | OpenRouter | `OPENROUTER_API_KEY` |

  DeepSeek has no image input through its own API or OpenRouter, so bill reading is off with
  those; Workers AI's V4.1 Flash reads images. Grafana cost is OpenRouter's reported charge, or a list-price estimate for Claude.
- Daily Workers AI cap: a Durable Object (`worker/src/budget.ts`) keeps today's neuron total
  (UTC day, like Cloudflare's reset at 07:00 WIB). Once it reaches `AI_DAILY_NEURONS` (9,000 of
  the account's 10,000 free neurons a day) the AI routes answer 503 with "today's AI quota is used
  up" until the reset; the map and calculator keep working. A chat question that uses the tools
  costs roughly 300 neurons.
- Token budget on the OpenAI-compatible providers: no thinking tokens on OpenRouter and Workers AI, the last 8
  chat turns (earlier answers cut to 1,500 characters), at most 4 model calls per question and
  1,500 output tokens per call; explanations 1,000 and bill reading 800.
- Input is validated with Zod. Rate limit is 10 requests per minute per IP per endpoint, and
  conversation length and image size are capped.
- A chat question usually calls the model 1–3 times, at most 4. Watch cost in Grafana and set a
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

Production is <https://psht.kohi-labs.com>, the custom domain of the Worker `psh-tech` in the
KohiLabs account. The frontend is served as Workers static assets (Cloudflare's current form of
Pages: asset requests are free and skip the Worker code); only `/api/*` runs the Worker.

```bash
npx wrangler login
npm run deploy     # build and deploy
```

After the first deploy, set the API key once:

```bash
npx wrangler secret put ANTHROPIC_API_KEY   # or OPENAI_, GEMINI_, DEEPSEEK_, OPENROUTER_API_KEY
```

Grafana runs separately with docker compose, see [`monitoring/README.md`](monitoring/README.md).

## Layout

```
src/components/       UI: PshExplorer (main state), PshMap, SystemPicker, MonthlyChart, SunTrend,
                      Calculator, ProductionForecast, AiChat, ExplainCard
src/lib/              region data, Open-Meteo/NASA fetchers, system presets, AI API client
shared/               types, PV calculator and PLN tariffs used by both frontend and Worker
worker/src/           Worker: routes (chat, explain, outlook, bill), tools, prompts, metrics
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
