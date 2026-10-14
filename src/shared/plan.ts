import type { PlanView } from "./types";

const NAMES = { starter: "Starter", pro: "Pro" } as const;

/**
 * The Account card's one line about the plan, from the backend's answer (PlanView): "Pro trial -
 * 23 h left", "Starter - active", "Expired". Null when there is nothing to say yet: no answer, or
 * the terms to accept first. `allowed` is whether the account may use the app, for its colour.
 */
export function planLine(view: PlanView, now: number = Date.now()): { text: string; allowed: boolean } | null {
  if (view.state === "unknown" || view.reason === "terms_required") return null;
  const name = view.plan ? NAMES[view.plan] : null;
  const of = (text: string) => (name ? `${name} - ${text}` : `${text[0]?.toUpperCase() ?? ""}${text.slice(1)}`);
  const line = (text: string) => ({ text, allowed: view.allowed });
  switch (view.state) {
    case "TRIAL":
      return line(view.trialEndsAt === null ? `${name ?? "Free"} trial` : `${name ?? "Free"} trial - ${timeLeft(view.trialEndsAt, now)}`);
    case "ACTIVE":
      return line(of("active"));
    case "PAST_DUE":
      return line(of(view.allowed ? "payment past due" : "payment past due, paused"));
    case "CANCELLED":
      return line(of(view.periodEnd ? `cancelled, ends ${new Date(view.periodEnd).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}` : "cancelled"));
    case "EXPIRED":
      if (view.reason === "trial_used_on_this_computer") return line("Expired - this computer already had a free trial");
      if (view.reason === "computer_unidentified") return line("Expired - this computer couldn't be identified");
      return line("Expired");
    case "DISABLED":
      return line("Disabled");
  }
}

/** "23 h left", "40 min left", or "ending" once the time is up (until the backend says it ended). */
function timeLeft(endsAt: number, now: number): string {
  const ms = endsAt - now;
  if (ms <= 0) return "ending";
  if (ms >= 3_600_000) return `${Math.floor(ms / 3_600_000)} h left`;
  return `${Math.max(1, Math.ceil(ms / 60_000))} min left`;
}
