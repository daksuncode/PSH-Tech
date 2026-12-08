# AI backend: improvement notes

Review of `worker/src` (December 2026). Ordered by priority.

**Target users:** researchers, and people or companies that need rooftop solar (from homes up
to enterprise). The chat prompt is currently written only for "homeowners or small businesses",
so researchers get the simplified, consumer-style answer. See section 3.

## 1. Bugs: chat numbers differ from the Calculator tab

- [ ] **`hitung_plts` has no daytime-use share.** `porsiSiang` is missing from the tool schema
  in `worker/src/tools.ts`, so `shared/solar.ts` defaults it to 1 (100% of use offset). The
  Calculator tab passes it (`src/components/Calculator.tsx`). Since Permen ESDM 2/2024 exports
  don't reduce the bill, chat answers overstate savings and shorten payback.
  Fix: add a `porsi_siang` input (0–1) and pass it through.
- [ ] **Tool ignores PLN tariff tiers.** `GOLONGAN_RUMAH` in `shared/tariff.ts` has the tariff
  per tier and whether solar pays off (`layak`), but the AI only knows the R-1 default.
  450/900 VA (subsidised) users get a payback the UI itself marks as not worth it.
  Fix: a `golongan` enum on `hitung_plts` that sets the tariff and returns `layak`.

## 2. Reliability on non-Claude models (prod runs Gemini)

- [ ] **No retry in `complete()`** (`worker/src/openai.ts`). Claude has `maxRetries: 2` and
  server-side fallback; Gemini fails on the first 429/503 (why the model was swapped twice).
  Fix: retry 429/503 with backoff before any text is streamed.
- [ ] **No fallback model.** Optional `AI_MODEL_FALLBACK` var tried when retries run out.
- [ ] **Grafana cost is 0 for Gemini.** `PRICES` in `worker/src/claude.ts` lists Claude only.
  Fix: add the `gemini-3.5-flash` price.

## 3. Better answers

- [ ] **Chat only gets the region.** The UI knows the system type (R-1 / B-2 / I-3), drawn
  roof kWp, bill reading and calculator inputs. Add them to `ChatRequest` and the context
  message in `worker/src/routes/chat.ts`.
- [ ] **Prompt serves one audience.** `CHAT_SYSTEM` in `worker/src/prompts.ts` assumes a
  homeowner. Add a rule: when the user asks technical or research questions, answer with
  method, units, resolution, uncertainty and source citations (NASA POWER, GSA, Open-Meteo),
  not the "estimate, ask an installer" style. The same split already exists in the UI's
  print mode ("Detail teknis").
- [ ] **No way to compare or rank regions.** `cari_wilayah` only searches by name, so "which
  kabupaten in NTT has the highest PSH?" or "top 10 districts in Jawa Timur" can't be
  answered. Fix: a `peringkat_wilayah` tool (filter by province/kabupaten, sort by NASA or
  GSA, top N) over the index already loaded in `worker/src/regions.ts`.
- [ ] **Enterprise sizing.** The tool's ranges (≤1000 kWp) and defaults are residential.
  Pass the system type (B-2 / I-3) so tariff, cost per kWp and daytime share match the UI
  presets.
- [ ] (Later) Tool results aren't kept in history, so follow-ups repeat `cari_wilayah`. Only
  matters if latency or cost becomes an issue.

## 4. Evals

- [ ] ~10 fixed questions run against the current `AI_MODEL`, checking that `cari_wilayah` and
  `hitung_plts` are called and that the quoted kWp and payback match `hitungPlts`. Run it
  whenever `AI_MODEL` changes.

## 5. Knowledge for the AI

No vector DB or RAG needed. Numbers already come from tools (region index, `hitungPlts`,
tariffs). What's missing is short, slow-changing domain text, a few thousand tokens at most,
which fits in the cached system prompt (`worker/src/prompts.ts`):

- [ ] Rooftop solar rules: Permen ESDM 2/2024 (no export credit), PLN quota system (2026 quota
  485 MW is fully taken and there is a waiting list, so enterprise users should apply early),
  application steps, SLO.
- [ ] Methodology, for researchers: how each value is computed (bilinear interpolation of the
  1° NASA grid, mean of GSA pixels in the polygon, GSA monthly = annual GHI × monthly PVOUT
  share, Faiman temperature model), known limits (NASA can't tell neighbouring districts apart,
  small islands outside the GSA raster) and how to cite each source. Most of it is already in
  `README.md`; condense it into the prompt.
- [ ] How to pick an installer: licensed EPC, AESI membership, references, warranty
  (panel/inverter/workmanship), capex vs. lease/PPA (zero-capex) offers.
- [ ] Date every fact ("as of Q4 2026") and update it with the tariff in `shared/tariff.ts`.

Move to retrieval only if this outgrows ~20k tokens or changes weekly.

Installer recommendations: keep them out of the model's free text, since it would make up or
go stale on company names. If the app should list installers, serve a curated list from a tool.
