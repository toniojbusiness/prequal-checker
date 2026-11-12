import { type AdminFetched, CUSTOMER_PLANS, CUSTOMER_STATES, type CustomerPlan, type CustomerRow, type CustomerState, type OverviewFigures, type ReportApp, type ReportDetail, type ReportRow, type RunsFigures, SITE_OUTCOME_KINDS, SITE_PROBLEMS, SITE_REQUEST_STATUSES, type SiteOutcomeCounts, type SiteOutcomeKind, type SiteProblem, type SiteProblemsFigures, type SiteRequestRow, type SiteRequestStatus } from "../../shared/types";
import { ApiError, type ApiClient } from "./apiClient";
import { backendNeeded } from "./backendNeeded";
import type { AdminOverview, AdminRuns, AdminSiteProblems, CustomerList, ReportList, ReportWhole, SiteRequestChanged, SiteRequestDomain, SiteRequestList, SiteSuggested } from "./contract";
import { limitsViewOf } from "./limitsService";

/** Nothing known: not asked yet, or not the owner's account. */
export const UNKNOWN = { state: "unknown", data: null, problem: null } as const;

/** How long the owner's figures may take: the backend reads the whole table for them. */
const FIGURES_TIMEOUT_MS = 30_000;

/**
 * The owner's Admin figure panels (docs/api-contract.md, GET /admin/overview, GET /admin/runs and
 * its ?view=sites, GET /admin/customers and the /admin/site-requests routes): what the backend answers, made safe to show, or why it
 * couldn't be had. A display of the backend's answers: it refuses each of them for any account but
 * the owner's, so nothing here decides who may. Asked each time a panel opens; nothing is kept, so
 * a sign-out leaves nothing of another account's.
 */
export class AdminService {
  constructor(
    private readonly api: ApiClient | null,
    private readonly signedIn: () => boolean = () => true,
  ) {}

  /** The Overview panel's figures. Never throws: offline, or refused, the view says so. */
  async overview(): Promise<AdminFetched<OverviewFigures>> {
    return this.fetched(async (api) => figuresOf(await api.get<AdminOverview>("/admin/overview", { timeoutMs: FIGURES_TIMEOUT_MS, retries: 1 })));
  }

  /** The runs the backend records, a day at a time. Never throws. */
  async runs(): Promise<AdminFetched<RunsFigures>> {
    return this.fetched(async (api) => runsOf(await api.get<AdminRuns>("/admin/runs", { timeoutMs: FIGURES_TIMEOUT_MS, retries: 1 })));
  }

  /**
   * How sites went in customers' runs (`test`: the test runs'), the sites that changed and those
   * failing most, each named as this app's sites name it (`name`, null for one it hasn't). Never throws.
   */
  async siteProblems(test: boolean, name: (siteId: string) => string | null = () => null): Promise<AdminFetched<SiteProblemsFigures>> {
    return this.fetched(async (api) => siteProblemsOf(await api.get<AdminSiteProblems>(`/admin/runs?view=sites${test ? "&test=true" : ""}`, { timeoutMs: FIGURES_TIMEOUT_MS, retries: 1 }), test, name));
  }

  /** Every account, newest first. Never throws. */
  async customers(): Promise<AdminFetched<CustomerRow[]>> {
    return this.fetched(async (api) => customersOf(await api.get<CustomerList>("/admin/customers", { timeoutMs: FIGURES_TIMEOUT_MS, retries: 1 })));
  }

  /** The sites customers asked for, by domain. Never throws. */
  async siteRequests(): Promise<AdminFetched<SiteRequestRow[]>> {
    return this.fetched(async (api) => domainsOf((await api.get<SiteRequestList>("/admin/site-requests", { timeoutMs: 10_000, retries: 1 })).domains));
  }

  /** Marks `domain` new, planned, added or declined, and lists them again. A refusal throws, in words. */
  async setSiteRequestStatus(domain: string, status: SiteRequestStatus): Promise<AdminFetched<SiteRequestRow[]>> {
    if (!SITE_REQUEST_STATUSES.includes(status)) throw new Error("Choose new, planned, added or declined.");
    let changed: SiteRequestChanged;
    try {
      changed = await backendNeeded(this.api).post<SiteRequestChanged>(`/admin/site-requests/${encodeURIComponent(domain)}`, { status });
    } catch (err) {
      throw new Error(problemOf(err));
    }
    const listed = await this.siteRequests();
    // The answer's status stands over the list's, should the list have been read a moment before the change.
    const answered = statusOf(changed?.domain?.status);
    return { ...listed, data: listed.data?.map((row) => (row.domain === domain && answered ? { ...row, status: answered } : row)) ?? null };
  }

  /** The problem reports customers sent, newest first. Never throws. */
  async reports(): Promise<AdminFetched<ReportRow[]>> {
    return this.fetched(async (api) => reportsOf(await api.get<ReportList>("/admin/reports", { timeoutMs: 15_000, retries: 1 })));
  }

  /** A problem report whole. A refusal throws, in words. */
  async report(reportId: string): Promise<ReportDetail> {
    if (!/^[0-9a-f-]{36}$/i.test(String(reportId ?? ""))) throw new Error("That report isn't one of the list's.");
    try {
      const whole = reportOf((await backendNeeded(this.api).get<ReportWhole>(`/admin/reports/${encodeURIComponent(reportId)}`, { timeoutMs: 15_000, retries: 1 }))?.report);
      if (!whole) throw new Error("The report answered isn't one the app can show.");
      return whole;
    } catch (err) {
      throw new Error(err instanceof ApiError ? problemOf(err) : err instanceof Error ? err.message : String(err));
    }
  }

  private async fetched<T>(work: (api: ApiClient) => Promise<T>): Promise<AdminFetched<T>> {
    if (!this.api || !this.signedIn()) return UNKNOWN;
    try {
      return { state: "ready", data: await work(this.api), problem: null };
    } catch (err) {
      return { state: "offline", data: null, problem: problemOf(err) };
    }
  }
}

/**
 * Suggesting a site (docs/api-contract.md, POST /site-requests), from the Sites card, for any
 * signed-in account: its name, its address and a note, which the owner sees in Admin.
 */
export class SiteRequestService {
  constructor(private readonly api: ApiClient | null) {}

  /** Sends the suggestion: what to tell the user. A refusal throws, in words. */
  async suggest(name: string, url: string, note: string): Promise<string> {
    const title = String(name ?? "").trim();
    const address = String(url ?? "").trim();
    const remark = String(note ?? "").trim();
    if (!title) throw new Error("Enter the site's name.");
    if (title.length > 80) throw new Error("Keep the name to 80 characters.");
    if (!address) throw new Error("Enter the site's address, such as example.com.");
    if (remark.length > 300) throw new Error("Keep the note to 300 characters.");
    let answer: SiteSuggested;
    try {
      answer = await backendNeeded(this.api).post<SiteSuggested>("/site-requests", { name: title, url: address, ...(remark ? { note: remark } : {}) });
    } catch (err) {
      if (err instanceof ApiError && err.code === "site_requests_limit") throw new Error(limitProblem(err.details.nextRequestAt));
      if (err instanceof ApiError && err.code === "bad_request") throw new Error("Check the site's address: it should look like example.com or https://example.com/signup.");
      throw new Error(problemOf(err));
    }
    const domain = typeof answer?.request?.domain === "string" ? answer.request.domain : address;
    return answer?.again ? `Thanks. You asked for ${domain} before: your note is updated.` : `Thanks. We'll look at adding ${domain}.`;
  }
}

/** Why the day's suggestions are used, and when another may be made. */
function limitProblem(next: unknown): string {
  const at = typeof next === "string" && !Number.isNaN(Date.parse(next)) ? new Date(next) : null;
  const when = at ? at.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" }) : null;
  return `You've suggested 5 sites today, the most for a day.${when ? ` You can suggest another ${when}.` : ""}`;
}

const count = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0);
const time = (value: unknown) => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null);
const text = (value: unknown) => (typeof value === "string" ? value : "");

/** The figures the panel can show. */
function figuresOf(answer: AdminOverview): OverviewFigures {
  const byState = Object.fromEntries(CUSTOMER_STATES.map((state) => [state, count(answer?.accounts?.byState?.[state])])) as Record<CustomerState, number>;
  const byPlan = Object.fromEntries(CUSTOMER_PLANS.map((plan) => [plan, count(answer?.accounts?.byPlan?.[plan])])) as Record<CustomerPlan, number>;
  const revenue = answer?.revenue;
  const money = (part: { subscriptions?: unknown; monthlyCents?: unknown } | undefined) => ({ subscriptions: count(part?.subscriptions), monthlyCents: count(part?.monthlyCents) });
  return {
    total: count(answer?.accounts?.total),
    byState,
    byPlan,
    newAccounts: (Array.isArray(answer?.newAccounts) ? answer.newAccounts : []).flatMap((day) => (typeof day?.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day.day) ? [{ day: day.day, count: count(day.count) }] : [])),
    monthlyCents: count(revenue?.monthlyCents),
    pro: money(revenue?.pro),
    business: money(revenue?.business),
    run: { month: typeof revenue?.run?.month === "string" ? revenue.run.month : "", charges: count(revenue?.run?.charges), chargedCents: count(revenue?.run?.chargedCents) },
    amountsFrom: revenue?.amountsFrom === "backend" ? "backend" : "stripe",
  };
}

/** The runs figures the panel can show. */
function runsOf(answer: AdminRuns): RunsFigures {
  const totals = answer?.totals;
  return {
    days: (Array.isArray(answer?.days) ? answer.days : []).flatMap((day) =>
      typeof day?.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day.day) ? [{ day: day.day, runStarted: count(day.runStarted), runRetries: count(day.runRetries), runCharged: count(day.runCharged), trialSignups: count(day.trialSignups) }] : [],
    ),
    totals: { runStarted: count(totals?.runStarted), runRetries: count(totals?.runRetries), runCharged: count(totals?.runCharged), chargedCents: count(totals?.chargedCents), refunded: count(totals?.refunded), declined: count(totals?.declined), trialSignups: count(totals?.trialSignups) },
  };
}

/** A site's id as its file is named (scripts/sites.mjs): what may be shown and linked to. */
const SITE_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const share = (value: unknown) => (typeof value === "number" && value >= 0 && value <= 1 ? value : null);
const countsOf = (counts: Partial<SiteOutcomeCounts> | undefined): SiteOutcomeCounts => ({ made: count(counts?.made), exists: count(counts?.exists), ready: count(counts?.ready), skipped: count(counts?.skipped), failed: count(counts?.failed), needsYou: count(counts?.needsYou) });

/** The site problems the panel can show, each site named by `name`. */
function siteProblemsOf(answer: AdminSiteProblems, test: boolean, name: (siteId: string) => string | null): SiteProblemsFigures {
  const sites = (Array.isArray(answer?.sites) ? answer.sites : []).flatMap((site) => {
    if (typeof site?.siteId !== "string" || !SITE_ID.test(site.siteId)) return [];
    const categories = (Array.isArray(site.categories) ? site.categories : []).flatMap((entry) => (SITE_PROBLEMS.includes(entry?.category as SiteProblem) ? [{ category: entry.category, count: count(entry.count) }] : []));
    const samples = (Array.isArray(site.samples) ? site.samples : []).flatMap((sample) => {
      const at = time(sample?.at);
      return at && SITE_OUTCOME_KINDS.includes(sample.kind as SiteOutcomeKind) && SITE_PROBLEMS.includes(sample.category as SiteProblem)
        ? [{ at, kind: sample.kind, category: sample.category, reason: text(sample.reason), appVersion: text(sample.appVersion), platform: text(sample.platform), catalog: typeof sample.catalog === "string" ? sample.catalog : null }]
        : [];
    });
    return [{ siteId: site.siteId, name: name(site.siteId), file: `src/main/sites/${site.siteId}.ts`, week: countsOf(site.week), recent: countsOf(site.recent), usual: countsOf(site.usual), recentRate: share(site.recentRate), usualRate: share(site.usualRate), changed: site.changed === true, categories, samples, lastProblemAt: time(site.lastProblemAt) }];
  });
  return { test: answer?.test === true || test, since: text(answer?.since), days: count(answer?.days), totals: { ...countsOf(answer?.totals), sites: count(answer?.totals?.sites) }, sites };
}

/** The listed accounts the panel can show. */
function customersOf(answer: CustomerList): CustomerRow[] {
  return (Array.isArray(answer?.customers) ? answer.customers : []).flatMap((customer) =>
    typeof customer?.userId === "string" && CUSTOMER_STATES.includes(customer.state) && CUSTOMER_PLANS.includes(customer.plan)
      ? [{ userId: customer.userId, email: text(customer.email), createdAt: time(customer.createdAt), signedIn: customer.signedIn === true, state: customer.state, plan: customer.plan, computers: count(customer.computers), lastSeenAt: time(customer.lastSeenAt), limits: limitsViewOf(customer.limits) }]
      : [],
  );
}

const statusOf = (value: unknown): SiteRequestStatus | null => (SITE_REQUEST_STATUSES.includes(value as SiteRequestStatus) ? (value as SiteRequestStatus) : null);

/** The listed domains the panel can show, each request's address an http or https one (a link the owner may open). */
function domainsOf(domains: SiteRequestDomain[] | undefined): SiteRequestRow[] {
  const web = (value: unknown) => {
    try {
      const url = new URL(text(value));
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
    } catch {
      return "";
    }
  };
  return (Array.isArray(domains) ? domains : []).flatMap((domain) => {
    const status = statusOf(domain?.status);
    const firstAt = time(domain?.firstAt);
    const lastAt = time(domain?.lastAt);
    if (typeof domain?.domain !== "string" || !status || !firstAt || !lastAt) return [];
    const requests = (Array.isArray(domain.requests) ? domain.requests : []).flatMap((request) => {
      const at = time(request?.at);
      return typeof request?.userId === "string" && at ? [{ userId: request.userId, email: text(request.email), name: text(request.name), url: web(request.url), note: text(request.note), at }] : [];
    });
    return [{ domain: domain.domain, name: text(domain.name) || domain.domain, status, count: count(domain.count), firstAt, lastAt, requests }];
  });
}

/** The listed reports the panel can show. */
function reportsOf(answer: ReportList): ReportRow[] {
  return (Array.isArray(answer?.reports) ? answer.reports : []).flatMap((report) => {
    const at = time(report?.at);
    return typeof report?.reportId === "string" && at
      ? [{ reportId: report.reportId, at, email: text(report.email), signedIn: typeof report.userId === "string", version: text(report.version), environment: text(report.environment), platform: text(report.platform), os: text(report.os), note: text(report.note), bytes: count(report.bytes), logs: (Array.isArray(report.logs) ? report.logs : []).filter((name): name is string => typeof name === "string") }]
      : [];
  });
}

const PLATFORMS: readonly ReportApp["platform"][] = ["darwin", "win32", "linux"];

/** A report whole the panel can show, its logs as text; null for one that isn't. */
function reportOf(report: ReportWhole["report"] | undefined): ReportDetail | null {
  const at = time(report?.at);
  if (!report || typeof report.reportId !== "string" || !at) return null;
  const app = report.app ?? ({} as ReportWhole["report"]["app"]);
  const or = (value: unknown) => (typeof value === "string" ? value : null);
  return {
    reportId: report.reportId,
    at,
    received: text(report.received),
    userId: or(report.userId),
    installationId: or(report.installationId),
    note: text(report.note),
    app: {
      version: text(app.version),
      environment: app.environment === "dev" || app.environment === "staging" || app.environment === "prod" ? app.environment : null,
      build: app.build === "internal" || app.build === "customer" ? app.build : null,
      platform: PLATFORMS.includes(app.platform as ReportApp["platform"]) ? (app.platform as ReportApp["platform"]) : "linux",
      arch: or(app.arch),
      os: or(app.os),
    },
    logs: (Array.isArray(report.logs) ? report.logs : []).flatMap((log) => (typeof log?.name === "string" && typeof log.text === "string" ? [{ name: log.name, text: log.text, truncated: log.truncated === true }] : [])),
  };
}

/** A refusal, in words. */
function problemOf(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.kind === "network" || err.kind === "timeout") return "Can't reach OneProfile's server. Check your internet connection and try again.";
    if (err.code === "owner_required") return "Only the owner's account can see this.";
    if (err.code === "site_request_not_found") return "Nobody asked for that site any more. Look at the list again.";
    if (err.code === "report_not_found") return "That report is gone: reports are kept for 90 days.";
    if (err.code === "device_unregistered") return "This computer isn't added to your account yet. Open the Account card to add it, then try again.";
  }
  return "That didn't work. Try again in a moment.";
}
