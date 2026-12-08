// Daily Workers AI budget. Cloudflare's free allocation is 10,000 neurons a day
// per account, reset at 00:00 UTC; above it the Paid plan bills per neuron. One
// Durable Object keeps an exact running total for today, so AI routes can stop
// before the app goes over AI_DAILY_NEURONS.

import { DurableObject } from "cloudflare:workers";
import { type UsageTotals, isMetered, neuronsFor } from "./claude";
import type { Env } from "./env";

// ponytail: checked before each request, counted after it, so concurrent or long requests can pass the limit by a
// few hundred neurons; the default leaves 1,000 of the 10,000 free neurons as headroom.
const DEFAULT_DAILY_NEURONS = 9_000;

const today = () => new Date().toISOString().slice(0, 10); // UTC, like Cloudflare's reset

type Day = { day: string; neurons: number };

export class AiBudget extends DurableObject<Env> {
  async used(day: string): Promise<number> {
    const s = await this.ctx.storage.get<Day>("today");
    return s?.day === day ? s.neurons : 0;
  }

  async add(day: string, neurons: number): Promise<number> {
    const total = (await this.used(day)) + neurons;
    await this.ctx.storage.put<Day>("today", { day, neurons: total });
    return total;
  }
}

const budget = (env: Env) => env.AI_BUDGET?.get(env.AI_BUDGET.idFromName("workers-ai"));
const limit = (env: Env) => Number(env.AI_DAILY_NEURONS) || DEFAULT_DAILY_NEURONS;

/** False once today's metered neurons reach the limit. Models without a neuron rate are not metered. */
export async function withinBudget(env: Env, model: string): Promise<boolean> {
  const stub = budget(env);
  if (!stub || !isMetered(model)) return true;
  try {
    return (await stub.used(today())) < limit(env);
  } catch (err) {
    // A budget outage shouldn't take the AI down; the request is still counted below if possible.
    console.error(JSON.stringify({ event: "budget_error", error: String(err) }));
    return true;
  }
}

/** Adds a finished request's usage to today's total. */
export async function spend(env: Env, model: string, usage: UsageTotals): Promise<void> {
  const stub = budget(env);
  const neurons = neuronsFor(model, usage);
  if (!stub || neurons <= 0) return;
  try {
    await stub.add(today(), neurons);
  } catch (err) {
    console.error(JSON.stringify({ event: "budget_error", error: String(err) }));
  }
}
