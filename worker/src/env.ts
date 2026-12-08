export interface Env {
  /** Workers AI, for "@cf/…" models. */
  AI?: Ai;
  /** Today's Workers AI neuron total (budget.ts). */
  AI_BUDGET?: DurableObjectNamespace<import("./budget").AiBudget>;
  /** Neurons per UTC day the app may use on Workers AI; default 9,000 of the 10,000 free. */
  AI_DAILY_NEURONS?: string;
  /** Static assets (the built app in dist/), also used to read data/index/*.json. */
  ASSETS: Fetcher;
  /** Workers Analytics Engine dataset with one data point per API request. */
  METRICS?: AnalyticsEngineDataset;
  /** Per-IP limiter for the AI endpoints. */
  AI_RATE_LIMITER?: RateLimit;
  /** Secret: `wrangler secret put ANTHROPIC_API_KEY` (or .dev.vars locally). */
  ANTHROPIC_API_KEY?: string;
  /** Only for local testing against a mock API. */
  ANTHROPIC_BASE_URL?: string;
  /** Secrets for GPT, Gemini and DeepSeek models; only the one AI_MODEL needs is required. */
  OPENAI_API_KEY?: string;
  GEMINI_API_KEY?: string;
  DEEPSEEK_API_KEY?: string;
  /** For "vendor/model" ids, e.g. deepseek/deepseek-v4.1-flash. */
  OPENROUTER_API_KEY?: string;
  /** Model id. claude-…, gpt-… or o…, gemini-…, deepseek-… or vendor/model (OpenRouter); the prefix picks the provider. */
  AI_MODEL?: string;
}
