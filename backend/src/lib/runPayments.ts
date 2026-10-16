import { timestamp } from "./http.ts";
import type { Log } from "./log.ts";
import type { PaymentProvider } from "./payments.ts";
import type { RunPrice } from "./promotions.ts";
import {
  CONFIRM_MINUTES,
  expiresAfter,
  monthEnd,
  type RefundReason,
  RETRY_HOURS,
  retryOf,
  RUN_RECORD_DAYS,
  type RunAsked,
  type RunItem,
  type Runs,
  usageAfter,
} from "./runs.ts";

/**
 * How a OneProfile Run account's run is charged, started and refunded (runs.ts): the steps POST
 * /runs, POST /runs/{runId}/begin, POST /runs/{runId}/refund and the hourly sweep share, each a
 * conditional write of the run's record after Stripe's word, so a request said twice, or two at
 * once, charge and refund once.
 */

/** What the steps work with: the table's runs, the payment provider, the server's clock and the pages Stripe's come back to. */
export interface RunDeps {
  runs: Runs;
  provider: PaymentProvider;
  now: () => Date;
  log: Log;
}

/** How long the run's on-session payment page may be open at the least: Stripe's least is 30 minutes. */
const LEAST_CONFIRM_MS = 31 * 60_000;

/**
 * Where the run stands for the app, after POST /runs: charged (or charged before: the same run id
 * again), a retry of a charged run, or not started: its card refused, none saved, its bank asking
 * the customer to confirm the payment on Stripe's page, refunded, or given up.
 */
export type Started =
  | { outcome: "charged"; run: RunItem }
  | { outcome: "retry"; run: RunItem }
  | { outcome: "declined"; code: string; message: string }
  | { outcome: "no_card" }
  | { outcome: "needs_authentication"; url: string; expiresAt: string }
  | { outcome: "refunded"; reason: RefundReason | null }
  | { outcome: "ended" };

/** Why there is no card to charge, in words the customer is told. */
const NO_CARD = { code: "no_card", message: "There's no card on your account for OneProfile Run." };

/**
 * The run `runId` starting, for the Run account `userId` whose Stripe customer is `customerId`: a
 * retry where a charged run of the last RETRY_HOURS covers it (retryOf); otherwise charged what
 * `price` says (Run's price, `listCents`, less what the account's promo code and credits take off,
 * which its record takes as it is put) on the customer's card, off-session (one PaymentIntent,
 * made before it is confirmed so the record has it before any money moves); refused, or held for
 * the customer to confirm on Stripe's page (`pages`), where the card says so. The same run id said
 * again goes on from where the record is: charged or refused once, however many times it is said.
 * A run refused gives back what its charge took off.
 */
export async function startRun(
  deps: RunDeps,
  request: { userId: string; customerId: string; runId: string; asked: RunAsked; listCents: number; price: () => Promise<RunPrice>; pages: { success: string; cancel: string } },
): Promise<Started> {
  const { runs, provider, log } = deps;
  const { userId, customerId, runId, asked, listCents: amountCents } = request;

  const pay = async (run: RunItem, paymentIntentId: string): Promise<Started | null> => {
    const paidAt = timestamp(deps.now());
    const cover = { runId, startedAt: run.startedAt, ...asked, expiresAt: expiresAfter(run.startedAt, (RETRY_HOURS + 24) / 24) };
    if ((await runs.move(userId, run, { from: [run.state], set: { state: "paid", paidAt, paymentIntentId }, cover: { put: cover } })) === "conflict") return null;
    log.info("run charged", { kind: run.kind, cents: run.amountCents ?? amountCents });
    return { outcome: "charged", run: { ...run, state: "paid", paidAt, paymentIntentId } };
  };
  const decline = async (run: RunItem, declined: { code: string; message: string }): Promise<Started | null> => {
    if ((await runs.move(userId, run, { from: [run.state], set: { state: "declined", declined }, settles: run, returns: run })) === "conflict") return null;
    log.info("run declined", { kind: run.kind, code: declined.code });
    return declined.code === NO_CARD.code ? { outcome: "no_card" } : { outcome: "declined", ...declined };
  };

  /** Charges the run, from where its record is. */
  const charge = async (run: RunItem): Promise<Started | null> => {
    let paymentIntentId = run.paymentIntentId;
    if (!paymentIntentId) {
      const prepared = await provider.prepareRunPayment({ userId, customerId, runId, amountCents: run.amountCents ?? amountCents });
      if (prepared === "no_card") return decline(run, NO_CARD);
      paymentIntentId = prepared.paymentIntentId;
      if ((await runs.move(userId, run, { from: ["charging"], set: { paymentIntentId } })) === "conflict") return null;
      run = { ...run, paymentIntentId };
    }
    const payment = await provider.confirmRunPayment(paymentIntentId);
    switch (payment.status) {
      case "succeeded":
        return pay(run, paymentIntentId);
      case "declined":
        return decline(run, { code: payment.code, message: payment.message });
      case "canceled":
        return decline(run, { code: "canceled", message: "The payment was cancelled." });
      case "needs_authentication":
        return authenticate(run, paymentIntentId);
      case "pending":
        throw new Error("The run's payment is still being processed");
    }
  };

  /** The card's bank asked the customer to confirm the payment, which only they can: Stripe's page for it, the off-session payment cancelled. */
  const authenticate = async (run: RunItem, paymentIntentId: string): Promise<Started | null> => {
    await provider.cancelRunPayment(paymentIntentId);
    const expiresAt = timestamp(new Date(Date.parse(run.startedAt) + CONFIRM_MINUTES * 60_000));
    if (Date.parse(expiresAt) - deps.now().getTime() < LEAST_CONFIRM_MS) return decline(run, { code: "authentication_required", message: "Your card's bank asked you to confirm the payment." });
    const page = await provider.createRunConfirmation({ userId, customerId, runId, amountCents: run.amountCents ?? amountCents, expiresAt, successUrl: request.pages.success, cancelUrl: request.pages.cancel });
    if ((await runs.move(userId, run, { from: ["charging"], set: { state: "confirming", confirmation: { sessionId: page.sessionId, url: page.url, expiresAt } } })) === "conflict") return null;
    log.info("run needs authentication", { kind: run.kind });
    return { outcome: "needs_authentication", url: page.url, expiresAt };
  };

  /** The customer's on-session payment of the run: paid (its card the one runs are charged on from now), open still, or closed unpaid. */
  const confirmed = async (run: RunItem): Promise<Started | null> => {
    const page = run.confirmation ? await provider.runConfirmation(run.confirmation.sessionId) : null;
    if (page?.status === "complete" && page.paymentIntentId) {
      if (page.paymentMethodId) await provider.useCardForRuns(customerId, page.paymentMethodId);
      return pay(run, page.paymentIntentId);
    }
    if (page?.status === "open" && run.confirmation) return { outcome: "needs_authentication", url: page.url, expiresAt: run.confirmation.expiresAt };
    return decline(run, { code: "authentication_expired", message: "The payment wasn't confirmed in time." });
  };

  const step = async (run: RunItem): Promise<Started | null> => {
    switch (run.state) {
      case "retry":
        return { outcome: "retry", run };
      case "paid":
      case "begun":
        return { outcome: "charged", run };
      case "declined":
        return run.declined?.code === NO_CARD.code ? { outcome: "no_card" } : { outcome: "declined", code: run.declined?.code ?? "card_declined", message: run.declined?.message ?? "Your card was declined." };
      case "refunding":
      case "refunded":
        return { outcome: "refunded", reason: run.refundReason ?? null };
      case "abandoned":
        return { outcome: "ended" };
      case "confirming":
        return confirmed(run);
      case "charging":
        return charge(run);
    }
  };

  // Once for a new run, and again only where another request moved it on at the same moment.
  for (let round = 0; round < 6; round++) {
    let run = await runs.run(userId, runId);
    if (!run) {
      const now = deps.now();
      const startedAt = timestamp(now);
      const of = retryOf(asked, await runs.covering(userId, timestamp(new Date(now.getTime() - RETRY_HOURS * 3_600_000))), now);
      const base = { runId, kind: asked.kind, person: asked.person, startedAt, expiresAt: expiresAfter(startedAt, RUN_RECORD_DAYS) };
      if (of) run = { ...base, state: "retry", retryOf: of };
      else {
        // Read again each round: another run may have used the code or the credits a moment ago.
        const price = await request.price();
        run = { ...base, state: "charging", amountCents: price.amountCents, listCents: price.listCents, ...(price.promotion ? { promotion: price.promotion } : {}), ...(price.creditCents ? { creditCents: price.creditCents } : {}) };
      }
      if ((await runs.start(userId, run, !of)) === "conflict") continue;
      log.info("run started", { kind: asked.kind, reason: of ? "retry" : "new_run", ...(run.promotion ? { promotionOffCents: run.promotion.offCents } : {}), ...(run.creditCents ? { creditCents: run.creditCents } : {}) });
    }
    const started = await step(run);
    if (started) return started;
  }
  throw new Error("The run's record kept changing under the request");
}

/**
 * The run `runId`'s first site starting: its charged run (itself, or for a retry the run it is part
 * of) `begun`, so nothing is refunded from now on, and counted in the month's runs. "refunded"
 * where it was refunded first (the app must not go on), "not_paid" where it isn't charged.
 */
export async function beginRun(deps: Pick<RunDeps, "runs" | "now" | "log">, request: { userId: string; runId: string }): Promise<{ outcome: "begun" } | { outcome: "not_found" } | { outcome: "not_paid" } | { outcome: "refunded"; reason: RefundReason | null }> {
  const { runs, log } = deps;
  const { userId } = request;
  for (let round = 0; round < 6; round++) {
    const asked = await runs.run(userId, request.runId);
    const run = asked?.state === "retry" && asked.retryOf ? await runs.run(userId, asked.retryOf) : asked;
    if (!run) return { outcome: "not_found" };
    if (run.state === "begun") return { outcome: "begun" };
    if (run.state === "refunding" || run.state === "refunded") return { outcome: "refunded", reason: run.refundReason ?? null };
    if (run.state !== "paid") return { outcome: "not_paid" };
    const now = deps.now();
    const at = timestamp(now);
    const seen = await runs.usage(userId);
    const next = usageAfter(seen, monthEnd(now), at, Number(run.amountCents ?? 0));
    if ((await runs.move(userId, run, { from: ["paid"], set: { state: "begun", begunAt: at }, settles: run, usage: { seen, next } })) === "written") {
      log.info("run begun", { kind: run.kind, retry: asked !== run, runs: next.runs });
      return { outcome: "begun" };
    }
  }
  throw new Error("The run's record kept changing under the request");
}

/**
 * Settles a run whose first site never started (`run`, as read), for `reason`: where money was
 * taken, refunded in full (marked `refunding` first, so a begin after it is refused, then
 * `refunded`, its cover gone so a run after it is charged anew); where none was, its payment or
 * Stripe's page closed so none can be, and `abandoned`. Either way what its charge took off (a
 * once promo code, credits) is given back. A run settled already, begun or a retry is left as it
 * is. Resolves to the run's record after.
 */
export async function settleRun(deps: RunDeps, request: { userId: string; run: RunItem; reason: RefundReason; detail?: string }): Promise<RunItem> {
  const { runs, provider, log } = deps;
  const { userId } = request;
  let run: RunItem | null = request.run;
  for (let round = 0; round < 6 && run; round++) {
    const at = timestamp(deps.now());
    const abandon = async (current: RunItem) => {
      const set = { state: "abandoned" as const, abandonedAt: at };
      if ((await runs.move(userId, current, { from: [current.state], set, settles: current, returns: current })) === "conflict") return null;
      log.info("run abandoned", { kind: current.kind, reason: request.reason });
      return { ...current, ...set };
    };
    const refund = async (current: RunItem, paymentIntentId: string, reason: RefundReason) => {
      if (current.state !== "refunding") {
        if ((await runs.move(userId, current, { from: [current.state], set: { state: "refunding", paymentIntentId, refundReason: reason, ...(request.detail ? { refundDetail: request.detail } : {}) } })) === "conflict") return null;
      }
      const { refundId } = await provider.refundRunPayment({ paymentIntentId, runId: current.runId, reason });
      const set = { state: "refunded" as const, refundedAt: at, refundId };
      if ((await runs.move(userId, current, { from: ["refunding"], set, cover: { delete: current }, settles: current, returns: current })) === "conflict") return null;
      log.info("run refunded", { kind: current.kind, reason });
      return { ...current, ...set, paymentIntentId, refundReason: reason };
    };

    let settled: RunItem | null;
    switch (run.state) {
      case "paid":
        settled = run.paymentIntentId ? await refund(run, run.paymentIntentId, request.reason) : await abandon(run);
        break;
      case "refunding":
        settled = run.paymentIntentId ? await refund(run, run.paymentIntentId, run.refundReason ?? request.reason) : await abandon(run);
        break;
      case "charging": {
        if (!run.paymentIntentId) {
          settled = await abandon(run);
          break;
        }
        // Closed first, so nothing confirms it after; then read: a charge that went through is refunded.
        await provider.cancelRunPayment(run.paymentIntentId);
        const payment = await provider.runPayment(run.paymentIntentId);
        settled = payment.status === "succeeded" ? await refund(run, run.paymentIntentId, request.reason === "start_failed" ? request.reason : "charge_unfinished") : await abandon(run);
        break;
      }
      case "confirming": {
        const sessionId = run.confirmation?.sessionId;
        if (sessionId) await provider.expireRunConfirmation(sessionId);
        const page = sessionId ? await provider.runConfirmation(sessionId) : null;
        settled = page?.status === "complete" && page.paymentIntentId ? await refund(run, page.paymentIntentId, request.reason) : await abandon(run);
        break;
      }
      default:
        return run;
    }
    if (settled) return settled;
    run = await runs.run(userId, run.runId);
  }
  if (!run) throw new Error("The run's record is gone");
  throw new Error("The run's record kept changing under the request");
}
