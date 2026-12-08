# API monitoring with Grafana

The Worker (`worker/`) writes one metrics row per API request to Workers Analytics Engine
(dataset `psh_api_metrics`). Grafana reads it through the Cloudflare SQL API using the
Altinity ClickHouse plugin, as Cloudflare's docs describe.

```
browser → Worker /api/* → Claude API
              │
              └─ writeDataPoint() → Analytics Engine ← SQL API ← Grafana (this dashboard)
```

## The "PSH-Tech API" dashboard

| Row | Panels |
|---|---|
| Overview | request count, AI requests, error rate, chat p95 latency, total tokens, estimated cost |
| Traffic & errors | requests per route, outcome (ok / client_error / rate_limited / upstream_error / refusal / …) |
| Latency | p95 and p50 per route, time to first text |
| Tokens & cost | input/output/cache tokens per interval, estimated cost per route |
| AI assistant | tool calls, errors by type, model & fallback, country, stop reason, data center |

The column schema (`blob1..8`, `double1..13`) is in `worker/src/metrics.ts`.
`worker/test/dashboard.test.ts` checks that dashboard queries only use columns that are actually written.

## Running Grafana (docker compose)

Metrics only exist once the Worker is deployed to Cloudflare (`npm run deploy`).
`wrangler dev` doesn't write to Analytics Engine; metrics only show up in the terminal log.

1. Account ID: Cloudflare dashboard → Workers & Pages → Account ID in the right panel.
2. API token: My Profile → API Tokens → Create Token → Custom token, with permission
   Account → Account Analytics → Read. Save the token.
3. Fill in the config and start it:

   ```bash
   cd monitoring
   cp .env.example .env    # set CF_ACCOUNT_ID, CF_API_TOKEN, GRAFANA_ADMIN_PASSWORD
   docker compose up -d
   ```

4. Open http://localhost:3000 and log in as `admin` with the password from `.env`. The
   PSH-Tech → PSH-Tech API dashboard is already provisioned.

To check the Analytics Engine connection without Grafana:

```bash
curl "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT_ID/analytics_engine/sql" \
  -H "Authorization: Bearer $CF_API_TOKEN" \
  -d "SELECT blob1 AS route, SUM(_sample_interval) AS requests FROM psh_api_metrics WHERE timestamp > NOW() - INTERVAL '1' DAY GROUP BY route"
```

## Grafana Cloud (no server of your own)

1. In Grafana Cloud, install the Altinity plugin for ClickHouse from the catalog.
2. Add a data source with that plugin:
   - URL: `https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/analytics_engine/sql`
   - all auth options off
   - custom HTTP header: `Authorization` = `Bearer <API_TOKEN>`
3. Import `grafana/dashboards/psh-api.json`. The dashboard points at a data source with uid
   `cf-analytics-engine`; replace it with your data source's uid before importing, e.g.
   `sed 's/cf-analytics-engine/YOUR_UID/g' psh-api.json > psh-api-cloud.json`.

## Notes

- At high volume Analytics Engine samples data. Every query accounts for it
  (`SUM(_sample_interval)`, `quantileExactWeighted(...)(…, _sample_interval)`).
- Cost on the dashboard is an estimate from list prices per model (`worker/src/claude.ts`).
  The actual bill is in the Anthropic Console.
- Streaming requests (chat, explain, outlook) are logged with HTTP 200 because the stream has already
  started; failures after that show in the `outcome` column.
- Alert ideas: AI error rate above 5% for 10 minutes, or estimated daily cost above your budget.
