import { msg } from "../shared/i18n";
import { clipboard, ipcMain, shell, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import path from "node:path";
import { type AuthView, type BusinessPanelView, type DevicesView, type NewPromotion, type PlanView, type PromotionsPanelView, type RewardsView, type RunPaymentView, type SessionView, SITE_REQUEST_STATUSES, type SiteRequestStatus, type SwitchQuoteView, type TestersView, type UpgradeAction, type UpgradeView } from "../shared/types";
import { type AccountDataService, DELETED_NOTICE } from "./api/accountDataService";
import type { AdminService, SiteRequestService } from "./api/adminService";
import type { AuthService } from "./api/authService";
import type { BusinessService } from "./api/businessService";
import type { DeviceService } from "./api/deviceService";
import { type LimitsService, settingsOf } from "./api/limitsService";
import type { PromotionService } from "./api/promotionService";
import type { RewardsService } from "./api/rewardsService";
import type { RunService } from "./api/runService";
import type { SessionService } from "./api/sessionService";
import { type SubscriptionService, UNKNOWN_PLAN } from "./api/subscriptionService";
import type { TesterService } from "./api/testerService";
import type { UpgradeService } from "./api/upgradeService";
import { writeAtomic } from "./files";

const UPGRADE_ACTIONS: readonly UpgradeAction[] = ["subscribe", "switch", "resubscribe", "fix-payment", "manage", "update-card", "confirm-payment"];

/** A value the renderer sent, as the text it should be: anything else is empty. */
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/**
 * The sidebar's Account card (docs/aws-architecture.md, "Signing in"), from its own page only
 * (`fromSidebar`): narrow calls that each answer an AuthView, never a token. A password or a
 * password reset's code crosses from the renderer once, to the step it was typed for; so do Change
 * email's password and the code emailed to the new address. Changes no request answered (a
 * sign-in that ended) are pushed to it. And the account's plan and state, asked of the backend
 * when the card shows a signed-in account: "unknown" offline, as nothing waits on it. And this
 * computer as one of the account's devices, registered when the card shows a signed-in account
 * with its terms accepted, within the plan's computers: the account's computers, removing one.
 * The plan as the backend says it after a refused request is pushed too. And the Subscribe, Switch,
 * Resubscribe, Fix payment, Manage, Update card and Confirm payment buttons, which all lead to
 * UpgradeService: Stripe's pages, in the browser. `changed` hears every account view, answered or pushed: a sign-in, a sign-out, the
 * terms accepted; `canSignOut` throws why signing out must wait (a run going on). And the owner's testers, for the Admin view's Testers panel, which the sidebar
 * offers only when the backend says the account is the owner's: the backend refuses them for any
 * other, whatever the sidebar asks.
 */
export function registerAccountIpc(
  fromSidebar: (event: IpcMainInvokeEvent | IpcMainEvent) => void,
  send: (view: AuthView) => void,
  auth: () => AuthService,
  subscription: () => SubscriptionService,
  devices: () => DeviceService,
  sendDevices: (view: DevicesView) => void,
  sendPlan: (view: PlanView) => void,
  upgrade: () => Pick<UpgradeService, "view" | "start" | "quote">,
  testers: () => TesterService,
  sendTesters: (view: TestersView) => void,
  changed: (view: AuthView) => void = () => undefined,
  canSignOut: () => void = () => undefined,
): void {
  let watching = false;
  const handle = (channel: string, work: (...args: unknown[]) => Promise<AuthView> | AuthView) =>
    ipcMain.handle(channel, async (event, ...args: unknown[]) => {
      fromSidebar(event);
      if (!watching) {
        watching = true;
        auth().onChange((view) => {
          send(view);
          changed(view);
        });
      }
      const view = await work(...args);
      changed(view);
      return view;
    });
  handle("auth:get", () => auth().current());
  handle("auth:sign-up", (email, password, agreed, referralCode) => auth().signUp(text(email), text(password), agreed === true, text(referralCode)));
  handle("auth:resend", () => auth().resendCode());
  handle("auth:sign-in", (email, password) => auth().signIn(text(email), text(password)));
  handle("auth:new-password", (password) => auth().setNewPassword(text(password)));
  handle("auth:mfa", (code) => auth().submitMfaCode(text(code)));
  handle("auth:forgot", (email) => auth().forgotPassword(text(email)));
  handle("auth:reset", (code, password) => auth().resetPassword(text(code), text(password)));
  handle("auth:accept-terms", () => auth().acceptTerms());
  handle("auth:sign-out", () => {
    canSignOut();
    return auth().signOut();
  });
  handle("auth:cancel", () => auth().cancel());
  handle("auth:email-start", (email, password, code) => auth().startEmailChange(text(email), text(password), text(code)));
  handle("auth:email-resend", () => auth().resendEmailCode());
  handle("auth:email-confirm", (code) => auth().confirmEmailChange(text(code)));
  handle("auth:email-cancel", () => auth().cancelEmailChange());
  let watchingPlan = false;
  ipcMain.handle("plan:get", (event): Promise<PlanView> => {
    fromSidebar(event);
    if (!watchingPlan) {
      watchingPlan = true;
      subscription().onChange(sendPlan);
    }
    return subscription()
      .current({ timeoutMs: 5000, retries: 1 })
      .catch(() => UNKNOWN_PLAN);
  });
  let watchingDevices = false;
  const device = (channel: string, work: (...args: unknown[]) => Promise<DevicesView>) =>
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      fromSidebar(event);
      if (!watchingDevices) {
        watchingDevices = true;
        devices().onChange(sendDevices);
      }
      return work(...args);
    });
  device("devices:get", () => devices().current());
  device("devices:remove", (installationId) => devices().removeComputer(text(installationId)));
  ipcMain.handle("upgrade:get", (event): UpgradeView => {
    fromSidebar(event);
    return upgrade().view();
  });
  ipcMain.handle("upgrade:start", (event, action: unknown, plan: unknown, interval: unknown): Promise<UpgradeView> => {
    fromSidebar(event);
    if (!UPGRADE_ACTIONS.includes(action as UpgradeAction)) return Promise.resolve(upgrade().view());
    return upgrade().start(action as UpgradeAction, plan === "pro" || plan === "run" || plan === "business" ? plan : undefined, interval === "month" || interval === "year" ? interval : undefined);
  });
  ipcMain.handle("upgrade:quote", (event): Promise<SwitchQuoteView | null> => {
    fromSidebar(event);
    return upgrade().quote();
  });
  let watchingTesters = false;
  const tester = (channel: string, work: (...args: unknown[]) => Promise<TestersView>) =>
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      fromSidebar(event);
      if (!watchingTesters) {
        watchingTesters = true;
        testers().onChange(sendTesters);
      }
      return work(...args);
    });
  tester("testers:get", () => testers().current());
  tester("testers:invite", (email, endsAt, limits) => testers().invite(text(email), typeof endsAt === "string" && endsAt ? endsAt : null, settingsOf(limits)));
  tester("testers:cancel", (userId) => testers().cancel(text(userId)));
  tester("testers:dismiss-password", async () => testers().dismissPassword());
  // The temporary password shown, copied by the main process, which holds it: the renderer only asks.
  ipcMain.handle("testers:copy-password", (event): boolean => {
    fromSidebar(event);
    const password = testers().issuedPassword();
    if (password) clipboard.writeText(password);
    return !!password;
  });
  ipcMain.on("auth:open", (event, document: unknown) => {
    fromSidebar(event);
    const url = document === "terms" || document === "privacy" ? auth().documentUrl(document) : null;
    if (url) void shell.openExternal(url);
  });
}

/**
 * The owner's OneProfile Business accounts (businessService.ts), for the Admin view's Business
 * panel, from the sidebar's own page only, which offers it only when the backend says the account is
 * the owner's: the backend refuses every one of these for any other, whatever the sidebar asks. The
 * temporary password shown is copied by the main process, which holds it: the renderer only asks.
 */
export function registerBusinessIpc(fromSidebar: (event: IpcMainInvokeEvent | IpcMainEvent) => void, business: () => BusinessService, send: (view: BusinessPanelView) => void): void {
  let watching = false;
  const handle = (channel: string, work: (...args: unknown[]) => Promise<BusinessPanelView> | BusinessPanelView) =>
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      fromSidebar(event);
      if (!watching) {
        watching = true;
        business().onChange(send);
      }
      return work(...args);
    });
  const cents = (value: unknown): number => (typeof value === "number" ? value : Number.NaN);
  handle("business:get", () => business().current());
  handle("business:invite", (email, priceCents, note, limits) => business().invite(text(email), cents(priceCents), text(note), settingsOf(limits)));
  handle("business:price", (userId, priceCents) => business().changePrice(text(userId), cents(priceCents)));
  handle("business:end", (userId, when) => business().end(text(userId), when === "now" ? "now" : "period_end"));
  handle("business:dismiss-password", () => business().dismissPassword());
  ipcMain.handle("business:copy-password", (event): boolean => {
    fromSidebar(event);
    const password = business().issuedPassword();
    if (password) clipboard.writeText(password);
    return !!password;
  });
}

/**
 * The owner's Admin figure panels (adminService.ts): the overview, the runs, how sites went in
 * customers' runs (each site's file opened on GitHub), the customers, the sites customers asked for
 * and the problems they reported, each asked of the backend as its panel opens,
 * a requested site's status set, an account's limits set (limitsService.ts), and a report read
 * whole or saved as a file the owner chooses (`save`); and suggesting a site, for any signed-in
 * account. From the sidebar's own page only: the backend refuses the owner's for any other account.
 */
export function registerAdminIpc(
  fromSidebar: (event: IpcMainInvokeEvent | IpcMainEvent) => void,
  admin: () => Pick<AdminService, "overview" | "runs" | "siteProblems" | "customers" | "siteRequests" | "setSiteRequestStatus" | "reports" | "report">,
  siteRequests: () => Pick<SiteRequestService, "suggest">,
  save: (name: string, text: string) => Promise<string | null>,
  limits: () => Pick<LimitsService, "set">,
  /** The Site problems panel's sites: each one's name, where this app has it, and its file opened on GitHub. */
  sites: { name(siteId: string): string | null; open(siteId: string): void },
): void {
  const handle = (channel: string, work: (...args: unknown[]) => Promise<unknown>) =>
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      fromSidebar(event);
      return work(...args);
    });
  handle("admin:overview", () => admin().overview());
  handle("admin:runs", () => admin().runs());
  handle("admin:site-problems", (test) => admin().siteProblems(test === true, (siteId) => sites.name(siteId)));
  ipcMain.on("admin:site-file", (event, siteId: unknown) => {
    fromSidebar(event);
    if (typeof siteId === "string") sites.open(siteId);
  });
  handle("admin:customers", () => admin().customers());
  handle("admin:limits", async (userId, settings) => {
    const asked = settingsOf(settings);
    if (!asked) throw new Error(msg("Choose each limit from its list."));
    return limits().set(text(userId), asked);
  });
  handle("admin:site-requests", () => admin().siteRequests());
  handle("admin:site-request-status", (domain, status) => admin().setSiteRequestStatus(text(domain), (SITE_REQUEST_STATUSES.includes(status as SiteRequestStatus) ? status : "") as SiteRequestStatus));
  handle("sites:suggest", (name, url, note) => siteRequests().suggest(text(name), text(url), text(note)));
  handle("admin:reports", () => admin().reports());
  handle("admin:report", (reportId) => admin().report(text(reportId)));
  handle("admin:report-save", async (reportId) => {
    const report = await admin().report(text(reportId));
    return save(`OneProfile-report-${report.reportId.slice(0, 8).toUpperCase()}.json`, `${JSON.stringify(report, null, 2)}\n`);
  });
}

/**
 * The account's one session at a time (sessionService.ts), for the "In use on another computer"
 * screen and the Account card, from the sidebar's own page only: the session as this computer
 * stands with it, "Use it here instead", which moves the session here, and the screen closed or
 * opened again. Nothing is sent to it but the view. Its changes are pushed to the sidebar by main.ts, which also stops runs as it goes.
 */
export function registerSessionIpc(fromSidebar: (event: IpcMainInvokeEvent | IpcMainEvent) => void, session: () => SessionService): void {
  const handle = (channel: string, work: (...args: unknown[]) => Promise<SessionView> | SessionView) =>
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      fromSidebar(event);
      return work(...args);
    });
  handle("session:get", () => session().current());
  handle("session:take-over", () => session().takeOver());
  handle("session:dismiss", () => session().dismiss());
  handle("session:show", () => session().show());
}

/**
 * Why the last OneProfile Run run couldn't be paid for (RunService.payment), for the Account card's
 * panel: asked from the sidebar's own page only, and each change pushed (`send`) once asked.
 */
export function registerRunPaymentIpc(fromSidebar: (event: IpcMainInvokeEvent | IpcMainEvent) => void, runs: () => RunService, send: (view: RunPaymentView | null) => void): void {
  let watching = false;
  ipcMain.handle("runs:payment", (event): RunPaymentView | null => {
    fromSidebar(event);
    if (!watching) {
      watching = true;
      runs().onPayment(send);
    }
    return runs().payment();
  });
}

/**
 * The account's referral link and credits, and its OneProfile Run promo code (rewardsService.ts),
 * for the Account card, from the sidebar's own page only: a friend's code entered, a promo code
 * redeemed, and the link copied by the main process, which holds it. Each change pushed (`send`)
 * once asked.
 */
export function registerRewardsIpc(fromSidebar: (event: IpcMainInvokeEvent | IpcMainEvent) => void, rewards: () => RewardsService, send: (view: RewardsView) => void): void {
  let watching = false;
  const handle = (channel: string, work: (...args: unknown[]) => Promise<RewardsView>) =>
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      fromSidebar(event);
      if (!watching) {
        watching = true;
        rewards().onChange(send);
      }
      return work(...args);
    });
  handle("rewards:get", () => rewards().current());
  handle("rewards:referral", (code) => rewards().enterReferralCode(text(code)));
  handle("rewards:promotion", (code) => rewards().redeemPromotion(text(code)));
  ipcMain.handle("rewards:copy-link", (event): boolean => {
    fromSidebar(event);
    const link = rewards().link();
    if (link) clipboard.writeText(link);
    return !!link;
  });
}

/**
 * The owner's promo codes (promotionService.ts), for the Admin view's Promotions panel, from the
 * sidebar's own page only, which offers it only when the backend says the account is the owner's:
 * the backend refuses every one of these for any other, whatever the sidebar asks.
 */
export function registerPromotionsIpc(fromSidebar: (event: IpcMainInvokeEvent | IpcMainEvent) => void, promotions: () => PromotionService, send: (view: PromotionsPanelView) => void): void {
  let watching = false;
  const handle = (channel: string, work: (...args: unknown[]) => Promise<PromotionsPanelView>) =>
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      fromSidebar(event);
      if (!watching) {
        watching = true;
        promotions().onChange(send);
      }
      return work(...args);
    });
  const whole = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
  handle("promotions:get", () => promotions().current());
  handle("promotions:create", (asked) => {
    const request = (asked ?? {}) as Record<string, unknown>;
    const promotion: NewPromotion = {
      code: text(request.code),
      percentOff: whole(request.percentOff),
      amountOffCents: whole(request.amountOffCents),
      duration: request.duration === "repeating" ? "repeating" : "once",
      months: whole(request.months),
      lastDay: text(request.lastDay) || null,
      maxRedemptions: whole(request.maxRedemptions),
    };
    return promotions().create(promotion);
  });
  handle("promotions:end", (id) => promotions().end(text(id)));
}

/** What the account's data IPC works with: the service, the save dialog, and what main does of the account here. */
export interface DataIpcDeps {
  data(): AccountDataService;
  /** Where to save the file named `name`, as the user picks in the system's dialog (or a --snapshot's file); null where they cancel. */
  save(name: string): Promise<string | null>;
  /** Throws why the account can't be deleted now: a run going on, as signing out can't. */
  canDelete(): void;
  /** The signed-in account's user id. */
  userId(): string | null;
  /** A deleted account's profiles on this computer, once it is signed out: deleted with `remove`, or else kept for the next account. What became of them, in words, or "" when it had none here. */
  profilesAfter(userId: string, remove: boolean): Promise<string>;
  /** Says `notice` on the card (AuthService.tell). */
  tell(notice: string): void;
}

/**
 * The Account card's Your data line (accountDataService.ts), from the sidebar's own page only:
 * Download, which saves everything the backend holds about the account as a JSON file where the
 * user picks; and Delete account, with the password typed again (and the authenticator's code, if
 * the account asks for it), and whether this computer's profiles of the account go too. Once
 * deleted, the sign-in here has ended (the window loads the sign-in screen again), then the
 * profiles are deleted or kept, and the card says which. The password crosses once, to the proof.
 */
export function registerDataIpc(fromSidebar: (event: IpcMainInvokeEvent | IpcMainEvent) => void, deps: DataIpcDeps): void {
  ipcMain.handle("account:download-data", async (event): Promise<{ file: string } | null> => {
    fromSidebar(event);
    const data = await deps.data().download();
    const picked = await deps.save(`OneProfile account data ${new Date().toISOString().slice(0, 10)}.json`);
    if (!picked) return null;
    const file = path.extname(picked) ? picked : `${picked}.json`;
    try {
      writeAtomic(file, `${JSON.stringify(data, null, 2)}\n`);
    } catch (err) {
      throw new Error(msg("Your data couldn't be saved in {folder} ({problem}). Choose another folder.", { folder: path.dirname(file), problem: (err as NodeJS.ErrnoException).code ?? String(err) }), { cause: err });
    }
    return { file: path.basename(file) };
  });
  ipcMain.handle("account:delete", async (event, password: unknown, code: unknown, removeProfiles: unknown): Promise<{ state: "deleted" | "code" }> => {
    fromSidebar(event);
    deps.canDelete();
    const userId = deps.userId();
    if (!userId) throw new Error(msg("Sign in first."));
    if ((await deps.data().deleteAccount(text(password), text(code))) === "code") return { state: "code" };
    deps.tell([DELETED_NOTICE, await deps.profilesAfter(userId, removeProfiles === true)].filter(Boolean).join(" "));
    return { state: "deleted" };
  });
}
