# PSH-Tech

Peta Peak Sun Hours (PSH) Indonesia per kabupaten/kota dan kecamatan, untuk membantu
merencanakan PLTS atap.

PSH adalah radiasi matahari harian dibagi 1 kW/m², jadi 4,8 kWh/m²/hari sama dengan 4,8 jam PSH.
Dari angka itu produksi PLTS bisa dihitung: `PSH × kWp × performance ratio`.

## Fitur

- Peta PSH per kabupaten/kota atau kecamatan (daratan saja), rata-rata tahunan atau per bulan.
- Dua sumber data, NASA POWER dan Global Solar Atlas, plus mode selisih (GSA − NASA).
- Panel wilayah: nilai kedua sumber dan grafik 12 bulan.
- Kalkulator PLTS: produksi per bulan dari kWp, atau kWp yang dibutuhkan dari pemakaian kWh.
- Fitur AI, tampil hanya kalau backend punya API key:
  - asisten konsultasi yang mengambil data wilayah dan menghitung kWp, biaya, dan balik modal
    lewat kalkulator di kode, bukan tebakan model;
  - penjelasan angka satu wilayah;
  - membaca pemakaian kWh dari foto tagihan PLN untuk mengisi kalkulator.

## Sumber data

| Data | Sumber | Resolusi | Lisensi |
|---|---|---|---|
| Radiasi | [NASA POWER](https://power.larc.nasa.gov) `ALLSKY_SFC_SW_DWN`, rata-rata jangka panjang | 1° (±110 km) | publik |
| Radiasi | [Global Solar Atlas 2.0](https://globalsolaratlas.info) (World Bank/ESMAP, © Solargis): GHI dan PVOUT | ±280 m (GHI), ±1 km (PVOUT) | CC BY 4.0 |
| Batas wilayah | BPS via [OCHA HDX COD-AB](https://data.humdata.org/dataset/cod-ab-idn), salinan [geoBoundaries](https://www.geoboundaries.org) gbHumanitarian: 34 provinsi, 522 kabupaten/kota, 7.069 kecamatan | | CC BY 3.0 IGO |
| Basemap | [OpenFreeMap](https://openfreemap.org) (© OpenStreetMap) | | ODbL |

Catatan:

- GSA hanya menerbitkan PVOUT bulanan, jadi PSH bulanan GSA diestimasi sebagai
  GHI tahunan × (PVOUT bulan itu ÷ PVOUT tahunan).
- Grid NASA 1° terlalu kasar untuk membedakan kecamatan yang berdekatan. Pakai mode GSA untuk itu.
- Beberapa pulau sangat kecil (mis. Kepulauan Seribu) tidak tercakup raster GSA.
- BMKG tidak dipakai: API publiknya hanya prakiraan cuaca 3 hari tanpa radiasi. Data penyinaran
  stasiun BMKG cocok untuk validasi, bukan untuk peta.

## Stack

React + Vite (TypeScript) dan MapLibre GL JS di frontend. Satu Cloudflare Worker menyajikan
build statis dan API `/api/*` (Hono, Claude API). Metrik per request ditulis ke Workers Analytics
Engine dan dipantau dengan Grafana (`monitoring/`).

## Menjalankan lokal

Butuh Node 20.19 atau lebih baru.

```bash
npm install
npm run dev        # http://localhost:5173, tanpa fitur AI
```

Data wilayah sudah ada di `public/data/`, jadi tidak perlu mengunduh apa pun.

Dengan backend AI:

```bash
cp .dev.vars.example .dev.vars   # isi ANTHROPIC_API_KEY
npm run dev:api                  # build + Worker di http://localhost:8787
npm run dev                      # terminal lain; /api diteruskan ke :8787
```

`npm test` menjalankan unit test Worker, `npm run typecheck` memeriksa tipe frontend dan Worker.

## API

| Endpoint | Fungsi |
|---|---|
| `POST /api/chat` | Asisten konsultasi (SSE). Tool `cari_wilayah` untuk data PSH, `hitung_plts` untuk kalkulator. |
| `POST /api/explain` | Penjelasan satu wilayah (SSE). |
| `POST /api/bill` | Foto tagihan atau struk token PLN → JSON. Foto tidak disimpan. |
| `GET /api/health` | Status Worker dan apakah API key terpasang. |

- Model diatur lewat `CLAUDE_MODEL` di `wrangler.jsonc` (default `claude-opus-5-5`), dengan
  server-side fallback aktif.
- Input divalidasi dengan Zod. Rate limit 10 request per menit per IP per endpoint, dan ada batas
  panjang percakapan serta ukuran gambar.
- Satu pertanyaan chat biasanya memanggil Claude 1–3 kali, maksimal 6. Pantau biayanya di Grafana
  dan pasang batas pengeluaran di Anthropic Console. Untuk pemakaian publik, pakai Workers Paid
  karena batas waktu CPU paket gratis.

## Memperbarui data

```bash
npm run data:fetch     # grid NASA POWER -> data/psh-grid.json
npm run data:gsa       # raster GSA Indonesia (±330 MB) -> .cache/gsa/, tidak di-commit
npm run data:regions   # batas wilayah + rata-rata PSH -> public/data/*.topo.json
```

`data:regions` menyederhanakan batas wilayah, menghitung nilai NASA per wilayah dari grid yang
diinterpolasi bilinear di titik-titik sampel dalam poligon, dan nilai GSA dari rata-rata piksel
di dalam poligon. Kalau `data:gsa` dilewati, hanya nilai NASA yang ditulis. Commit hasilnya agar
build di Cloudflare tidak perlu mengunduh data.

## Deploy ke Cloudflare

Lewat GitHub: di dashboard Cloudflare, Workers & Pages → Create → Import a repository, lalu isi
build command `npm run build` dan deploy command `npx wrangler deploy`. Setiap push ke branch
production akan di-deploy ke `psh-tech.<akun>.workers.dev`.

Dari laptop:

```bash
npx wrangler login
npm run deploy
```

Setelah deploy pertama, pasang API key sekali:

```bash
npx wrangler secret put ANTHROPIC_API_KEY
```

Grafana dijalankan terpisah dengan docker compose, lihat [`monitoring/README.md`](monitoring/README.md).

## Struktur

```
src/components/       UI: PshExplorer (state utama), PshMap, MonthlyChart, Calculator, AiChat, ExplainCard
src/lib/              tipe dan pemuat data wilayah, klien API AI
shared/               tipe dan rumus yang dipakai frontend dan Worker
worker/src/           Worker: routes (chat, explain, bill), tools, prompt, metrik
worker/test/          unit test (vitest)
scripts/              pengunduh NASA POWER dan GSA, pembangun data wilayah
data/psh-grid.json    grid NASA POWER, input build
public/data/          TopoJSON wilayah dan indeks wilayah untuk backend AI
monitoring/           Grafana + dashboard
```

## Rencana

- Pencarian nama kecamatan/kabupaten
- Validasi dengan data penyinaran stasiun BMKG

## Lisensi

MIT
