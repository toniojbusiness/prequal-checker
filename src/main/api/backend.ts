import path from "node:path";
import { registryOf } from "../catalog";
import type { Vault } from "../profiles";
import type { ScrubContext } from "../report";
import { AccessGate } from "./accessGate";
import { AccountDataService } from "./accountDataService";
import { AdminService, SiteRequestService } from "./adminService";
import { ApiClient } from "./apiClient";
import { BackupService } from "./backupService";
import { AuthService } from "./authService";
import { BusinessService } from "./businessService";
import { type BackendConfig, builtBackend } from "./config";
import type { Me } from "./contract";
import { DeviceService } from "./deviceService";
import { LimitsService } from "./limitsService";
import { machineKeyReader } from "./machineKey";
import { PhoneService } from "./phoneService";
import { ProfileService } from "./profileService";
import { ReportService } from "./reportService";
import { PromotionService } from "./promotionService";
import { RewardsService } from "./rewardsService";
import { RunService } from "./runService";
import { SessionService } from "./sessionService";
import { SiteOutcomeService } from "./siteOutcomeService";
import { SitesService } from "./sitesService";
import { agreesToOutcomes } from "./terms";
import { StatusService } from "./statusService";
import { SubscriptionService } from "./subscriptionService";
import { TesterService } from "./testerService";
import { UpdateGate } from "./updateGate";
import { UpgradeService } from "./upgradeService";

export interface BackendOptions {
  /** Where the installation id and the sign-in are kept: the app's real userData, which command-line, --isolated and spool runs share. */
  userData: string;
  /** What encrypts the sign-in: the OS key (safeStorage), as the profiles' files are. */
  vault: Vault;
  /** The app's version, in the requests' User-Agent and X-App-Version. */
  appVersion: string;
  /** The backend to use: the one the build was made for, by default. */
  config?: BackendConfig;
  /** This computer's machine key: the operating system's machine id's (machineKey.ts), by default. */
  machineKey?: () => Promise<string | null>;
  /** This computer's name, for the account's list of computers: its own (deviceService.ts), by default. */
  computerName?: () => Promise<string>;
  /** Where a site catalog that wasn't taken, and why, is told (sitesService.ts). */
  log?: (line: string) => void;
  /** Whether a site's run (or a YOLO run) is going: a trial's last sign-ups finish before the gate shows the plan choice (accessGate.ts). */
  busy?: () => boolean;
  /** What a site outcome's reason is scrubbed of as it is sent (report.ts' scrub): every value saved on the computer, the account's email. None: nothing but the shapes scrub knows. */
  scrubContext?: () => ScrubContext;
  /** Whether Help improve sites is on (improveSites.ts): site outcomes are sent only while it is, and the account agreed to them. None: on. */
  improveSites?: () => boolean;
  /** Opens a page in the system's browser (Stripe's, for the billing buttons): Electron's shell.openExternal, from main. */
  openUrl?: (url: string) => Promise<void>;
  fetch?: typeof fetch;
}

/**
 * The app's backend (docs/aws-architecture.md) and every part of the app that talks to it, a
 * service a file: signing in, the subscription, this installation and the account's devices, the
 * session, the site catalog, profiles, OneProfile Run's runs, referrals and promo codes, the owner's testers, Business accounts and promo codes, problem reports, sites' outcomes, the status line,
 * and the gate the app opens through (accessGate.ts): an account signed in, that the backend let in
 * within the last day. Nothing here runs until asked.
 *
 * Any answer that says this computer was removed from the account (403 device_removed, or GET /me's
 * device REMOVED) signs it out here, whichever service asked. Any other refusal of the account
 * (its terms, its state, this computer not yet one of its devices) asks the backend
 * again what the account is, so the Account card says it: the card only explains the backend's
 * answers, and never decides or unlocks anything itself. One that says another computer took
 * the account's session over (409 session_taken_over) tells the session; one that says the account
 * was deleted (401 account_deleted, from another computer) signs it out here, forgetting its
 * device; a route that needs the session (403 session_required) has it taken, and is asked again.
 * One that says this version is
 * older than the environment serves (426 update_required), as GET /health's minimum may too, tells
 * the update gate (updateGate.ts).
 */
export class Backend {
  readonly config: BackendConfig;
  readonly auth: AuthService;
  /** Null while the build names no backend. */
  readonly api: ApiClient | null;
  readonly subscription: SubscriptionService;
  /** Whether the app opens: an account signed in that the backend let in within the last day. */
  readonly gate: AccessGate;
  readonly device: DeviceService;
  readonly session: SessionService;
  readonly sites: SitesService;
  readonly profiles: ProfileService;
  readonly runs: RunService;
  readonly testers: TesterService;
  readonly business: BusinessService;
  /** The owner's figures: accounts, revenue, the sites customers ask for. */
  readonly admin: AdminService;
  readonly limits: LimitsService;
  /** Suggesting a site, for any signed-in account. */
  readonly siteRequests: SiteRequestService;
  /** Reporting a problem, signed in or not. */
  readonly reports: ReportService;
  /** Telling the backend how each site of a customer's runs ended, for the owner's Site problems panel (main.ts decides which runs). */
  readonly outcomes: SiteOutcomeService;
  readonly rewards: RewardsService;
  readonly promotions: PromotionService;
  /** The account's data downloaded, and the account deleted. */
  readonly data: AccountDataService;
  readonly status: StatusService;
  readonly upgrade: UpgradeService;
  /** The account's backup of its profiles, sealed on this computer (backupSync.ts decides when). */
  readonly backup: BackupService;
  /** This computer's paired phones and the relay to them (src/main/phone/remote.ts decides what it says). */
  readonly phone: PhoneService;
  /** Whether the backend still serves this version of the app. */
  readonly updates: UpdateGate;

  constructor(options: BackendOptions) {
    this.config = options.config ?? builtBackend();
    const userAgent = `OneProfile/${options.appVersion} (${process.platform}; ${process.arch})`;
    this.updates = new UpdateGate({ appVersion: options.appVersion, recheck: () => this.status.check() });
    this.auth = new AuthService({
      config: this.config,
      file: path.join(options.userData, "auth.json"),
      vault: options.vault,
      api: () => this.api,
      userAgent,
      beforeSignOut: () => this.session.end(),
      referred: (code) => this.rewards.enterReferralCode(code),
    });
    this.api =
      this.config.state === "configured"
        ? new ApiClient({
            baseUrl: this.config.apiUrl,
            token: () => this.auth.accessToken(),
            installationId: () => this.device.installationId(),
            machineKey: options.machineKey ?? machineKeyReader(),
            userAgent,
            appVersion: options.appVersion,
            observe: (answer) => {
              const { path, code, body } = answer;
              if (code === "update_required") this.updates.refused(answer.details?.minimumVersion);
              else if (code === "device_removed" || (path === "/me" && (body as Me | undefined)?.device?.status === "REMOVED")) this.auth.removedHere();
              else if (code === "signed_out") this.auth.signedOutByReset();
              else if (code === "account_deleted") this.auth.accountDeleted();
              else if (code) this.refused(path, code);
              this.session.observe(answer);
            },
            retake: () => this.session.ensure(),
            ...(options.fetch ? { fetch: options.fetch } : {}),
          })
        : null;
    // The signed-out problem report's: no token, nothing of an account.
    const open = this.config.state === "configured" ? new ApiClient({ baseUrl: this.config.apiUrl, userAgent, appVersion: options.appVersion, ...(options.fetch ? { fetch: options.fetch } : {}) }) : null;
    this.subscription = new SubscriptionService(this.api, this.auth);
    this.gate = new AccessGate({ auth: this.auth, subscription: this.subscription, config: this.config, file: path.join(options.userData, "access-check.bin"), vault: options.vault, ...(options.busy ? { busy: options.busy } : {}) });
    this.device = new DeviceService(options.userData, this.api, { signedIn: () => this.auth.signedIn(), appVersion: options.appVersion, ...(options.computerName ? { label: options.computerName } : {}) });
    this.testers = new TesterService(this.api, () => this.auth.signedIn());
    this.business = new BusinessService(this.api, () => this.auth.signedIn());
    this.admin = new AdminService(this.api, () => this.auth.signedIn());
    this.limits = new LimitsService(this.api, () => this.auth.signedIn());
    this.siteRequests = new SiteRequestService(this.api);
    this.reports = new ReportService(this.api, open, { signedIn: () => this.auth.signedIn(), installationId: () => this.device.installationId() });
    this.outcomes = new SiteOutcomeService(this.api, {
      signedIn: () => this.auth.signedIn(),
      allowed: () => agreesToOutcomes(this.auth.acceptedTerms()) && (options.improveSites?.() ?? true),
      app: { version: options.appVersion, platform: process.platform === "darwin" || process.platform === "win32" ? process.platform : "linux" },
      context: options.scrubContext ?? (() => ({ secrets: [], home: "" })),
      ...(options.log ? { log: options.log } : {}),
    });
    this.rewards = new RewardsService(this.api, this.subscription, () => this.auth.signedIn());
    this.promotions = new PromotionService(this.api, () => this.auth.signedIn());
    this.data = new AccountDataService(this.api, this.auth);
    this.session = new SessionService(this.api, { signedIn: () => this.auth.signedIn() });
    // Signed out, however (here, elsewhere, or removed), the devices, testers, Business accounts, rewards, promo codes, session and site outcomes waiting are another account's.
    this.auth.onChange((view) => {
      if (view.email) return;
      this.device.reset();
      this.testers.reset();
      this.business.reset();
      this.rewards.reset();
      this.promotions.reset();
      this.session.reset();
      this.runs.reset();
      this.outcomes.reset();
    });
    // The session is taken once this computer is one of the account's: as the app starts, and after a sign-in.
    this.device.onChange((view) => {
      if (view.state === "active") void this.session.start();
    });
    this.sites = new SitesService({
      api: this.api,
      config: this.config,
      dir: path.join(options.userData, "catalog"),
      vault: options.vault,
      account: () => this.auth.userId(),
      load: (code) => registryOf(code, "The site catalog"),
      ...(options.log ? { log: options.log } : {}),
      ...(options.fetch ? { fetch: options.fetch } : {}),
    });
    this.profiles = new ProfileService(this.api, () => this.auth.signedIn(), () => this.auth.userId());
    this.runs = new RunService(options.userData, this.api, { signedIn: () => this.auth.signedIn(), plan: () => this.subscription.last().plan, billed: () => void this.subscription.refresh() });
    this.status = new StatusService(this.config, this.api, (minimum) => this.updates.told(minimum));
    this.backup = new BackupService(this.api, options.fetch);
    this.phone = new PhoneService(this.api);
    this.upgrade = new UpgradeService({
      api: this.api,
      signedIn: () => this.auth.signedIn(),
      openUrl: options.openUrl ?? (async () => Promise.reject(new Error("This process has no browser to open"))),
      subscription: this.subscription,
      runConfirmation: () => this.runs.confirmationUrl(),
    });
  }

  /**
   * A request refused for the account (docs/api-contract.md, "Account checks"): what the account
   * is now is asked again, for the card. The device routes' own refusals are DeviceService's to show.
   */
  private refused(path: string, code: string): void {
    if (code === "terms_required") this.auth.termsRefused();
    if (code === "terms_required" || code === "account_disabled" || code === "account_expired") void this.subscription.refresh();
    if ((code === "review_required" || code === "device_unregistered") && !path.startsWith("/devices")) void this.device.current();
  }
}
