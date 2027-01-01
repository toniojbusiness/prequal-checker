import { started } from "./startup";
import { APP_ID, PRODUCT_NAME, STORAGE_NAME } from "./identity";
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, Notification, powerMonitor, powerSaveBlocker, safeStorage, session, shell, WebContentsView, type IpcMainEvent, type IpcMainInvokeEvent, type Session, type WebContents } from "electron";
import { MacUpdater, NsisUpdater } from "electron-updater";
import { AsyncLocalStorage } from "node:async_hooks";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type AdminFetched, type AuthView, type ImproveSitesView, type BackendStatus, type BusinessPanelView, type GmailProfile, type GmailStatus, type PromotionsPanelView, type RewardsView, type CustomerRow, type OverviewFigures, type RunsFigures, type SiteOutcomeKind, type SiteProblem, type SiteProblemsFigures, type SwitchQuoteView, type SiteRequestRow, type ReportDetail, type ReportRow, type DevicesView, type GateView, type PlanView, type ProfileClaimView, type RunPaymentView, type SitesView, type HealthCheck, type HealthOutcome, type HealthPlan, type HealthSite, type HealthView, type CleanupSummary, type InboxCleanupView, type SenderUnsubscribe, type BackupView, inSection, NEEDS, needOf, needsYou, REVEALABLE, type Revealable, SIDEBAR_WIDTH, type Need, type PanelStatus, type PasswordVariant, type Profile, type ProfileInput, type ProfileLimit, type ProfileProgress, type ProfilesView, type ProfileView, type RunState, type RunStatus, type Schedule, type ScheduledPass, type ScheduledRun, type ScheduleView, type SessionView, SITE_SECTIONS, type SiteInfo, type SiteRecord, type SiteSection, type TestersView, type NoticeView, type OfferedAnswer, type WhatsNewView, type WelcomeOffersView, type UpdateRequiredView, type UpdateView, type PhoneView, EVERYTHING, sectionKind, type ResumePlan, type YoloGroupView, type YoloPlan, type YoloRun, type YoloScope, type YoloShare, type YoloSite, type YoloStart, type YoloState, yoloLeft } from "../shared/types";
import { background, chromiumSwitches, keepInBackground, showInBackground, userLaunch } from "./background";
import { adapters, findAdapter, isAllowedUrl, type SiteRegistry, sitePlatform, useSites } from "./adapters";
import { registerAccountIpc, registerAdminIpc, registerBusinessIpc, registerDataIpc, registerPromotionsIpc, registerRewardsIpc, registerRunPaymentIpc, registerSessionIpc } from "./account";
import { LOCKED, UNREACHABLE } from "./api/accessGate";
import { type AdminService, type SiteRequestService, UNKNOWN as ADMIN_UNKNOWN } from "./api/adminService";
import type { LimitsService } from "./api/limitsService";
import { TRIAL_USED_UP } from "./api/runService";
import { TELEGRAM_NOTICE } from "../shared/contact";
import { atProfileLimit, claimRefusal, NO_PROFILE_LIMIT, profileLimitNote, saveRefusal, TRIAL_SIGNUPS_ONLY } from "../shared/plan";
import { REMOVED_NOTICE } from "./api/authService";
import { Backend } from "./api/backend";
import { claimIdentity, type ClaimResult } from "./api/profileService";
import { type StartedRun, UNCHARGED } from "./api/runService";
import { builtBackend } from "./api/config";
import { computerName } from "./api/deviceService";
import { registerBackupIpc } from "./backupIpc";
import { BackupSync } from "./backupSync";
import { BUILD, HEALTH_EMAIL } from "./buildMode";
import { enterCode, followEmailedLink, LINK_OPENED, PASSWORD_SET } from "./adapters/emailed";
import { accountExistsSaid } from "./adapters/accountExists";
import { antiSpamSkip, cleantalkListedBy } from "./adapters/antiSpam";
import { beforeContinue, fillOrSignedIn, GLOBAL_BLOCKER_PROBE, handOffIfBlocked, parkedReason, requireSoftPullDisclosure } from "./adapters/guards";
import { isReviewOnly } from "./adapters/kit/rateCheck";
import { rateCheckMessage, reviewMessage, submittedMessage } from "./adapters/softPull";
import type { Adapter, AdapterContext, EmailReader, SubmitReport } from "./adapters/types";
import { accountResult, CodeQuotas, countsAccounts, quotaFile, type CodeResult, type QuotaState } from "./codeQuota";
import { checkOrder, HealthStore, healthFile, healthProfile, minutesFor } from "./healthCheck";
import { runHealthCheck } from "./healthRunner";
import { Cdp, DEEP, readPage } from "./cdp";
import { explore, parseSteps, type ExplorePage } from "./explore";
import { whyNotSaved, writeAtomic } from "./files";
import { withSitePassword } from "./adapters/passwords";
import { HOLDS_VALUE, redactor, siteSays } from "./adapters/redact";
import { scanPage, type FillOutcome } from "./adapters/stepFiller";
import { WAIT_MS as EMAIL_WAIT_MS } from "./gmail/poll";
import { cleanupMessages, copyGmailClient, countMessagesFrom, forgetGmail, gmailChanged, gmailConnection, gmailReader, inboxKey, newestUnsubscribeLink, gmailSigningIn, registerGmailIpc, revokeGmailOf, welcomeMessages, wholeMessage } from "./gmail/gmail";
import { POLL_MS } from "./gmail/poll";
import { NO_GMAIL } from "../shared/gmailClient";
import { cleanupFile, cleanupSites, InboxCleanup, MESSAGES_PER_SITE } from "./inboxCleanup";
import { MESSAGES_PER_STORE, storeUrl, welcomeFile, WelcomeOffers, welcomeStores } from "./welcomeOffers";
import { oneClickUnsubscribe, pageUnsubscribe } from "./unsubscribe";
import { hiddenLane, type Lane } from "./lanes";
import { isDone, isSkipped, lastRecordsIn, savedLedger, SiteLedger } from "./ledger";
import { ONE_PER_PERSON_PLATFORMS, type OtherProfile, personAccount } from "./onePerPerson";
import { answersFromOthers } from "./sharedAnswers";
import { fixtureSites, overviewFixture, type SiteFixture } from "./fixtureSites";
import { siteCategory } from "./siteCategories";
import { outcomeOf } from "./siteOutcomes";
import { offerSiteUrl } from "../shared/offers";
import { ImproveSites } from "./improveSites";
import { agreesToOutcomes, agreesToWelcome } from "./api/terms";
import { isSimpleSignup, needsSsn } from "./simpleSignups";
import { missingReason } from "./adapters/questions";
import { checkProfile } from "./profileCheck";
import type { ProfileCheck, ProfileCheckAsk } from "../shared/profileCheck";
import { BLOCK_PAGE, NETWORK_BLOCKS } from "./walls";
import { blockedNavigation, pageAddress, watchReplies } from "./siteReplies";
import { firstPartyOnlyRefusal, readBlockedHosts, registrableDomain, RequestFilter } from "./requestFilter";
import { answerSiteQuestion, loadProfile, profileToSave, recordSiteQuestions, rememberAnswer, saveProfile, toView, validateProfile } from "./profile";
import { endRunFolder, makeRunFolder, sweepRunFolders } from "./isolated";
import { sealMoveFile } from "./moveFile";
import { answerMoveDialogs, forgetMoveFile, registerMoveFileIpc } from "./moveFileIpc";
import { logFiles, osName, type ReportBody, type ScrubContext } from "./report";
import { registerReportIpc } from "./reportIpc";
import { accountProfileStores, activeProfileId, addProfile, copyProfiles, deleteProfile, forgetAccountProfiles, onProfilesWritten, openProfiles, profileDir, profileId, profilePartition, profilesAccount, profilesContent, profilesHere, profilesView, profileStore, profileVault, renameProfile, savedValuesHere, switchProfile, useAccount, VAULT_UNAVAILABLE, withProfile, withProfileId, type Vault } from "./profiles";
import { KEEP, pruneUserData, sizeOfAsync } from "./retention";
import { announceRunner, liveRunner, runnerView } from "./runnerPresence";
import { plainOf, readResult, writeSealed } from "./sealed";
import { sealUserData, YOLO_RUN } from "./sealing";
import { checkSchedule, dueAt, GRACE_MS, nextDue, parallelHere, RETRY_AFTER_MS, runScheduled, ScheduleStore, scheduleFile, timeAfter, type ScheduleRecord } from "./schedule";
import { siteFrom } from "./siteBundles";
import type { PhoneShare, RunningView, YoloPlanView } from "../shared/phoneProtocol";
import { type HostSnapshot, type PromptHandle, RemoteControl } from "./phone/remote";
import { finishedSummary, lastEnded, lastRunOf, questionsOf, resultsOf, scheduleWhat, scopeTitle, siteRunning, yoloRunning } from "./phone/snapshot";
import { PhoneStore } from "./phone/store";
import { qrCode, qrPath } from "./phone/qr";
import { PACE, Spool, SPOOL_MAX_PARALLEL, type SpoolEntry, type SpoolJob } from "./spool";
import { followTheme, isTheme, loadTheme, saveTheme, windowBackground } from "./theme";
import { t, isLanguage, language, localize, mark, msg, msgn, setLanguage, tr } from "../shared/i18n";
import { addDesktopCatalogs, DESKTOP_CATALOGS } from "../shared/locales";
import { loadLanguage, saveLanguage } from "./language";
import { Notices } from "./notice";
import { historyNotes, recentNotes, usedBefore, WhatsNew } from "./whatsNew";
import { type Updater, Updates, updateMode } from "./updates";
import { bundleOf, MacSwapUpdater, startSwap, swapBlocker } from "./macUpdates";
import { APP_REQUIREMENT } from "./macSigning";
import { askKeychain, helperOf, keychainVault, stopAsking } from "./keychain";
import { focusKeychainScreen, keychainScreen } from "./keychainScreen";
import { keepOnPage, onPage, rememberBounds, savedBounds } from "./window";
import { MAX_PARALLEL, PLATFORM_SPACING_MS, QueueGroup, runQueue, sendersOf, START_SPACING_MS, WALL_SKIP_REASON, type Settled } from "./yoloQueue";
import { checkYoloStart, everythingOrder, isScope, planSections, startYolo } from "./yoloStart";

/** The value given after `flag` on the command line, if the flag is there. */
function option(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}

/**
 * The app's language (language.ts), for the main process's own words and the sidebar's: the saved
 * one, or the computer's. A --snapshot's is `--language <code>`'s (English by default), saved nowhere.
 */
function startLanguage(): void {
  addDesktopCatalogs();
  if (!process.argv.includes("--snapshot")) {
    loadLanguage();
    return;
  }
  const chosen = option("--language") ?? "en";
  if (!isLanguage(chosen)) throw new Error(`--language takes one of the app's languages, not "${chosen}"`);
  setLanguage(chosen);
}

/**
 * `--time-limit <s>` (540 by default): how long each --test-run site, or an --explore, may take.
 * The run is then stopped and reported as failed, so no run outlives its limit.
 */
const timeLimitMs = (() => {
  const value = option("--time-limit");
  if (value === undefined) return 540_000;
  const seconds = Number(value);
  if (!(seconds > 0)) throw new Error(`--time-limit takes a number of seconds, not "${value}"`);
  return seconds * 1000;
})();

/**
 * In `--test-run` mode a hand-off ends the run instead of waiting, so problems are
 * reported rather than left for a person; status lines also go to stdout.
 */
const testRun = process.argv.includes("--test-run");

/**
 * `--test-yolo <site>[,<site>...] [--shots <dir>] [--stop-after <n>]`: a YOLO run of just these
 * sites, all of one kind, clicked through the sidebar as a user would (see yoloUi). Every
 * run in it is a test run: a sign-up stops on its create button, so no account is made.
 */
const testYoloIds = option("--test-yolo")?.split(",").filter(Boolean);

/**
 * `--test-mode`: the app as usual, but every run in it, single or YOLO, is a test run, so
 * nothing is submitted or created. For trying the app, and its hand-offs, safely.
 */
const testMode = process.argv.includes("--test-mode");

/** Runs that never submit or create anything, and print their status lines. */
const trial = testRun || testYoloIds !== undefined || testMode;

/**
 * `--test-email <address>` (with a test flag only): test runs fill this email in place of the
 * saved profile's, which keeps its own. For sweeping the sites with an address no code goes to.
 */
const testEmail = (() => {
  const value = option("--test-email");
  if (value === undefined) return undefined;
  if (!trial) throw new Error("--test-email is for test runs: add --test-run, --test-yolo or --test-mode");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) throw new Error(`--test-email takes an email address, not "${value}"`);
  return value;
})();

/**
 * `--yolo <signup|prequal|site,...> --create-accounts [--resume]`: a real YOLO run from the
 * command line, of a section or of just these sites, clicked through the sidebar as --test-yolo
 * is (see yoloUi). Sign-ups in it create real accounts, and prequalifications are submitted where
 * their final page says the check is a soft pull, as in the app's own YOLO run, so it runs only with
 * --create-accounts and never with a test flag. Status lines go to stdout, profile values and
 * emails redacted.
 */
const realYolo = (() => {
  const value = option("--yolo");
  if (value === undefined) return undefined;
  if (trial) throw new Error("--yolo is a real run: it can't go with --test-run, --test-yolo or --test-mode");
  if (!process.argv.includes("--create-accounts")) throw new Error("--yolo creates real accounts and submits soft-pull prequalifications: add --create-accounts to run it");
  return value;
})();

/** --yolo's sites: its section's, once the sites are there (a customer build's come from its catalog, see sitesFor), or the ones it names. */
let realYoloIds = realYolo === undefined ? undefined : isKind(realYolo) ? [] : realYolo.split(",").filter(Boolean);

/**
 * `--health-check [<site>,<site>...]`: a health check (healthRunner.ts) clicked through the
 * sidebar as a user would (see healthUi), of every site or just these. Only a check of every site
 * counts for the sidebar's reminder.
 */
const healthIds = (() => {
  if (!process.argv.includes("--health-check")) return undefined;
  const value = option("--health-check");
  return value && !value.startsWith("--") ? value.split(",").filter(Boolean) : [];
})();

/**
 * `--yolo-spool <dir> (--create-accounts | --test-mode) [--parallel <n>] [--spool-guard <command>]`:
 * a spool runner (spool.ts), which runs on until SIGTERM, running the job files workers drop into
 * <dir>, each site in the profile its job names, `--parallel` of them at once (4 by default, up to
 * SPOOL_MAX_PARALLEL) across every profile. With --create-accounts its sign-ups create real
 * accounts and its prequalifications are submitted where their final page says the check is a soft
 * pull, as in --yolo; with --test-mode (and --isolated) every run is a test run. No job starts while
 * `--spool-guard`'s command exits 0, as data/pq-batches/captain-app-open.sh does while the
 * captain's own app is open. The first SIGTERM lets the running jobs end, then quits; a second
 * stops them.
 */
const spoolDir = (() => {
  const value = option("--yolo-spool");
  if (value === undefined) return undefined;
  if (!value || value.startsWith("--")) throw new Error("--yolo-spool takes the spool's folder");
  if (testRun || testYoloIds || realYoloIds) throw new Error("--yolo-spool runs on its own: it can't go with --test-run, --test-yolo or --yolo");
  if (!testMode && !process.argv.includes("--create-accounts")) throw new Error("--yolo-spool creates real accounts and submits soft-pull prequalifications: add --create-accounts to run it, or --test-mode for test runs");
  if (testMode && process.argv.includes("--create-accounts")) throw new Error("--yolo-spool runs real jobs with --create-accounts or test jobs with --test-mode, not both");
  return path.resolve(value);
})();

/** `--parallel <n>` for --yolo-spool. */
const spoolParallel = (() => {
  const value = option("--parallel");
  if (!spoolDir || value === undefined) return 4;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > SPOOL_MAX_PARALLEL) throw new Error(`--parallel takes a whole number from 1 to ${SPOOL_MAX_PARALLEL} for --yolo-spool, not "${value}"`);
  return n;
})();

/** A real run whose status lines are printed: --yolo's, or a real spool runner's. */
const realCli = realYoloIds !== undefined || (spoolDir !== undefined && !trial);

/** A spool runner's job, while its site runs: where the job's lines, page evidence and screenshot go. */
const spoolJob = new AsyncLocalStorage<{ say(line: string): void; evidence: string[]; screenshot: string }>();

/** A command-line run's line: to stdout, or a spool runner's to the job's log as well. */
function cliLog(line: string): void {
  const job = spoolJob.getStore();
  if (job) job.say(line);
  else console.log(line);
}

/** The sites a command-line YOLO run takes, test or real: a section's run of them leaves the rest out. */
let cliYoloIds = testYoloIds ?? realYoloIds;

/** --yolo's section, once the sites are there. */
function takeYoloSection(): void {
  if (realYolo === undefined || !isKind(realYolo)) return;
  realYoloIds = adapters.filter((a) => (a.kind ?? "prequal") === realYolo).map((a) => a.id);
  cliYoloIds = testYoloIds ?? realYoloIds;
}

/** `--gap <s>` (90 by default for --yolo, none for --test-yolo): how long a command-line YOLO run waits between sites. */
const cliGapMs = (() => {
  const value = option("--gap");
  if (value === undefined) return realYoloIds ? 90_000 : 0;
  const seconds = Number(value);
  if (!(seconds >= 0)) throw new Error(`--gap takes a number of seconds, not "${value}"`);
  return seconds * 1000;
})();

/**
 * `--parallel <n>` (1 by default, up to MAX_PARALLEL) for --yolo and --test-yolo: how many of its
 * sites the run takes at once, as the YOLO confirmation's "Sites at once" picks it.
 */
const cliParallel = (() => {
  const value = option("--parallel");
  if (!cliYoloIds || value === undefined) return 1;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > MAX_PARALLEL) throw new Error(`--parallel takes a whole number from 1 to ${MAX_PARALLEL} for a YOLO run, not "${value}"`);
  return n;
})();

/**
 * `--profile <name>`: the saved profile this run uses, by its name in the profile card's list (any
 * case), in place of the active one, which stays as it was. For --yolo, --test-run, --test-yolo
 * and the rest; the app opened with it starts on that profile.
 */
const profileName = (() => {
  const value = option("--profile");
  if (process.argv.includes("--profile") && (value === undefined || value.startsWith("--"))) throw new Error("--profile takes a profile's name");
  return value;
})();

/**
 * `--fixture-sites <n>` (with --snapshot only): the sidebar lists n made-up sites (fixtureSites),
 * with made-up outcomes for two profiles, in place of the real ones, to see it at scale.
 * `--overview-shot` (with --snapshot only): the app's own sites with made-up outcomes for two
 * made-up profiles (overviewFixture), for the Overview filled in (snapshotOverview).
 * `--ad-shots` (with --snapshot only): the same with every site done, and each feature's picture
 * for the product's advertising (snapshotAds), or with `--video` too, an ad video's frames (snapshotVideo).
 */
const fixtureCount = (() => {
  const value = option("--fixture-sites");
  if (value === undefined) return null;
  if (!process.argv.includes("--snapshot")) throw new Error("--fixture-sites is for --snapshot");
  const count = Number(value);
  if (!(Number.isInteger(count) && count > 0)) throw new Error(`--fixture-sites takes a number of sites, not "${value}"`);
  return count;
})();
const overviewShot = (() => {
  if (!process.argv.includes("--overview-shot")) return false;
  if (!process.argv.includes("--snapshot")) throw new Error("--overview-shot is for --snapshot");
  if (fixtureCount !== null) throw new Error("--overview-shot lists the app's own sites, not --fixture-sites");
  return true;
})();
const adShots = (() => {
  if (!process.argv.includes("--ad-shots")) return false;
  if (!process.argv.includes("--snapshot")) throw new Error("--ad-shots is for --snapshot");
  if (fixtureCount !== null || overviewShot) throw new Error("--ad-shots is a snapshot of its own, not with --fixture-sites or --overview-shot");
  return true;
})();
/** `--video` (with --snapshot --ad-shots only): the ad video's frames in place of the pictures (snapshotVideo). */
const adVideo = (() => {
  if (!process.argv.includes("--video")) return false;
  if (!adShots) throw new Error("--video is for --snapshot --ad-shots");
  return true;
})();
/** `--fps <n>` (30 by default, with --video only): the ad video's frames a second. */
const videoFps = (() => {
  const value = option("--fps");
  if (value === undefined) return 30;
  if (!adVideo) throw new Error("--fps is for --snapshot --ad-shots --video");
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 60) throw new Error(`--fps takes a whole number from 1 to 60, not "${value}"`);
  return n;
})();
/** `--scale <x>` (1.2 by default, with --video only): how many of the video's pixels each of its 1600 x 900 window's takes, 1.6 for 2560 x 1440. */
const videoScale = (() => {
  const value = option("--scale");
  if (value === undefined) return 1.2;
  if (!adVideo) throw new Error("--scale is for --snapshot --ad-shots --video");
  const x = Number(value);
  if (!(x >= 1 && x <= 3)) throw new Error(`--scale takes a number from 1 to 3, not "${value}"`);
  return x;
})();
let fixtureMade: SiteFixture | null | undefined;
/** The snapshot's made-up sites and outcomes, made once asked for (the app's sites are loaded by then), or null outside one. */
function fixture(): SiteFixture | null {
  if (fixtureMade === undefined) fixtureMade = fixtureCount !== null ? fixtureSites(fixtureCount) : overviewShot || adShots ? overviewFixture(appSites(), adShots) : null;
  return fixtureMade;
}

/**
 * --snapshot's answers to the owner's Admin panels, to Suggest a site and to Report a problem, as
 * each shot sets them (snapshotAdminPanels, snapshotReport): its signed-out userData asks no
 * backend. Null outside a snapshot.
 */
const snapshotAnswers: {
  overview: Promise<AdminFetched<OverviewFigures>> | AdminFetched<OverviewFigures>;
  runs: Promise<AdminFetched<RunsFigures>> | AdminFetched<RunsFigures>;
  siteProblems: Promise<AdminFetched<SiteProblemsFigures>> | AdminFetched<SiteProblemsFigures>;
  customers: Promise<AdminFetched<CustomerRow[]>> | AdminFetched<CustomerRow[]>;
  requests: Promise<AdminFetched<SiteRequestRow[]>> | AdminFetched<SiteRequestRow[]>;
  suggest: () => Promise<string>;
  reports: Promise<AdminFetched<ReportRow[]>> | AdminFetched<ReportRow[]>;
  report: (body: ReportBody) => Promise<string>;
  reportDetail: (reportId: string) => Promise<ReportDetail>;
  /** The account a report says it goes with: the made-up one, or none on the sign-in screen. */
  account: string | null;
  /** What the Account card's Switch to yearly or monthly comes to (GET /billing/switch): none until a shot sets one. */
  quote: SwitchQuoteView | null;
} | null = process.argv.includes("--snapshot")
  ? {
      overview: ADMIN_UNKNOWN,
      runs: ADMIN_UNKNOWN,
      siteProblems: ADMIN_UNKNOWN,
      customers: ADMIN_UNKNOWN,
      requests: ADMIN_UNKNOWN,
      suggest: async () => "Thanks. We'll look at adding acme-outdoor.com.",
      reports: ADMIN_UNKNOWN,
      report: async () => "Thanks. Your report was sent: its reference is 3F2A9C1B. We'll look into it.",
      reportDetail: async () => Promise.reject(new Error(msg("That report is gone: reports are kept for 90 days."))),
      account: "sam@example.com",
      quote: null,
    }
  : null;
const snapshotAdmin: Pick<AdminService, "overview" | "runs" | "siteProblems" | "customers" | "siteRequests" | "setSiteRequestStatus" | "reports" | "report"> | null = snapshotAnswers
  ? {
      overview: async () => snapshotAnswers.overview,
      runs: async () => snapshotAnswers.runs,
      // The test runs' as the shot's figures say, named as the app's sites name them.
      siteProblems: async (test, name = () => null) => {
        const answer = await snapshotAnswers.siteProblems;
        return answer.data ? { ...answer, data: { ...answer.data, test, sites: answer.data.sites.map((site) => ({ ...site, name: name(site.siteId) ?? site.name })) } } : answer;
      },
      customers: async () => snapshotAnswers.customers,
      siteRequests: async () => snapshotAnswers.requests,
      setSiteRequestStatus: async () => snapshotAnswers.requests,
      reports: async () => snapshotAnswers.reports,
      report: (reportId) => snapshotAnswers.reportDetail(reportId),
    }
  : null;
const snapshotSuggest: Pick<SiteRequestService, "suggest"> | null = snapshotAnswers ? { suggest: () => snapshotAnswers.suggest() } : null;
/** --snapshot's answer to an account's limits saved: the limits asked for over a made-up account's 4 people and 2 computers, as the backend would answer them. */
const snapshotLimits: Pick<LimitsService, "set"> | null = snapshotAnswers
  ? {
      set: async (_userId, settings) => {
        const defaults = { maxProfiles: 2, maxDevices: 2 };
        const applied = (name: "maxProfiles" | "maxDevices") => (settings[name] === "plan" ? defaults[name] : settings[name]);
        return { maxProfiles: applied("maxProfiles"), maxDevices: applied("maxDevices"), set: settings, defaults, profiles: 4, computers: 2 };
      },
    }
  : null;

/** --snapshot's own gate, as it shows each screen: open on a made-up account of its temp userData, which no backend knows. */
let snapshotGate: GateView | null = process.argv.includes("--snapshot") ? { state: "open", offline: false, problem: null } : null;
/** The account the app is open for, its profiles in use; null while it is shut and the window shows the sign-in screen alone. */
let openFor: string | null = null;
/** The gate the sidebar was last told. */
let gateTold = "";

/** What went wrong this session, for the sidebar's Activity: a save that failed, a record that couldn't be read. */
const warnings: string[] = [];

/**
 * Tells the user something went wrong that they should know of, without stopping what goes on:
 * the sidebar's Activity shows it (the same message once in a row), a command-line run prints it,
 * and it goes to the error log.
 */
function warnUser(message: string): void {
  logError(`WARNING ${message}`);
  if (warnings.at(-1) === message) return;
  warnings.push(message);
  if (warnings.length > 50) warnings.shift();
  toSidebar("app:warning", message);
  if (commandLine) console.error(`WARNING ${message}`);
}

/**
 * Appends a line to logs/errors.log in userData, for finding out later what went wrong: an error
 * the app caught, or one nothing did. Never a profile value: the lines are the app's own messages and stacks.
 */
function logError(line: string): void {
  appendLog("errors.log", line);
}

/** Appends a line to logs/updates.log in userData: each update check, download and failure (updates.ts). */
function logUpdate(line: string): void {
  console.log(`UPDATES ${line}`);
  appendLog("updates.log", line);
}

/** Appends a line to logs/notice.log in userData: each notice read, and each read that failed (notice.ts). */
function logNotice(line: string): void {
  console.log(`NOTICE ${line}`);
  appendLog("notice.log", line);
}

/** Appends a line to `name` in userData's logs/, cut back to its last half once past LOG_BYTES. */
function appendLog(name: string, line: string): void {
  try {
    const dir = path.join(app.getPath("userData"), "logs");
    const file = path.join(dir, name);
    mkdirSync(dir, { recursive: true });
    if (existsSync(file) && statSync(file).size > LOG_BYTES) {
      const kept = readFileSync(file, "utf8").slice(-LOG_BYTES / 2);
      writeAtomic(file, kept.slice(kept.indexOf("\n") + 1));
    }
    appendFileSync(file, `${new Date().toISOString()} ${line.replace(/\n/g, "\n    ")}\n`, { mode: 0o600 });
  } catch (err) {
    console.error(`Could not write logs/${name}`, err);
  }
}

/** How big a log in logs/ may grow. */
const LOG_BYTES = 1_000_000;

/** Help improve sites (improveSites.ts): the account's userData's, as its sign-in is, read when first asked for. */
let improveSitesChoice: ImproveSites | null = null;
function improveSites(): ImproveSites {
  return (improveSitesChoice ??= new ImproveSites(path.join(accountUserData, "improve-sites.json")));
}

/** Where the Site problems panel opens a site's file: the repository's on GitHub (src/main/sites/<id>.ts). */
const SITE_FILES_URL = "https://github.com/toniojbusiness/prequal-checker/blob/master/src/main/sites";

/**
 * The app's backend (src/main/api/): made when first asked for, as most runs never ask. Its
 * sign-in, installation id and session are the real userData's (accountUserData), which
 * command-line, --isolated and spool runs share with the app. In the app, the account's session is
 * followed (followSession): runs stop once another computer has it.
 */
let backendApi: Backend | null = null;
function backend(): Backend {
  if (!backendApi) {
    backendApi = new Backend({
      userData: accountUserData,
      vault,
      appVersion: app.getVersion(),
      // A site catalog that wasn't taken, and why: printed, and kept in the error log.
      log: (line) => {
        console.log(line);
        logError(line);
      },
      openUrl: (url) => shell.openExternal(url),
      busy: () => !!activeRun || !!sideRuns.size || yoloGoing(),
      scrubContext,
      improveSites: () => improveSites().enabled(),
    });
    if (!commandLine) backendApi.session.onChange(followSession);
    backendApi.updates.onChange(followUpdateRequired);
  }
  return backendApi;
}

/**
 * What a problem report's logs, and a site outcome's reason, are scrubbed of before they leave the
 * computer (report.ts' scrub): every profile's saved values on it, the account's email and the
 * health check's address, and the home folder.
 */
function scrubContext(): ScrubContext {
  return { secrets: [...savedValuesHere(), ...(signedInEmail() ? [signedInEmail()!] : []), ...(HEALTH_EMAIL ? [HEALTH_EMAIL] : [])], home: homedir() };
}

/** The email of the account signed in here, which a problem report goes with; null signed out (or in a snapshot's sign-in screens). */
function signedInEmail(): string | null {
  if (snapshotAnswers) return snapshotAnswers.account;
  return backend().auth.view().email;
}

/**
 * The account's backup, kept in sync with its profiles (backupSync.ts, docs/moving-computers.md
 * "Backup"): by the app's own process alone, while the app is open for the account; never by a
 * command-line run or a spool runner, whose outcomes the app backs up as it finds them changed.
 */
let backupSync: BackupSync | null = null;
/** Whether the profile editor is open: a sync waits to change the profile in use until it closes. */
let editorOpen = false;
function backup(): BackupSync {
  backupSync ??= new BackupSync({
    service: () => (backend().config.state === "configured" ? backend().backup : null),
    dir: path.join(app.getPath("userData"), "backup"),
    vault,
    account: () => (appOpen() ? profilesAccount() : null),
    computer: () => computerName(process.platform),
    appVersion: app.getVersion(),
    busy: () => ({ editing: editorOpen, running: !!activeRun || !!sideRuns.size || yoloGoing() || !!health }),
    canChangeProfile,
    remove: async (id) => {
      const { notice } = await removeProfile(id);
      if (notice) toSidebar("backup:notice", notice, true);
    },
    profileChanged,
    clearStorage: async (partitions) => {
      for (const partition of partitions) {
        const storage = session.fromPartition(partition);
        await storage.clearStorageData();
        await storage.clearCache();
      }
    },
    synced: (view, reload) => toSidebar("profiles:synced", view, reload),
    // The sidebar's Activity alone: these name profiles, which no log file may.
    notice: (message, failed) => toSidebar("backup:notice", message, !!failed),
    status: (view) => toSidebar("backup:status", view),
    // Asked again for a restore; offline, the last answer's within the day (the gate's) counts.
    limit: async () => {
      await backend().subscription.current({ timeoutMs: 10_000, retries: 1 }).catch(() => undefined);
      return profileLimit();
    },
    log: (line) => console.log(line),
  });
  return backupSync;
}

/**
 * The environment's installer for this computer (scripts/release.mjs' latest names), the Update
 * required screen's fallback; null where the build has no downloads.
 */
function installerUrl(): string | null {
  const built = builtBackend();
  if (built.state !== "configured" || !built.downloadsUrl) return null;
  return `${built.downloadsUrl}/releases/${process.platform === "darwin" ? `${PRODUCT_NAME}-latest-mac-universal.dmg` : `${PRODUCT_NAME}-latest-win-x64.exe`}`;
}

/** The Update required screen's view: the update gate's word, and where Update now is. */
function updateRequiredView(): UpdateRequiredView {
  const required = backendApi?.updates.current();
  if (!required) return { required: false };
  return { required: true, version: app.getVersion(), minimumVersion: required.minimumVersion, installs: updates?.installs() ?? false, step: updates?.installs() ? updates.step() : "idle", reason: updates?.notInstalling() ?? null, download: installerUrl() };
}

/**
 * The app's side of the update gate (src/main/api/updateGate.ts), at each change: the sidebar told,
 * so the Update required screen covers the window and nothing else can be reached; the panel hidden
 * under it; and once required, the YOLO run and the health check start nothing more (each ends
 * before its next site), and a run waiting on the user ends where it is. A site running goes on to
 * its end: the backend refuses whatever it would ask of it.
 */
function followUpdateRequired(): void {
  const view = updateRequiredView();
  toSidebar("update:required", view);
  if (view.required === updateCovered) return;
  updateCovered = view.required;
  showPanel();
  if (!view.required) return;
  const message = "Stopped: this version of OneProfile is out of date. Update it to keep using OneProfile.";
  console.log(`UPDATE REQUIRED ${view.minimumVersion ?? "a newer version"}, at ${view.version}`);
  if (yoloGoing() || health) warnUser(message);
  stopYolo();
  stopHealth();
  inboxCleanup.stop(message);
  welcomeOffers.stop();
  for (const run of [...sideRuns, ...(activeRun ? [activeRun] : [])]) if (run.resume) run.controller.abort(new SessionEnded(message));
}

/** Each site's last outcome, for the profile in use; test runs keep theirs apart. */
const ledger = new SiteLedger(trial, profileDir, warnUser);

/**
 * A Mac release's Keychain helper (keychain.ts), which reads the key in the app's place, so one
 * Always Allow lasts through every update; null where Electron's safeStorage reads it in-process,
 * as on Windows, from the checkout and with --use-mock-keychain (the tests' and isolated runs').
 */
const keychainHelper = process.platform === "darwin" && app.isPackaged && !process.argv.includes("--use-mock-keychain") ? helperOf(process.execPath) : null;
/** The key the helper gave, as a vault, once it has (openKeychain, before anything is read). */
let keychainKey: Vault | null = null;
/** Closes the Keychain screen where it showed: once the app's window is up, as the app quits when its last window closes. */
let closeKeychainScreen: (() => void) | null = null;

/**
 * What encrypts every profile's files. Never plaintext: a key the OS keeps backs it, in the
 * Keychain on macOS and with DPAPI on Windows, so the files open only for this user on this computer.
 */
const vault: Vault = {
  encrypt: (text) => {
    requireEncryption();
    return keychainKey ? keychainKey.encrypt(text) : safeStorage.encryptString(text);
  },
  decrypt: (data) => {
    requireEncryption();
    return keychainKey ? keychainKey.decrypt(data) : safeStorage.decryptString(data);
  },
};

function requireEncryption(): void {
  if (keychainHelper ? !keychainKey : !safeStorage.isEncryptionAvailable()) throw Object.assign(new Error(msg("OS encryption is unavailable, refusing to store or read profiles")), { code: VAULT_UNAVAILABLE });
}

/**
 * Reads the key with the Keychain helper (keychain.ts), before anything of the saved data is read:
 * silently first; where macOS would ask, the user's launch shows the Keychain screen
 * (keychainScreen.ts) until it is read, and a script's lets macOS ask, as safeStorage did. False
 * where the app is to end: the screen closed, or a script's read that failed (said why).
 */
async function openKeychain(): Promise<boolean> {
  if (!keychainHelper) return true;
  const silent = await askKeychain(keychainHelper, false);
  if ("key" in silent) {
    keychainKey = keychainVault(silent.key);
    return true;
  }
  if (commandLine || background) {
    const answer = silent.problem === "ask" ? await askKeychain(keychainHelper, true) : silent;
    if ("key" in answer) {
      keychainKey = keychainVault(answer.key);
      return true;
    }
    console.error(`${PRODUCT_NAME} couldn't read the key to its saved data from the keychain (${answer.problem}${answer.detail ? `: ${answer.detail}` : ""})`);
    app.exit(1);
    return false;
  }
  loadTheme();
  startLanguage();
  const read = await keychainScreen({
    helper: keychainHelper,
    first: silent,
    ask: () => askKeychain(keychainHelper, true),
    page: path.join(__dirname, "renderer", "keychain.html"),
    preload: path.join(__dirname, "keychainPreload.js"),
    log: (line) => {
      console.log(line);
      logError(line);
    },
  });
  if (!read) {
    app.quit();
    return false;
  }
  keychainKey = keychainVault(read.key);
  closeKeychainScreen = read.close;
  return true;
}

// The temp folders of runs that ended without emptying them (isolated.ts), a day old and held by
// no process: parallel test runs once left thousands, which filled the disk.
sweepRunFolders(app.getPath("temp"));

/**
 * `--blocked-domains <file>` (PQ_BLOCKED_DOMAINS, or blocked-domains.txt in the real userData, by
 * default): hosts no run ever contacts (requestFilter.ts), one a line, read as the app starts.
 */
const blockedHosts = readBlockedHosts(option("--blocked-domains") ?? process.env.PQ_BLOCKED_DOMAINS ?? path.join(app.getPath("userData"), "blocked-domains.txt"));

/**
 * `--first-party-only` (with --explore, --dump-site, --test-run, --test-yolo, --health-check or a
 * --test-mode --yolo-spool runner, see firstPartyOnlyRefusal): a site's pages load from its own
 * domains only, and the CDNs and identity providers forms need (requestFilter.ts): no ad,
 * analytics or tracking host, no redirect off the site, no popup. The hosts blocked go to
 * `--blocked-log <file>`, or blocked-hosts/ in userData.
 */
const firstPartyOnly = (() => {
  const refusal = firstPartyOnlyRefusal(process.argv);
  if (refusal) throw new Error(refusal);
  return process.argv.includes("--first-party-only");
})();

// Snapshot mode must never see or overwrite the real profile.
if (process.argv.includes("--snapshot")) {
  const dir = makeRunFolder(app.getPath("temp"), "prequal-snapshot-");
  app.setPath("userData", dir);
  process.on("exit", () => endRunFolder(dir, true, true));
}

/**
 * The emailed codes runs asked each platform for, per address (codeQuota.ts). Kept in the real
 * userData even for an --isolated run, whose sites ask the same platforms for codes.
 */
const quotas = new CodeQuotas(((userData) => () => quotaFile(userData))(app.getPath("userData")), vault, warnUser);

/**
 * Where the OneProfile account's sign-in (auth.json) and the installation id are kept: the real
 * userData, as the app has it, for an --isolated run too, which signs in as the app is signed in.
 * A --snapshot keeps its own, so no real account shows in its screenshots.
 */
const accountUserData = app.getPath("userData");

/** Whether an older version of the app was used in userData, read before this start writes there (whatsNew.ts). */
const usedBeforeStart = usedBefore(accountUserData, existsSync);

// `--isolated` (with --test-run or --dump-site): fresh browser storage and a copy of the saved
// profiles (the active one, or --profile's, is used), so several test runs can go at once without
// sharing cookies or sessions. All of it goes when the run ends, but the page shapes, explore
// dumps and site dumps in the printed folder (isolated.ts), which a later run's start removes
// once they are a day old.
if (process.argv.includes("--isolated")) {
  const real = app.getPath("userData");
  const dir = makeRunFolder(app.getPath("temp"), "prequal-isolated-");
  copyProfiles(real, dir);
  app.setPath("userData", dir);
  // On every way out, app.exit() included, which skips will-quit.
  process.on("exit", () => endRunFolder(dir, false, true));
  console.log(`ISOLATED ${dir}`);
}

/** Every session's requests go through it (requestFilter.ts); pages say which site they are open on. */
const requests = new RequestFilter({
  blockedHosts,
  firstPartyOnly,
  ...(firstPartyOnly ? { logFile: option("--blocked-log") ?? path.join(app.getPath("userData"), "blocked-hosts", `${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}.txt`) } : {}),
  log: (line) => console.log(line),
});
app.on("session-created", (created) => requests.watch(created));
if (firstPartyOnly) console.log(`FIRST-PARTY-ONLY blocked hosts go to ${requests.logFile}`);

// Windows shows an app's notifications only under its app id: the installed app's Start menu
// shortcut's (package.json's build.appId), or unpackaged, the Electron binary's.
if (process.platform === "win32") app.setAppUserModelId(app.isPackaged ? APP_ID : process.execPath);

// A launch by a script (background.ts) never comes in front of what the user is doing.
if (background) keepInBackground();
for (const [name, value] of chromiumSwitches()) app.commandLine.appendSwitch(name, value);

// Each browser storage's HTTP cache is kept to this; Chromium's own limit let each profile's pass a
// gigabyte, as hundreds of sites each fill it.
app.commandLine.appendSwitch("disk-cache-size", String(256 * 1024 * 1024));

// Present as the Chromium it is, without the Electron/app tokens some sites reject. The app's token
// is its name without spaces, the storage name here (identity.ts), or once ready the product name.
app.userAgentFallback = app.userAgentFallback.replace(new RegExp(` (Electron|${STORAGE_NAME}|${PRODUCT_NAME.replace(/\s/g, "")})/\\S+`, "g"), "");

/** The sidebar's page, the one page its window ever shows (keepOnPage), and the only one the privileged IPC handlers answer (fromSidebar). */
const SIDEBAR_FILE = path.join(__dirname, "renderer", "index.html");
const SIDEBAR_PAGE = pathToFileURL(SIDEBAR_FILE).href;

let sidebar: BrowserWindow;
let site: WebContentsView;
/** The site whose domains the panel may currently navigate within. */
let currentAdapter: Pick<Adapter, "allowedDomains"> | null = null;
/** The user's answer to a run waiting on them: go on, or set the site aside under Needs you. */
type Answer = "continue" | "skip";
type ActiveRun = { controller: AbortController; resume: ((answer: Answer) => void) | null; status: RunStatus | null };
/** The run in the site panel, if any. */
let activeRun: ActiveRun | null = null;
/** The runs of a YOLO run of several sites at once that go on in hidden windows beside the panel (lanes.ts). */
const sideRuns = new Set<ActiveRun>();
/** The health check going on, if any, and what stops it. */
let health: { check: HealthCheck; stop: AbortController; done: Promise<void> } | null = null;
/** The saved health checks, global to the profiles: they are about the sites. */
const healthStore = new HealthStore(() => healthFile(app.getPath("userData")), vault, warnUser);
/**
 * One profile's part of the YOLO run going on, or of the last one this session: its run, in its
 * own profile (docs/multi-profile-runs.md). A run of one profile has one.
 */
interface YoloPart {
  profile: string;
  /** Its name as it was at the start, for the progress of a run of several. */
  name: string;
  run: YoloRun;
  /** Ends its queue's wait before its next site, while it waits (see runQueue). */
  endWait: (() => void) | null;
  /** Why it stopped as its first site started: the backend refused it (beforeFirstSite). */
  refused: string | null;
}
/** The YOLO run going on, or the last one this session: each of its profiles' parts. */
let yolos: YoloPart[] = [];
/** Ends once every part of that YOLO run has. */
let yoloDone: Promise<void> | null = null;
/** The notification that a run needs the user, kept so its click still works (one collected loses it). */
let notice: Notification | null = null;
/** The site panel: the site whose page it holds, and whether it shows (see PanelStatus). */
let panel: PanelStatus = { siteId: null, open: false };
/** Whether the "In use on another computer" screen covers the window: the panel, a native view over the page, is hidden under it. */
let covered = false;
/** Whether the Update required screen covers it (followUpdateRequired): the panel is hidden under it too. */
let updateCovered = false;
/** Whether the Report a problem dialog covers it: the panel is hidden under it too. */
let reportCovered = false;
/** Whether What's new is open over the window (whatsNew.ts): the panel is hidden under it. */
let whatsNewCovered = false;
/** Where the panel starts down the window, below the notice and the sidebar page's header strip over it (panel:top). */
let panelTop = 56;

function createWindow(): void {
  const saved = savedBounds();
  sidebar = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 1000,
    minHeight: 640,
    title: PRODUCT_NAME,
    backgroundColor: windowBackground(),
    // In the background it shows only as showInBackground shows it, and never takes the keyboard.
    ...(background ? { show: false, focusable: false } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: !background,
    },
  });
  // Set once made: given in the options, macOS opened it elsewhere (x 140 came back as 221).
  if (saved) sidebar.setBounds(saved.bounds);
  if (saved?.maximized && !background) sidebar.maximize();
  if (background) showInBackground(sidebar);
  rememberBounds(sidebar);
  followTheme(sidebar);
  keepOnPage(sidebar, SIDEBAR_PAGE);
  sidebar.loadFile(SIDEBAR_FILE);

  createSiteView();
  sidebar.on("resize", layout);
  // The account's session: asked again as the window comes back, where another computer had it (it
  // may have quit), and renewed as the computer wakes, its timer long overdue.
  sidebar.on("focus", () => {
    backendApi?.session.retry();
    backupSync?.focused();
  });
  // A sidebar loaded again has no editor open: a sync that waited for it goes on.
  sidebar.webContents.on("did-start-loading", () => {
    editorOpen = false;
    backupSync?.free();
  });
  powerMonitor.on("resume", () => backendApi?.session.renewNow());
}

/** The site panel, in the browser storage of the profile in use: cookies and sign-ins are its own. Signed out, an empty one kept in memory. */
function createSiteView(): void {
  site = new WebContentsView({
    webPreferences: {
      partition: profilesAccount() ? profilePartition() : "signed-out",
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // Timers and frames run in the background as in a window the user has in front.
      backgroundThrottling: !background,
    },
  });
  site.setVisible(false);
  sidebar.contentView.addChildView(site);
  layout();

  const contents = site.webContents;
  contents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  const guard = (event: { preventDefault(): void }, url: string) => {
    if (!currentAdapter || !isAllowedUrl(currentAdapter, url)) {
      event.preventDefault();
      console.warn(blockedNavigation(url));
    }
  };
  contents.on("will-navigate", guard);
  contents.on("will-redirect", guard);
  // A page asking "Leave site?" as it is left (Truist's application) would keep the next site
  // from opening: the panel leaves it, as a run moves on only once it is done with the page.
  contents.on("will-prevent-unload", (event) => event.preventDefault());
  // The page takes the keyboard once it shows; the sidebar's shortcuts still work from it.
  contents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || !(process.platform === "darwin" ? input.meta : input.control)) return;
    if (input.key === "Enter" && activeRun?.resume) {
      event.preventDefault();
      activeRun.resume("continue");
    } else if (input.key.toLowerCase() === "f") {
      event.preventDefault();
      sidebar.webContents.focus();
      sidebar.webContents.send("keys:find");
    }
  });
}

function layout(): void {
  const [width, height] = sidebar.getContentSize() as [number, number];
  site.setBounds({ x: SIDEBAR_WIDTH, y: panelTop, width: width - SIDEBAR_WIDTH, height: Math.max(0, height - panelTop) });
}

/** What the sign-in screen and the steps after it are told while the app is shut (appOpen): never an account's data. */
const SHUT_CHANNELS = new Set(["notice:changed", "whats-new:show", "gate:status", "auth:status", "plan:status", "session:status", "devices:status", "update:changed", "update:required"]);

/**
 * Tells the sidebar, while it is there: a run still settling as the app quits (SIGTERM, see
 * before-quit) outlives its window, whose contents are destroyed by then. While the app is shut
 * (signed out), only what the sign-in screen shows goes.
 */
function toSidebar(channel: string, ...args: unknown[]): void {
  // What the sidebar shows of a run, a paired phone watching shows too.
  if (PHONE_CHANNELS.has(channel)) remote?.changed();
  if (!SHUT_CHANNELS.has(channel) && !appOpen()) return;
  if (sidebar && !sidebar.isDestroyed() && !sidebar.webContents.isDestroyed()) sidebar.webContents.send(channel, ...args);
}

/** Shows or hides the panel, holding this site's page, and tells the sidebar. Under the in-use or Update required screen, or the Report a problem dialog, it stays hidden. */
function setPanel(next: PanelStatus): void {
  panel = next;
  showPanel();
  toSidebar("panel:status", panel);
}

/** The panel shown where it is open and no screen covers the window. */
function showPanel(): void {
  if (site?.webContents && !site.webContents.isDestroyed()) site.setVisible(panel.open && !covered && !updateCovered && !reportCovered && !whatsNewCovered);
}

function sendStatus(siteId: string, state: RunState, message: string, run = activeRun, test = false): void {
  const other = runsElsewhere();
  const status: RunStatus = { siteId, state, message, ...(test ? { test } : {}), ...(other ? { profile: other } : {}) };
  // Kept for a sidebar that loads again mid-run (run:current).
  if (run) run.status = status;
  toSidebar("run:status", status);
}

/** The profile a call is in, where it isn't the one the sidebar shows (another profile's part of a YOLO run of several): its id; else undefined. */
function runsElsewhere(): string | undefined {
  try {
    const id = profileId();
    return id !== activeProfileId() ? id : undefined;
  } catch {
    return undefined;
  }
}

/** The site panel, as a run's lane. */
function panelLane(): Lane {
  return {
    contents: site.webContents,
    panel: true,
    open: (adapter) => {
      currentAdapter = adapter;
      requests.open(site.webContents, adapter);
    },
  };
}

/**
 * The app's menu, in place of Electron's default: the usual app, Edit (for copy and paste into
 * the panel's forms) and Window menus, and View without Reload, as a reload drops the sidebar's
 * Activity log.
 */
function setMenu(): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : [{ role: "fileMenu" as const }]),
    { role: "editMenu" },
    { label: t("View"), submenu: [{ role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }] },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        { label: t("What's New in OneProfile"), click: () => toSidebar("whats-new:show") },
        { label: t("Version History"), click: () => toSidebar("whats-new:show", true) },
      ],
    },
  ]));
}

const OUTCOME_STATE: Record<FillOutcome, RunState> = {
  "final-step": "ready-to-submit",
  "results-page": "results",
  "unrecognized-page": "stopped",
  submitted: "submitted",
  "existing-account": "stopped",
  "review-before-submit": "ready-to-submit",
};

/** A form outcome's message in the panel, for a run the user can see there. */
const OUTCOME_MESSAGE: Record<FillOutcome, string> = {
  "final-step": mark("Form filled up to the final step. Review it in the panel, and submit it yourself if it looks right."),
  "results-page": mark("Your results are showing in the panel. Nothing on that page was clicked."),
  "unrecognized-page": mark("Stopped on a page with no questions I recognise. Take a look in the panel."),
  submitted: mark("Sign-up sent. If the site asks for a verification code or shows an error, finish it in the panel."),
  "existing-account": mark("Account already exists: this email already has one here. Sign in in the panel if you want to."),
  "review-before-submit": mark("Form filled up to the final step but not submitted. Review it in the panel, and submit it yourself if it looks right."),
};

/**
 * The same, for a YOLO run's summary: the next site has replaced the panel by the time it is read.
 * A prequalification's final step, submitted or not, is worded from what the run found there
 * (RunResult.prequal), so it isn't here (see yoloOutcome).
 */
/** A quote asked for: its price shows in the panel; nothing was bought. */
const QUOTE_ASKED = mark("Quote asked for. Its price shows in the panel; nothing was bought or applied for.");

const YOLO_MESSAGE: Record<Exclude<FillOutcome, "final-step" | "review-before-submit">, string> = {
  "results-page": mark("Your results were shown in the panel. Run it again to see them."),
  "unrecognized-page": mark("Stopped on a page with no questions I recognise. Run it again to look at it in the panel."),
  submitted: mark("Sign-up sent."),
  "existing-account": mark("Account already exists: this email has one here, so there is nothing to create."),
};

/**
 * The person the profile in use (`profile`, its saved values) is, claimed against the plan's people
 * as a run of it starts (profileService.ts), and the backend's answer, which the Account card shows:
 * the fingerprint the run then sends (POST /runs, POST /trial/signups), which the backend refuses
 * for a person the account didn't claim. With `swap` (Replace this person), one of the plan's people
 * is given up for it, a person swap. The fingerprint is null, with no answer, where nothing could be
 * asked (signed out, no backend, a profile with no name); where the backend wasn't reached, or
 * refused for the account or this computer, it is the one known, and the run is said as it would be
 * then (POST /runs says why). Every run that calls the backend asks it: the sidebar's, a spool
 * job's and a command-line one's, test runs too, as each fills in the person's details. A save of
 * the profile's details asks it too (`draft`, claimedForSave), before they are written; a refusal
 * then isn't the Account card's, as nothing was saved.
 */
async function claimFor(profile: Profile, { swap = false, draft = false }: { swap?: boolean; draft?: boolean } = {}): Promise<{ fingerprint: string | null; view: ProfileClaimView | null }> {
  const service = backend();
  if (!service.api || !service.auth.signedIn()) return { fingerprint: null, view: null };
  const id = profileId();
  const profiles = profilesView();
  const keep = profiles.saved.filter((other) => other !== id).map((other) => service.runs.profileCode(other));
  let result: ClaimResult | null;
  try {
    result = await service.profiles.claimProfile(profile, { profile: service.runs.profileCode(id), keep, swap, draft });
  } catch (err) {
    if (swap) throw err;
    return { fingerprint: await service.profiles.fingerprint(profile).catch(() => null), view: null };
  }
  if (!result) return { fingerprint: null, view: null };
  const view: ProfileClaimView = {
    profile: profiles.profiles.find((entry) => entry.id === id)?.name ?? msg("This profile"),
    profileId: id,
    included: result.included,
    used: result.used,
    max: result.max,
    change: result.change,
    replaceable: result.replaceable,
    swapsLeft: result.swapsLeft,
    swapsPer30Days: result.swapsPer30Days,
    nextSwapAt: result.nextSwapAt,
    tester: service.subscription.last().role === "tester",
  };
  if (!draft || view.included) toSidebar("profiles:claim", view);
  // A new person, or one given back: the account's people, as the profile card counts them, asked again.
  if (view.included && view.change === "new") peopleChanged();
  return { fingerprint: result.fingerprint, view };
}

/**
 * The person a save of the profile in use's details makes it (`profile`, as it would be saved:
 * profileToSave), claimed before they are written (docs/profile-limits.md): another person past
 * the plan's people throws why (saveRefusal), and nothing is saved. Where nothing could be asked
 * (signed out, the backend unreached or refusing the account), the details are saved: their first
 * run claims the person, and the backend refuses it there past the plan's.
 */
async function claimedForSave(profile: Profile): Promise<void> {
  if (snapshotSaveRefused) throw new Error(saveRefusal(snapshotSaveRefused));
  const { view } = await claimFor(profile, { draft: true });
  if (view && !view.included) throw new Error(saveRefusal(view));
}

/** The account's people changed (a person claimed or given back): GET /me asked again, in the background, so the profile card's count follows. */
function peopleChanged(): void {
  if (snapshotGate || !backendApi?.api) return;
  void backendApi.subscription.current({ timeoutMs: 10_000, retries: 1 }).catch(() => undefined);
}

/**
 * A profile removed here (`code`, its code; `values`, what it was): its drafts given back
 * (POST /profiles/release), the people its saves claimed that never ran. Where another profile
 * here is the same person, that one claims it first, so it keeps its place. In the background,
 * signed in alone: unreached, nothing is given back, and those people stay counted.
 */
async function releaseRemoved(code: string, values: Profile | null): Promise<void> {
  const service = backend();
  if (snapshotGate || !service.api || !service.auth.signedIn()) return;
  try {
    const person = values && claimIdentity(values)?.identity;
    if (person) {
      for (const other of profilesView().saved) {
        const same = await loadProfile(path.join(profileStore(other).dir, "profile.bin")).catch(() => null);
        if (same && claimIdentity(same)?.identity === person) {
          await service.profiles.claimProfile(same, { profile: service.runs.profileCode(other), keep: [], draft: true });
          break;
        }
      }
    }
    const released = await service.profiles.release(code);
    if (released?.released) peopleChanged();
  } catch (err) {
    console.log(`A removed profile's people weren't given back: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** claimFor's fingerprint, for a run of `profile`: refused past the plan's people, it throws why (claimRefusal), and the run doesn't start. */
async function claimed(profile: Profile): Promise<string | null> {
  const { fingerprint, view } = await claimFor(profile);
  if (view && !view.included) throw new Error(claimRefusal(view));
  return fingerprint;
}

/** The saved profile, checked for a run (profileForRun), and its person claimed (claimed). */
async function claimedForRun(): Promise<{ profile: Profile; fingerprint: string | null }> {
  const profile = await profileForRun();
  return { profile, fingerprint: await claimed(profile) };
}

/**
 * Says the run starting for the profile in use, as the person `fingerprint` claimed (claimed), to
 * the backend (api/runService.ts), which refuses it for a person not claimed and charges it on
 * OneProfile Run before it may start: a YOLO start (no `siteId`: a section's or an Everything
 * run's, said once however many sections it runs, its Continue, a pass over Needs you), or the
 * site `siteId` run alone. Throws why it can't start where it waits
 * on the answer (a Run account's: its card refused, say). Each start is said with a new id (but a
 * run whose payment the customer was asked to confirm, started again); the backend finds it part
 * of a charged run where it is one (a pass of the last 24 hours). The run then says its first
 * site's start (StartedRun.begin, beforeFirstSite), and a failure to start before it
 * (StartedRun.failed, which refunds a charged run). Not in test runs, which submit nothing; signed
 * out, or with no backend, nothing is said.
 */
async function chargedForRun(fingerprint: string | null, siteId?: string): Promise<StartedRun> {
  if (trial || !backendApi?.api || !backendApi.auth.signedIn()) return UNCHARGED;
  const run = { runId: randomUUID(), profileId: profileId(), fingerprint };
  return backendApi.runs.start(siteId === undefined ? { ...run, kind: "yolo" } : { ...run, kind: "site", siteId });
}

/**
 * What a run waits on as its first site starts: the backend told (`charge.begin`), once however
 * many sites start at once; should it refuse (the run refunded meanwhile) or not answer, the run
 * stops after that site's failure, saying why, and nothing more starts.
 */
function beforeFirstSite(charge: StartedRun, stop: (err: unknown) => void): () => Promise<void> {
  let begun: Promise<void> | undefined;
  return () =>
    (begun ??= charge.begin().catch((err: unknown) => {
      stop(err);
      throw err;
    }));
}

/** Whether the account signed in is on the free trial, as the backend last said. */
function onTrial(): boolean {
  return !trial && !!backendApi?.api && backendApi.auth.signedIn() && backendApi.subscription.last().state === "TRIAL";
}

/**
 * Throws why the free trial can't run sites of `kinds` (a single run's, or a YOLO run's section):
 * it covers sign-ups and simple sign-ups, and none once its sign-ups are used. The backend counts
 * each sign-up as it starts (trialRefusal); this says it before anything starts.
 */
function trialAllows(kind: SiteInfo["kind"] | undefined): void {
  if (!onTrial()) return;
  if ((kind ?? "prequal") !== "signup") throw new Error(TRIAL_SIGNUPS_ONLY);
  if (backendApi!.subscription.last().trialSignupsLeft === 0) throw new Error(TRIAL_USED_UP);
}

/**
 * Why `adapter` can't run now on the free trial, or null where it may: a sign-up takes one of the
 * trial's sign-ups first (POST /trial/signups, one a site, profile and person, so a site run again
 * takes none, but the profile edited into another person takes its own), for the person `profile`
 * is (its fingerprint, as claimed), and a prequalification or quote needs a plan. Asked before every real run of a site, a
 * YOLO run's, a spool job's and a command-line one's: where the backend hasn't said what the
 * account is yet, a sign-up asks it (an account not on the trial takes nothing). Not in test runs,
 * which create nothing; signed out, or with no backend, nothing is asked.
 */
async function trialRefusal(adapter: Adapter, profile: Profile): Promise<string | null> {
  if (trial || !backendApi?.api || !backendApi.auth.signedIn()) return null;
  const state = backendApi.subscription.last().state;
  if (state === "TRIAL" && adapter.kind !== "signup") return TRIAL_SIGNUPS_ONLY;
  if (adapter.kind !== "signup" || (state !== "TRIAL" && state !== "unknown")) return null;
  return backendApi.runs.trialSignup(profileId(), adapter.id, await backendApi.profiles.fingerprint(profile).catch(() => null));
}

/**
 * After a site's run, or a YOLO run, on a trial whose sign-ups are used: the backend is asked
 * again, so the gate shows the plan choice once nothing runs (accessGate.ts).
 */
function afterTrialRun(): void {
  if (onTrial() && backendApi!.subscription.last().trialSignupsLeft === 0) void backendApi!.gate.check();
}

async function profileForRun(): Promise<Profile> {
  const stored = await loadProfile();
  if (!stored) throw new Error(msg("Save your profile before running a site"));
  try {
    const profile = validateProfile(stored);
    return testEmail ? { ...profile, email: testEmail } : profile;
  } catch (err) {
    const problems = err instanceof Error ? err.message.replace(/^Profile not saved: /, "") : String(err);
    throw new Error(msg("Your profile needs updating before this run (click Edit): {@problems}", { problems }));
  }
}

function yoloGoing(): boolean {
  return yolos.some((part) => !part.run.endedAt);
}

/** The part of the YOLO run going on, or the last, that is profile `profile`'s (the one a call is in, by default): null for none. */
function yoloOf(profile = profileId()): YoloPart | null {
  return yolos.find((part) => part.profile === profile) ?? null;
}

/** Why the YOLO run that just ended stopped as its first site started, in any part: the backend refused it. */
function yoloRefused(): string | null {
  return yolos.map((part) => part.refused).find(Boolean) ?? null;
}

/** Whether a run is starting: its checks, and the backend's word on it (chargedForRun), awaited before it shows as running. */
let starting = false;

/** Starts a run (`start`: startRun, startYolo, ...), the one starting: another asked meanwhile (a second click) is refused. */
async function oneStart(start: () => Promise<void>): Promise<void> {
  if (starting) throw new Error(msg("A run is starting. Wait for it to begin."));
  starting = true;
  try {
    await start();
  } finally {
    starting = false;
  }
}

/** Throws why no run may start: an update is required, a site is running, or a health check is. */
function canRun(): void {
  if (backendApi?.updates.current()) throw new Error(msg("This version of OneProfile is out of date. Update it to keep using OneProfile."));
  if (activeRun || sideRuns.size || yoloGoing()) throw new Error(msg("A site is already running"));
  if (health) throw new Error(msg("A health check is running. Wait for it to end, or stop it."));
}

/**
 * Why runs here must end at their next page step, while another computer has the account's
 * session (docs/aws-architecture.md, "Licensing and sharing", measure 3): null while they may go on.
 * Only the backend's answer sets it: signed out, offline, or with no backend, runs go on as ever.
 */
let sessionEnded: string | null = null;
/** The session's state as last followed. */
let sessionSeen: SessionView["state"] | null = null;
/** Ends what runs on past their next page step, a while after the session went elsewhere. */
let sessionBackstop: NodeJS.Timeout | null = null;
/** How long a run may take to reach its next page step once the session went elsewhere, ms. */
const SESSION_STOP_MS = 120_000;

/** A computer's name, for a sentence: its own, or its platform's ("a Mac"). */
function computerOf(view: SessionView): string {
  const holder = view.heldBy;
  if (holder?.label) return holder.label;
  return holder?.platform === "darwin" ? "a Mac" : holder?.platform === "win32" ? "a Windows computer" : "another computer";
}

/**
 * The app's side of the session, at each change: the sidebar told; the panel hidden under the
 * in-use screen; and once another computer has the session, runs end gracefully: the YOLO run and
 * health check start nothing more, a run waiting on the user ends where it is, and every other run
 * ends before its next page step (AdapterContext.checkpoint), never with a form half done. One that
 * reaches none ends SESSION_STOP_MS on.
 */
function followSession(view: SessionView): void {
  toSidebar("session:status", view);
  // A customer build's sites, put away while another computer had the session, come back with it.
  const before = sessionSeen;
  sessionSeen = view.state;
  if (catalogBuild && view.state === "held" && before !== "held" && backend().sites.current().state.state !== "ready") void backend().sites.refresh();
  const elsewhere = view.state === "elsewhere" || view.state === "taken-over";
  const cover = elsewhere && view.screen;
  if (cover !== covered) {
    covered = cover;
    showPanel();
  }
  const was = sessionEnded;
  sessionEnded = elsewhere
    ? view.state === "taken-over"
      ? msg("Stopped: {computer} took over your OneProfile session, so runs on this computer ended after their last step.", { computer: computerOf(view) })
      : msg("Stopped: OneProfile is in use on {computer}, so runs on this computer ended after their last step.", { computer: computerOf(view) })
    : null;
  if (!sessionEnded) {
    if (sessionBackstop) clearTimeout(sessionBackstop);
    sessionBackstop = null;
    return;
  }
  if (was) return;
  const message = sessionEnded;
  const runs = [...sideRuns, ...(activeRun ? [activeRun] : [])];
  if (!runs.length && !yoloGoing() && !health) return;
  console.log(`SESSION ${message}`);
  stopYolo();
  stopHealth();
  // A run waiting on the user isn't filling anything: it ends now.
  for (const run of runs) if (run.resume) run.controller.abort(new SessionEnded(message));
  sessionBackstop = setTimeout(() => {
    sessionBackstop = null;
    for (const run of [...sideRuns, ...(activeRun ? [activeRun] : [])]) run.controller.abort(new SessionEnded(message));
  }, SESSION_STOP_MS);
}

/**
 * Throws why no run may start here: another computer has the account's session, as the backend
 * said. It is asked again first, as the other may have quit; still elsewhere, the in-use screen
 * opens again. Signed out, offline, or with no backend, runs start as ever.
 */
async function sessionForRun(): Promise<void> {
  const session = backendApi?.api && backendApi.auth.signedIn() ? backendApi.session : null;
  if (!session) return;
  const at = session.current().state;
  if (at !== "elsewhere" && at !== "taken-over") return;
  const view = await session.take();
  if (view.state !== "elsewhere" && view.state !== "taken-over") return;
  session.show();
  throw new Error(msg("OneProfile is in use on {computer}. To run sites here, choose Use it here instead.", { computer: computerOf(view) }));
}

/**
 * Validates up front so the caller sees setup errors; progress then streams as status events.
 * A `test` run (Api.testSite) creates and submits nothing, so it takes none of the free trial's
 * sign-ups and isn't charged; it still waits for this computer to have the account's session.
 */
async function startRun(siteId: string, test = false): Promise<void> {
  canRun();
  const adapter = findAdapter(siteId);
  if (test) {
    await sessionForRun();
    void runSite(adapter, await profileForRun(), "single", undefined, panelLane(), undefined, true);
    return;
  }
  trialAllows(adapter.kind);
  await sessionForRun();
  const { profile, fingerprint } = await claimedForRun();
  const charge = await chargedForRun(fingerprint, adapter.id);
  // Run as asked, but said: its code may not come.
  const quota = quotaFor(adapter, profile.email);
  // Its one site starts now: the backend told first, which a refunded run can't pass.
  await charge.begin();
  void runSite(adapter, profile, "single", quota.open ? undefined : msg("{@why}. Its code may not come.", { why: quota.cause ?? quota.reason.replace(/\.$/, "") }));
}

/**
 * Starts the time limit (--time-limit) on a run: once it passes, `controller` is aborted and the
 * page's loading stopped. A run that still hasn't ended 15 s later (a page script that never
 * returns) ends the app with exit code 1, unless `quitIfStuck` is false. Call `stop` when the
 * run ends.
 */
function startTimeLimit(controller: AbortController, quitIfStuck = true, contents: WebContents = site.webContents): { stop(): void; passed(): boolean } {
  let passed = false;
  let backstop: NodeJS.Timeout | undefined;
  const timer = setTimeout(() => {
    passed = true;
    controller.abort(new DOMException(`Stopped at the ${timeLimitMs / 1000} s time limit (--time-limit)`, "AbortError"));
    if (!contents.isDestroyed()) contents.stop();
    if (quitIfStuck) backstop = setTimeout(() => {
      console.error(`The run didn't stop at its ${timeLimitMs / 1000} s time limit; quitting`);
      app.exit(1);
    }, 15_000);
  }, timeLimitMs);
  return {
    stop: () => {
      clearTimeout(timer);
      clearTimeout(backstop);
    },
    passed: () => passed,
  };
}

/** Page-side: labels of fields the site flags as invalid, and its visible error messages. No values. */
const SITE_COMPLAINTS = `(() => {
  ${DEEP}
  const shown = el => el.getClientRects().length > 0;
  const textOf = el => (el.innerText || "").trim().replace(/\\s+/g, " ");
  const labelOf = el => (el.id && el.getRootNode().querySelector('label[for="' + CSS.escape(el.id) + '"]')?.innerText) || el.getAttribute("aria-label") || el.name || el.id || "";
  const invalid = deepAll('[aria-invalid="true"]').filter(shown).map(el => labelOf(el).trim());
  // Never a box or list itself, nor anything holding one: its text is what was typed or picked
  // (a <select class="invalid"> reads as all its options, a date picker's parts as the date).
  const errors = deepAll('[role=alert], [aria-live], [class*="error" i], [class*="invalid" i], [class*="helper" i]')
    .filter(el => shown(el) && !el.matches(${JSON.stringify(HOLDS_VALUE)}) && !el.querySelector(${JSON.stringify(HOLDS_VALUE)}) && textOf(el).length > 3 && textOf(el).length < 200)
    .map(textOf);
  return { invalid: [...new Set(invalid)], errors: [...new Set(errors)].slice(0, 12) };
})()`;

/** How a run ended: its last status, and the form's outcome if it got that far. */
interface RunResult {
  state: RunState;
  message: string;
  outcome?: FillOutcome;
  /**
   * A sent sign-up's emailed code or link (SignupAdapter.emailed): "link opened" for a link
   * opened from Gmail; "link unread", or "code unread" with Gmail not connected to read the
   * code, leave the account maybe unfinished.
   */
  emailed?: "link opened" | "link unread" | "code unread";
  /** The saved password last typed into the site's password box, by name. */
  password?: PasswordVariant;
  /** A YOLO run's prequalification: whether its final step was submitted, and how it came out, or why not. */
  prequal?: SubmitReport;
  /** A review-only rate check's own soft-inquiry sentence on the step its run stopped on, "" where it showed none. */
  rateCheckSaid?: string;
  /** A real run clicked the sign-up's create button (AdapterContext.createClicked), made or not. */
  createClicked?: boolean;
  /** The site's code said its platform refused the account for its limit (AdapterContext.platformRefused). */
  platformRefused?: boolean;
  /** An existing account the site's own words showed, where an adapter handed them off: its sentence (accountExists.ts). */
  accountSaid?: string;
}

/** A parked run's hand-off: the run ends there rather than waiting for the user. */
class Parked extends Error {}

/** A run ended between its page steps, as another computer has the account's session (followSession). */
class SessionEnded extends Error {}

/**
 * How a run goes: on its own, the user watching ("single"); in a YOLO run, set aside at a
 * hand-off so the queue moves on ("park"); or in a pass over Needs you, waiting for the user at
 * each hand-off as a single run does ("pass").
 */
type RunMode = "single" | "park" | "pass";

/**
 * Hand-offs to bot checks that replace the site's page, a sign the network may be flagged
 * wherever they show. A CAPTCHA on a form counts only on the site's first page (see runSite).
 */
const PAGE_WALL = /check of the browser|check that you are human|bot check|bot protection|press (&|and) hold/i;

/** Whether the lane's page is a block page (BLOCK_PAGE): read for 2 s at most, as a page may never answer. */
function blockPageShowing(contents: WebContents): Promise<boolean> {
  return readPage(contents, BLOCK_PAGE, 2000, false);
}

/** What a pass over Needs you shows a prequalification's user before its next site: the form, or the results. */
const PASS_REVIEW: Partial<Record<FillOutcome, string>> = {
  "final-step": mark("Filled up to its final step. Review it in the panel and submit it yourself if it looks right. To go on to the next site, click Continue."),
  "results-page": mark("Your results are showing in the panel. Nothing on that page was clicked. To go on to the next site, click Continue."),
};

/**
 * A hard-pull application filled up to the step that sends it, in the panel, for the user to
 * review and submit: the app never submits it (AdapterContext.hardPull). In a pass, the user then
 * clicks Continue to go on to the next site.
 */
const APPLICATION_READY = mark("Application filled, ready for you to submit. Review it in the panel; to apply, agree to its terms there and submit it yourself. Submitting it is a hard credit check.");
const APPLICATION_PASS_REVIEW = mark("Application filled, ready for you to submit. Review it in the panel and submit it yourself if you want to apply (a hard credit check); to go on to the next site, click Continue.");
/** The same once the pass has gone on, for its summary; and for a YOLO run's, whose panel has moved on. */
const APPLICATION_PASS_REVIEWED = mark("Application filled, for you to review and submit in the panel.");
/** What a YOLO run of the Hard pull section says first, in its confirmation and on the phone. */
const HARD_PULL_YOLO = mark("OneProfile fills each application, and you submit each one yourself.");
const APPLICATION_PARKED = mark("Application filled, ready for you to submit. Run it again to review it in the panel and submit it yourself.");

/** The same once the pass has gone on, for its summary. */
const PASS_REVIEWED: Partial<Record<FillOutcome, string>> = {
  "final-step": mark("Filled up to its final step, for you to review and submit in the panel."),
  "results-page": mark("Your results were shown to you in the panel."),
};

/**
 * Tells the user a run is waiting on them: the Dock icon's badge, and if the app isn't in front,
 * its bounce and a notification that brings it there.
 */
function notifyNeedsYou(adapter: Adapter, reason: string): void {
  // In the background there is no Dock icon, and a script, not the user, is waiting.
  if (background) return;
  app.dock?.setBadge("!");
  if (sidebar.isFocused()) return;
  app.dock?.bounce("informational");
  // Windows and Linux have no Dock: the taskbar button flashes until the window is in front.
  if (process.platform !== "darwin") {
    sidebar.flashFrame(true);
    sidebar.once("focus", () => sidebar.flashFrame(false));
  }
  if (!Notification.isSupported()) return;
  notice?.close();
  const body = localize(reason);
  notice = new Notification({ title: t("{site} needs you", { site: adapter.name }), body: body.length > 160 ? `${body.slice(0, 157)}...` : body });
  notice.on("click", () => {
    sidebar.show();
    sidebar.focus();
  });
  notice.show();
}

/**
 * How a YOLO run's queue has a site run: `defer`, a create its platform refuses goes back in the
 * queue (recordOutcome); `lateLink`, only the link its site emailed after its run had moved on is
 * opened, searched for from then (ms), the sign-up sent already (YoloSite.lateEmail).
 */
interface QueuedRun {
  defer?: boolean;
  lateLink?: number;
}

/**
 * Runs one site, and saves how it ended to the ledger. In "park" mode (a YOLO run), a hand-off
 * ends the run as "parked" instead of waiting for the user, and the run stops at its time limit,
 * so neither holds up the queue. Otherwise a hand-off waits for the user's Continue, or Skip,
 * which parks it; in "pass" mode a prequalification also waits on its final step or results for
 * them to look at it, before the next site replaces it. The run goes on in the site panel, or in
 * a YOLO run of several sites at once, in its `lane`. Returns how the run leaves the site.
 */
async function runSite(adapter: Adapter, profile: Profile, mode: RunMode, warning?: string, lane: Lane = panelLane(), stop?: AbortSignal, test = false, queued: QueuedRun = {}): Promise<Settled> {
  const siteId = adapter.id;
  // Not run on the free trial (its sign-ups used, or not a sign-up): said, and nothing recorded;
  // a YOLO run stops there, the site left for Continue. A test run creates nothing, so takes none.
  // A late link's run only opens the link of a sign-up the trial counted already.
  const refused = test || queued.lateLink ? null : await trialRefusal(adapter, profile);
  if (refused) {
    if (mode === "single") sendStatus(siteId, "failed", refused, null);
    if (realCli) cliLog(`RUN ${siteId} not run: ${refused}`);
    afterTrialRun();
    return { state: "queued", reason: refused, stop: true };
  }
  try {
    return await runSiteNow(adapter, profile, mode, warning, lane, stop, test, queued);
  } finally {
    afterTrialRun();
  }
}

/**
 * runSite's run of the site, once the free trial (where the account is on it) let it. A `test`
 * run from the sidebar (Api.testSite) is run as the command line's test runs are, in this app's
 * own storage: it stops before the final button, reads no Gmail and records no outcome.
 */
async function runSiteNow(adapter: Adapter, profile: Profile, mode: RunMode, warning: string | undefined, lane: Lane, stop: AbortSignal | undefined, test = false, queued: QueuedRun = {}): Promise<Settled> {
  const siteId = adapter.id;
  const park = mode === "park";
  const testing = trial || test;
  const startedAt = new Date().toISOString();
  const run: NonNullable<typeof activeRun> = { controller: new AbortController(), resume: null, status: null };
  const { signal } = run.controller;
  // A spool runner's watchdog ending the job (spool.ts endOverdue) stops the run too.
  stop?.addEventListener("abort", () => run.controller.abort(stop.reason), { once: true });
  const contents = lane.contents;
  // A spool runner's other runs go on: only this one ends at its limit.
  const limit = trial || park ? startTimeLimit(run.controller, trial && !spoolDir, contents) : null;
  /** Past the site's first page, where any bot check is a wall. */
  let arrived = false;
  /** The bot wall the run is held at, while it is. */
  let wall: string | undefined;
  if (lane.panel) activeRun = run;
  else sideRuns.add(run);
  lane.open(adapter);
  if (lane.panel) setPanel({ siteId, open: true });
  const cdp = new Cdp(contents, signal, (url) => isAllowedUrl(adapter, url));
  let result: RunResult = { state: "failed", message: msg("The run ended without a status") };
  /** The saved password last typed into a password box; null once the box keeps one the user typed. */
  let password: PasswordVariant | null = null;
  /** Whether the run clicked a sign-up's create button (AdapterContext.createClicked). */
  let createClicked = false;
  /** Whether the site's code said its platform refused the account for its limit (AdapterContext.platformRefused). */
  let platformRefused = false;
  /** What a YOLO run did on a prequalification's final step (ctx.prequalSubmit). */
  let prequal: SubmitReport | undefined;
  /** A review-only rate check's own soft-inquiry sentence, on the step its run stopped on. */
  let rateCheckSaid: string | undefined;
  /** The emailed code the run asked the site for, when, and how it went (codeQuota.ts). */
  let code: { at: number; result: CodeResult } | undefined;
  const codeAsked = (result: CodeResult, replace = false) => {
    if (!code || replace) code = { at: code?.at ?? Date.now(), result };
  };
  const status = (state: RunState, message: string) => {
    result = { state, message };
    sendStatus(siteId, state, message, run, test);
    if (trial) cliLog(`TEST ${siteId} ${state}: ${redactReason(profile, message)}`);
    if (realCli) cliLog(`RUN ${siteId} ${state}: ${redactReason(profile, message)}`);
  };
  const shapesDir = path.join(app.getPath("userData"), "page-shapes", siteId, new Date().toISOString().replace(/[:.]/g, "-"));
  // Its site questions' answers: one the phone gives while the run waits is filled as the page is filled again.
  const siteQuestions = profile.siteQuestions.filter((q) => q.site === siteId);
  const ctx: AdapterContext = {
    cdp,
    profile,
    // A test run stops on a sign-up's create button, or a quote's, rather than clicking it.
    allowSubmit: (adapter.kind === "signup" || adapter.kind === "quote") && !testing,
    testRun: testing,
    // A hard-pull application is never submitted, in any mode: the user submits it.
    hardPull: adapter.kind === "hardpull",
    // Only a YOLO run submits a prequalification, and only where its final page says it is a soft
    // pull; a single run, a pass over Needs you and any test leave it to the user.
    // Never a review-only rate check, which the engine keeps from being submitted whatever is set here.
    prequalSubmit: (adapter.kind === undefined || adapter.kind === "prequal") && !isReviewOnly(adapter) && park && !testing
      ? { phrases: adapter.softPullPhrases, report: (report) => (prequal = report) }
      : undefined,
    // A review-only rate check is filled for the user to submit: its message quotes the lender's soft-inquiry sentence.
    rateCheckSaid: (adapter.kind === undefined || adapter.kind === "prequal") && isReviewOnly(adapter) && !testing
      ? { phrases: adapter.softPullPhrases, report: (said) => (rateCheckSaid = said) }
      : undefined,
    saveAnswer: async (question, answer) => {
      await rememberAnswer(question, answer);
      showProfile(await answerSiteQuestion(siteId, question, answer));
      status("running", msg("Saved your answer to \"{question}\" to your profile", { question }));
    },
    siteQuestions,
    recordQuestions: async (asked) => {
      showProfile(await recordSiteQuestions(siteId, adapter.name, asked));
      const names = (list: typeof asked) => list.map((q) => `"${q.question}"`).join(", ");
      const turnedDown = asked.filter((q) => q.rejected);
      const added = asked.filter((q) => !q.rejected);
      if (added.length) status("running", msg("Listed {questions} under Profile > Site questions, for you to answer", { questions: names(added) }));
      if (turnedDown.length) status("running", msgn(turnedDown.length, "{questions} is unanswered again under Profile > Site questions", "{questions} are unanswered again under Profile > Site questions", { questions: names(turnedDown) }));
    },
    captchaAtSubmit: !!adapter.captchaAtSubmit,
    passwordTyped: (variant) => {
      password = variant;
    },
    createClicked: () => {
      createClicked = true;
    },
    // A real sign-up on a platform that limits new accounts (codeQuota.ts countsAccounts), which a
    // YOLO run sets aside while it refuses them: the site's code says when the site said so.
    ...(adapter.kind === "signup" && !testing && countsAccounts(sitePlatform(adapter)) ? { platformRefused: () => {
      platformRefused = true;
    } } : {}),
    // A YOLO run leaves a CleanTalk page's form unsent once CleanTalk listed the profile's address.
    ...(park && !testing ? { cleantalkListed: () => cleantalkListedBy(ledger.records(profile.email), (id) => adapters.find((a) => a.id === id)?.name ?? id) } : {}),
    log: (message) => status("running", message),
    // Between page steps: another computer has the account's session, so the run ends here, before
    // the next page is filled, never with a form half done.
    checkpoint: () => {
      if (!sessionEnded) return;
      run.controller.abort(new SessionEnded(sessionEnded));
      throw signal.reason;
    },
    // Never in a test run or test YOLO run: a code typed there would create the account.
    // A late link's run looks for it once more, from when its sign-up was sent.
    email: adapter.emailed && !testing
      ? watchedReader(phoneReader(gmailReader(adapter, { signal, log: (message) => status("running", message), ...(queued.lateLink ? { startedAt: queued.lateLink, fromStart: true, waitMs: POLL_MS } : { startedAt: Date.now() }) }), adapter), codeAsked)
      : undefined,
    handOff: async (reason) => {
      // A run stopped meanwhile would never resume.
      signal.throwIfAborted();
      if (needOf(reason) === "bot-check" && (!arrived || PAGE_WALL.test(reason))) wall = msg("showed a bot check");
      // The site's code step: the code was asked for, whoever enters it.
      if (needOf(reason) === "code") codeAsked("unknown");
      if (park) parkAt(reason);
      status("needs-user", reason);
      if (testRun) throw new Error(`Needs you: ${reason}`);
      if ((await waitForUser(reason)) === "skip") parkAt(reason);
      wall = undefined;
      status("running", msg("Continuing"));
    },
    // Written at once: a test run that stops right after recording quits before an async write
    // lands. Never in a customer's build: the forms of the sites a customer ran are their results.
    recordPage: (shape) => {
      if (BUILD === "customer") return;
      try {
        mkdirSync(shapesDir, { recursive: true });
        writeFileSync(path.join(shapesDir, `page-${shape.page}-${Date.now()}.json`), JSON.stringify(shape, null, 2));
      } catch (err) {
        console.error("Could not record page shape", err);
      }
    },
  };

  /** Ends the run there, setting the site aside under Needs you; aborting ends it even where a site's own code catches the error. */
  function parkAt(reason: string): never {
    run.controller.abort(new Parked(parkedReason(reason)));
    throw signal.reason;
  }
  /**
   * Waits for the user's answer to a hand-off, telling them if they aren't looking: Continue or
   * Skip in the sidebar, or from a watching phone (phone/remote.ts) Skip, the code it typed (typed
   * here into the site's code box), or its answers to the site's questions (saved, and filled as the
   * page is filled again).
   */
  async function waitForUser(reason: string): Promise<Answer> {
    signal.throwIfAborted();
    const redacted = redactReason(profile, reason);
    notifyNeedsYou(adapter, redacted);
    let prompt: PromptHandle | null = null;
    try {
      return await new Promise<Answer>((resolve, reject) => {
        run.resume = resolve;
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        const listen = async (current: PromptHandle | null) => {
          prompt = current;
          const answer = await current?.answer;
          if (!answer || run.resume !== resolve) return;
          if ("skip" in answer) return resolve("skip");
          if ("code" in answer) {
            const typed = await enterCode(ctx, [], "a verification code", answer.code, "phone").catch((err: unknown) => (err instanceof DOMException && err.name === "AbortError" ? "" : String(err)));
            if (typed === true) return resolve("continue");
            if (run.resume !== resolve) return;
            const again = typed ? msg("{@typed} {@reason}", { typed, reason }) : reason;
            status("needs-user", again);
            return listen(remote?.prompt({ site: adapter.name, kind: "code", reason: redactReason(profile, again), canSkip: true }) ?? null);
          }
          for (const { question, answer: given } of answer.answers) {
            const entry = siteQuestions.find((q) => q.question === question) ?? (await loadProfile())?.siteQuestions.find((q) => q.site === siteId && q.question === question);
            // As the phone's Site questions answer them (phoneQuestion): a choice only one of the site's options.
            if (!entry || (entry.control === "choice" && !entry.options.includes(given))) continue;
            const saved = await answerSiteQuestion(siteId, question, given, entry.control);
            if (saved) showProfile(saved);
            const kept = siteQuestions.find((q) => q.question === question);
            if (kept) Object.assign(kept, { answer: given });
            else siteQuestions.push({ ...entry, answer: given });
          }
          status("running", msg("Answered from your phone"));
          resolve("continue");
        };
        void handOffPrompt(adapter, reason, redacted).then(listen);
      });
    } finally {
      run.resume = null;
      (prompt as PromptHandle | null)?.end();
      app.dock?.setBadge("");
      notice?.close();
    }
  }

  let replies: ReturnType<typeof watchReplies> | null = null;
  try {
    // A YOLO run doesn't load a prequalification it can't get far in: it goes under Needs you, saying why.
    if (park && needsSsn(adapter) && !profile.ssn) {
      run.controller.abort(new Parked(`${missingReason(["ssn"])}, then run it again.`));
      throw signal.reason;
    }
    cdp.attach();
    replies = watchReplies(contents);
    ctx.replies = (at) => replies!.since(at);
    ctx.sending = () => replies!.sending();
    if (warning) status("running", warning);
    let outcome: FillOutcome;
    if (queued.lateLink) {
      // Sent already: only its link is opened, from the email that came after its run moved on.
      arrived = true;
      outcome = "submitted";
    } else {
      status("running", msg("Opening {site}", { site: adapter.name }));
      await cdp.goto(adapter.startUrl);
      await handOffIfBlocked(ctx);
      arrived = true;
      await requireSoftPullDisclosure(cdp, adapter);
      outcome = await fillOrSignedIn(adapter, withSitePassword(ctx, siteId));
    }
    signal.throwIfAborted();
    // The panel moves on to the next site, so the user sees a prequalification's end first, and a
    // hard-pull application's filled form, which only they submit.
    const review = mode === "pass" && (adapter.kind ?? "prequal") === "prequal" ? PASS_REVIEW[outcome]
      : mode === "pass" && adapter.kind === "hardpull" && outcome === "final-step" ? APPLICATION_PASS_REVIEW : undefined;
    if (review) {
      status("needs-user", review);
      // Skipping results leaves nothing to do; skipping the final step leaves it to submit.
      if ((await waitForUser(review)) === "skip" && outcome === "final-step") parkAt(review);
    }
    // A site that emails a link to finish the account gets it opened from Gmail.
    const setPassword = adapter.kind === "signup" && adapter.emailed && "link" in adapter.emailed ? adapter.emailed.setPassword : undefined;
    const linked = outcome === "submitted" ? await followEmailedLink(withSitePassword(ctx, siteId), setPassword) : null;
    // A sign-up reaches its final step only in a test run, which stops on the create button.
    const message = adapter.kind === "signup" && outcome === "final-step"
      ? msg("Sign-up form filled; this test run stopped on the create button. A real run creates the account.")
      : adapter.kind === "quote" && outcome === "final-step"
      ? msg("Quote form filled; this test run stopped on the button that shows the quote. A real run asks for the quote, and never buys anything.")
      : adapter.kind === "quote" && outcome === "submitted" ? QUOTE_ASKED
      : adapter.kind === "hardpull" && outcome === "final-step"
      ? testing ? msg("This test run stopped before the application's step that sends it. A real run fills the application through that step, for you to review and submit yourself.")
      : review ? APPLICATION_PASS_REVIEWED : APPLICATION_READY
      : prequal ? (prequal.sent ? submittedMessage(prequal.wording, prequal.outcome) : reviewMessage(prequal.decision))
      : review ? PASS_REVIEWED[outcome]!
      // A review-only rate check, filled for the user to submit: never the app's to submit.
      : isReviewOnly(adapter) && outcome === "final-step" && !testing ? rateCheckMessage(rateCheckSaid ?? "", false)
      : linked ?? OUTCOME_MESSAGE[outcome];
    status(OUTCOME_STATE[outcome], message);
    result.outcome = outcome;
    if (prequal) result.prequal = prequal;
    if (rateCheckSaid !== undefined) result.rateCheckSaid = rateCheckSaid;
    if (outcome === "submitted" && (adapter.kind === "signup" || adapter.kind === "quote") && adapter.emailed && !testing) {
      // A link not opened, or a code Gmail couldn't read, leaves the account for the user to finish.
      if ("link" in adapter.emailed) result.emailed = linked === LINK_OPENED || linked === PASSWORD_SET ? "link opened" : "link unread";
      else if (!(await gmailConnection().catch(() => null))?.connected) result.emailed = "code unread";
    }
  } catch (err) {
    const code = (err as { code?: unknown } | null)?.code;
    if (signal.reason instanceof Parked) status("parked", signal.reason.message);
    else if (signal.reason instanceof SessionEnded) status("cancelled", signal.reason.message);
    else if (limit?.passed()) status("failed", (signal.reason as Error).message);
    else if (signal.aborted) status("cancelled", msg("Stopped"));
    else {
      if (typeof code === "string" && NETWORK_BLOCKS.has(code)) wall = msg("blocked the connection ({code})", { code });
      // A wait that ran out on a bot check's page (Newspack's "Confirm you are human", which comes
      // up only after its page has loaded) ended at the bot check: a wall, as a hand-off to one is.
      const check = wall ? "" : await readPage(contents, GLOBAL_BLOCKER_PROBE, 2000, "");
      if (check && needOf(check) === "bot-check" && (!arrived || PAGE_WALL.test(check))) {
        wall = msg("showed a bot check");
        status("failed", msg("The site showed {@check}, so the run stopped there.", { check }));
      } else status("failed", err instanceof Error ? err.message : String(err));
    }
  } finally {
    if (testRun) {
      const complaints = await cdp.evaluate(SITE_COMPLAINTS).catch((err) => `unavailable (${err})`);
      console.log(`TEST ${siteId} SITE SAYS ${siteSays(profile, complaints)}`);
    }
    if (cliYoloIds || spoolDir) await reportPage(siteId, profile, contents);
    // Only a queue backs off from a wall (runYolo), and only a site it got stuck on.
    if (mode !== "single" && !wall && ["failed", "stopped", "parked"].includes(result.state) && (await blockPageShowing(contents))) {
      wall = msg("showed an Access Denied page");
      // The site's row says what it showed, as a health check's does, not the wait it timed out in.
      if (result.state === "failed") status("failed", msg("The site showed an Access Denied page."));
    }
    // The hosts the page loaded from, kept with its page shapes, to name a host a security filter
    // on the machine blocked; a command-line run says which failed.
    const hosts = replies?.hosts();
    if (hosts?.asked.length && BUILD !== "customer") {
      mkdirSync(shapesDir, { recursive: true });
      writeFileSync(path.join(shapesDir, "hosts.json"), JSON.stringify(hosts, null, 2));
    }
    if (hosts?.failed.length && (testRun || cliYoloIds || spoolDir)) cliLog(`${trial ? "TEST" : "RUN"} ${siteId} HOSTS FAILED ${hosts.failed.join(" ")}`);
    replies?.stop();
    if (!contents.isDestroyed()) cdp.detach();
    limit?.stop();
    if (lane.panel) activeRun = null;
    else sideRuns.delete(run);
    // A sync that waited for the run to remove the profile in use goes on.
    backupSync?.free();
  }
  if (password) result.password = password;
  if (createClicked) result.createClicked = true;
  if (platformRefused) result.platformRefused = true;
  if (code) recordCode(adapter, profile, code);
  if (test) {
    // Its page is cleared, so nothing a test stopped short of can be sent from it; the run's last
    // status says how it went. The site's outcomes stay as its last real run left them.
    if (lane.panel && !contents.isDestroyed()) {
      currentAdapter = null;
      void contents.loadURL("about:blank").catch(() => undefined);
      setPanel({ siteId: null, open: false });
    }
    return { state: result.state === "failed" ? "failed" : "done", reason: redactReason(profile, result.message) };
  }
  const settled = recordOutcome(adapter, profile, result, mode, startedAt, !!queued.defer);
  const ended: Settled = { ...settled, ...(wall && result.state !== "cancelled" ? { wall } : {}) };
  // A hard-pull application filled for the user to submit: the site worked, whatever is left to the user.
  tellOutcome(adapter, ended, !!limit?.passed(), filledForUser(adapter, result));
  return ended;
}

/**
 * Whether a run left its site filled for the user to submit, as the app never submits it: a
 * hard-pull application, or a review-only rate check (PrequalAdapter.reviewOnly). The site worked,
 * whatever is left to the user: it is told as ready, and sits under Needs you to review.
 */
function filledForUser(adapter: Adapter, result: RunResult): boolean {
  return (adapter.kind === "hardpull" || isReviewOnly(adapter)) && result.outcome === "final-step" && result.state === "ready-to-submit";
}

/**
 * Tells the backend how a customer's run left its site (siteOutcomes.ts, POST /site-outcomes), for
 * the owner's Site problems panel: a customer build's runs alone, from the sites of its signed
 * catalog, a test mode's kept apart as test runs', once the account accepted the privacy policy
 * that says so and while Help improve sites is on (the outcome service checks both, as it keeps and
 * as it sends). Never an internal build's (it runs the checkout's sites, for the owner's own runs,
 * the spool runners and the workers adding sites), a sidebar test's (runSiteNow returns before
 * it), nor a snapshot's.
 */
function tellOutcome(adapter: Adapter, ended: Settled, timedOut: boolean, ready = false): void {
  if (BUILD !== "customer" || snapshotAnswers || backendApi?.config.state !== "configured") return;
  const outcome = outcomeOf({ ...ended, timedOut, ready });
  if (!outcome) return;
  const sites = backendApi.sites.current().state;
  backendApi.outcomes.add(adapter.id, sites.state === "ready" ? sites.version : null, trial, outcome);
}

/**
 * Help improve sites as the Account card shows it: offered where tellOutcome sends, in a customer
 * build with a backend whose signed-in account accepted the privacy policy that says so, and
 * whether it is on.
 */
function improveSitesView(): ImproveSitesView {
  const offered = BUILD === "customer" && !snapshotAnswers && backend().config.state === "configured" && agreesToOutcomes(backend().auth.acceptedTerms());
  return { offered, on: improveSites().enabled() };
}

/**
 * The run's email reader, telling `asked` when it is asked for a code, then how that went: the
 * code read from Gmail, Gmail read and no code come, or neither known (Gmail not connected, or
 * the user typed the code in first).
 */
function watchedReader(reader: EmailReader | undefined, asked: (result: CodeResult, replace?: boolean) => void): EmailReader | undefined {
  if (reader?.kind !== "code") return reader;
  const read = reader.read.bind(reader);
  reader.read = async (stop) => {
    asked("unknown");
    const got = await read(stop);
    asked("found" in got ? "received" : /^No email from /.test(got.missing) ? "missing" : "unknown", true);
    return got;
  };
  return reader;
}

/** Saves the code a run asked its site's platform for (codeQuota.ts), and says what limit it learned. */
function recordCode(adapter: Adapter, profile: Profile, code: { at: number; result: CodeResult }): void {
  const platform = sitePlatform(adapter);
  const learned = quotas.record(platform, profile.email, { at: code.at, site: adapter.id, result: code.result });
  if (!learned) return;
  const message = msg("{platform} stopped sending codes after {count} to this address, so runs now ask it for at most {count} an hour per address.", { platform: platform.name, count: learned.codes });
  sendStatus(adapter.id, "running", message);
  if (cliYoloIds || trial || spoolDir) cliLog(`QUOTA ${platform.id}: ${message}`);
}

/** Whether the site's platform will send `email` a code now (codeQuota.ts). */
function quotaFor(adapter: Adapter, email: string): QuotaState {
  return quotas.state(sitePlatform(adapter), email);
}

/** Shows the sidebar the saved profile as a run changed it: its site questions. */
function showProfile(profile: Profile | null): void {
  if (profile) toSidebar("profile:update", profileView(profile));
}

/**
 * The profile as the sidebar shows it: a removed site's questions stay saved, so its answers are
 * back if the site is, but aren't listed or counted as open while it is out of the app.
 */
function profileView(profile: Profile): ProfileView {
  const view = toView(profile);
  return { ...view, siteQuestions: view.siteQuestions.filter((q) => adapters.some((a) => a.id === q.site)) };
}

/**
 * For a command-line YOLO run (--yolo or --test-yolo) or a spool runner's job: where the site's run
 * left the panel, and what the site says there, redacted, and with `--shots <dir>` (a spool job:
 * always) a screenshot of it, as evidence of how it ended.
 */
async function reportPage(siteId: string, profile: Profile, contents: WebContents): Promise<void> {
  const job = spoolJob.getStore();
  const say = (line: string) => {
    cliLog(line);
    job?.evidence.push(line);
  };
  // Gone once the app quits mid-run (see before-quit).
  if (!contents || contents.isDestroyed()) return;
  say(`RUN ${siteId} ${redactReason(profile, `PAGE ${pageAddress(contents.getURL())} | ${contents.getTitle()}`)}`);
  // Read from the page itself: a run parked or stopped has aborted its cdp.
  const complaints = await readPage<unknown>(contents, SITE_COMPLAINTS, 5000, "unavailable (no answer in 5 s)");
  // Entry by entry: a list of an invalid form's values can name a date's parts alone.
  say(`RUN ${siteId} SITE SAYS ${siteSays(profile, complaints)}`);
  const dir = option("--shots");
  const file = job ? job.screenshot : dir ? path.join(dir, `${siteId}-${Date.now()}.png`) : null;
  if (!file) return;
  try {
    const image = await contents.capturePage();
    if (image.isEmpty()) return;
    await mkdir(path.dirname(file), { recursive: true });
    // It shows the profile's values as the page does: for this user's eyes only.
    await writeFile(file, image.toPNG(), { mode: 0o600 });
  } catch (err) {
    console.error(`Could not save ${siteId}'s screenshot`, err);
  }
}

/** A run's message as it is saved: profile values and email addresses redacted. */
function redactReason(profile: Profile, message: string): string {
  return redactor(profile)(message.trim());
}

/**
 * Shows the sidebar a site's record a run saved: in its list, where the run is of the profile it
 * shows; otherwise (one of several profiles' runs at once) in that profile's marks on the rows.
 */
function sidebarLedger(siteId: string, record: SiteRecord): void {
  if (profileId() === activeProfileId()) toSidebar("ledger:update", siteId, record);
  else toSidebar("ledger:others");
}

/**
 * Saves how a run left its site to the ledger, and shows it in the sidebar. A run the user
 * watched also updates the site's entry in its section's last YOLO run, so a site run from
 * Needs you leaves it there once it's finished.
 */
function recordOutcome(adapter: Adapter, profile: Profile, ran: RunResult, mode: RunMode, startedAt: string, defer = false): Settled {
  const park = mode === "park";
  const attended = !park && !testRun;
  // A sign-up sent but maybe not finished (its emailed code or link unread) isn't counted yet.
  // A quote counts as an account only where asking for it makes one (QuoteAdapter.account).
  const makesAccounts = adapter.kind === "signup" || (adapter.kind === "quote" && !!adapter.account);
  // A run an adapter handed off, or that failed, with the site's words that this email has an
  // account there (a site family's own create step): the account exists, as the step filler's.
  const exists = makesAccounts && ["failed", "needs-user", "parked"].includes(ran.state) && ran.outcome !== "existing-account" ? accountExistsSaid(ran.message) : null;
  const result: RunResult = exists?.who === "email" ? { ...ran, state: "stopped", outcome: "existing-account", accountSaid: exists.said } : ran;
  const [state, message] = yoloOutcome(adapter, result, attended);
  const reason = redactReason(profile, message);
  const at = new Date().toISOString();
  const account = !makesAccounts ? undefined : result.outcome === "existing-account" ? "existing" : result.outcome === "submitted" && state === "done" ? "created" : undefined;
  // Whatever the page's wording quoted in it says, a prequalification left unsubmitted is to review,
  // and so is a hard-pull application filled for the user to submit.
  const ready = filledForUser(adapter, result);
  const need = state === "needs-user" ? (result.outcome === "review-before-submit" || ready ? "review" : needOf(reason)) : undefined;
  const prequal = result.prequal?.sent ? { ...result.prequal.outcome, said: redactReason(profile, result.prequal.outcome.said) } : undefined;
  // Which saved password to sign in with: only for an account the run made.
  const password = account === "created" ? result.password : undefined;
  // A platform that makes one address only so many new accounts (BigCommerce) counts each real
  // run that clicked the create button, made or not (codeQuota.ts accountResult), so later runs
  // are paced, and one it refused closes it.
  const platform = sitePlatform(adapter);
  const counted = !trial && makesAccounts && countsAccounts(platform)
    ? accountResult({ clicked: !!result.createClicked, created: account === "created", outcome: result.outcome, state: result.state })
    : null;
  if (counted) quotas.record(platform, profile.email, { at: Date.parse(startedAt), site: adapter.id, result: counted, ...(counted === "missing" && result.platformRefused ? { platform: true as const } : {}) });
  // Refused by its platform, which now makes this address no new accounts for a while: in a YOLO
  // run that may (`defer`), the site waits for it in the queue, its ledger entry left as it was.
  if (counted === "missing" && defer && park) {
    const quota = quotas.state(platform, profile.email);
    if (!quota.open) {
      const params = { platform: platform.name, time: new Date(quota.until).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) };
      const waits = quota.computer
        ? msg("{platform} didn't make the account, because it limits how many new accounts it makes on one computer. It runs again when {platform} makes new accounts on this computer again, about {time}.", params)
        : msg("{platform} didn't make the account, because it limits how many new accounts one address gets. It runs again when {platform} allows this address new accounts, about {time}.", params);
      return { state: "queued", reason: waits, deferred: { until: new Date(quota.until).toISOString(), reason: waits } };
    }
  }
  // A CleanTalk site, once CleanTalk listed this profile's address, is left out for this profile
  // (SiteRecord.skipped), not failed nor under Needs you (antiSpam.ts).
  const unrun = !trial && makesAccounts && result.state !== "cancelled" && (state === "failed" || state === "needs-user");
  const spam = unrun ? antiSpamSkip(reason, adapter.name) : null;
  if (spam) {
    const kept = ledger.record(profile.email, adapter.id, { state: result.state, done: false, reason: spam, at, skipped: spam });
    sidebarLedger(adapter.id, kept);
    const settled: Settled = { state: "skipped", reason: spam };
    if (attended) settleYoloEntry(adapter, { ...settled, startedAt, endedAt: at });
    return settled;
  }
  // A site that keeps one account per person, which this person has (the site says so, or another
  // profile here has it): the account exists, done for this profile, not failed nor under Needs
  // you (onePerPerson.ts).
  const person = unrun
    ? personAccount({ id: adapter.id, platform }, { state, reason }, () => otherProfiles(), ONE_PER_PERSON_PLATFORMS.has(platform.id) ? adapters.filter((a) => sitePlatform(a).id === platform.id).map((a) => a.id) : [])
    : null;
  if (person) {
    const kept = ledger.record(profile.email, adapter.id, { state: "stopped", done: true, reason: person, at, account: "existing" });
    sidebarLedger(adapter.id, kept);
    const settled: Settled = { state: "done", reason: person, account: "existing" };
    if (attended) settleYoloEntry(adapter, { ...settled, startedAt, endedAt: at });
    return settled;
  }
  const record: SiteRecord = {
    // A hard-pull application filled for the user to submit stays ready to submit, under Needs you.
    state: park && state === "needs-user" && !ready ? "parked" : result.state, done: state === "done", reason, at,
    ...(account ? { account } : {}), ...(account === "created" ? { signedUpAt: startedAt } : {}), ...(password ? { password } : {}), ...(need ? { need } : {}), ...(prequal ? { prequal } : {}),
  };
  // A run stopped part way leaves a site under Needs you there, with what for.
  const before = ledger.records(profile.email)[adapter.id];
  const kept = result.state === "cancelled" && needsYou(before) ? before! : ledger.record(profile.email, adapter.id, record);
  sidebarLedger(adapter.id, kept);
  const settled: Settled = { state, reason, ...(need ? { need } : {}), ...(account === "existing" ? { account } : {}) };
  // A run stopped part way leaves the site as it was.
  if (attended && result.state !== "cancelled") settleYoloEntry(adapter, { ...settled, startedAt, endedAt: at });
  return settled;
}

/**
 * The answers the account's other profiles here gave to the profile in use's unanswered site
 * questions (answersFromOthers), for the editor to offer. None where a profile can't be read.
 */
async function otherSiteAnswers(): Promise<OfferedAnswer[]> {
  const mine = await loadProfile().catch(() => null);
  if (!mine) return [];
  const active = profilesView().profiles.find((p) => p.id === profileId())?.name;
  try {
    const others = profilesContent()
      .filter((c) => c.name !== active && c.profile)
      .map((c) => ({ name: c.name, siteQuestions: validateProfile(c.profile as Partial<Profile>).siteQuestions }));
    return answersFromOthers(validateProfile(mine).siteQuestions, others);
  } catch (err) {
    console.error("Could not read the other profiles' site answers", err);
    return [];
  }
}

/** The other profiles on this computer, each with the sites its ledger has an account on (personSkip). */
function otherProfiles(): OtherProfile[] {
  const { active, profiles } = profilesView();
  return profiles.filter((p) => p.id !== active).map((p) => ({
    name: p.name,
    accounts: Object.entries(lastRecordsIn(profileStore(p.id).dir, trial)).filter(([, r]) => r.account).map(([id]) => id),
  }));
}

/**
 * Sets a site's entry in its section's last YOLO run, and in the last Everything run, which have
 * ended, to how a later run left it: a single run, or one in a pass over Needs you.
 */
function settleYoloEntry(adapter: Adapter, update: Omit<YoloSite, "id" | "name">): void {
  // Its section's last run, and the last Everything run, either of which may have it.
  for (const scope of [adapter.kind ?? "prequal", EVERYTHING] as const) {
    const run = lastYoloRun(scope);
    const entry = run?.test === trial ? run.sites.find((s) => s.id === adapter.id) : undefined;
    if (!run || !entry) continue;
    delete entry.need;
    Object.assign(entry, update);
    publishYolo(run);
  }
}

// YOLO runs

function isKind(kind: unknown): kind is SiteInfo["kind"] {
  return kind === "prequal" || kind === "hardpull" || kind === "signup" || kind === "quote";
}

function isSection(section: unknown): section is SiteSection {
  return SITE_SECTIONS.includes(section as SiteSection);
}

/** Whether a site is in a section: of its kind, or a simple sign-up (simpleSignups.ts). */
function inSectionOf(adapter: Adapter, section: SiteSection): boolean {
  return section === "simple" ? isSimpleSignup(adapter) : (adapter.kind ?? "prequal") === section;
}

/** The section an Everything run runs a site under: a simple sign-up's own, any other's its kind's. */
function everythingSection(adapter: Adapter): SiteSection {
  return isSimpleSignup(adapter) ? "simple" : adapter.kind ?? "prequal";
}

/** The kind of sites a YOLO run of `scope` asks the free trial for (trialAllows): an Everything run's are its sign-ups (yoloSites). */
function trialKind(scope: YoloScope): SiteInfo["kind"] {
  return scope === EVERYTHING ? "signup" : sectionKind(scope);
}

/** A Needs you group, or null for all of them. */
function isNeedOrAll(need: unknown): need is Need | null {
  return need === null || NEEDS.includes(need as Need);
}

/**
 * A section's sites in list order, or every section's in an Everything run's (everythingOrder):
 * those a YOLO run of it takes, the Hard pull applications only where its start picks them
 * (`hardPull`). On the free trial, an Everything run takes only the sign-ups and simple sign-ups,
 * all the trial covers.
 */
function yoloSites(scope: YoloScope, hardPull = false): Adapter[] {
  const listed = cliYoloIds ? adapters.filter((a) => cliYoloIds!.includes(a.id)) : adapters;
  if (scope !== EVERYTHING) return listed.filter((a) => inSectionOf(a, scope));
  const signupsOnly = onTrial();
  return everythingOrder(listed, everythingSection, hardPull).filter(({ section }) => !signupsOnly || sectionKind(section) === "signup").map(({ site }) => site);
}

/** The profile in use's YOLO runs. */
function yoloDir(): string {
  return path.join(profileDir(), "yolo-runs");
}

/** A YOLO run's summary, sealed (sealed.ts). */
function yoloFile(run: YoloRun): string {
  return path.join(yoloDir(), `${run.startedAt.replace(/[:.]/g, "-")}-${run.kind}.bin`);
}

/**
 * Saves the run, sealed, in the profile it is of (the one a call is in), so its summary survives
 * closing the app, and shows it in the sidebar: as its own, where it is of the profile the sidebar
 * shows, and with the other profiles' parts of a run of several at once (yolo:group). A pass over
 * Needs you isn't saved: the ledger has how it left each site.
 */
function publishYolo(run: YoloRun): void {
  if (!run.attended) {
    try {
      mkdirSync(path.dirname(yoloFile(run)), { recursive: true });
      writeSealed(yoloFile(run), profileVault(), run);
      // An older version's copy of the run, which this one has continued.
      rmSync(plainOf(yoloFile(run)), { force: true });
    } catch (err) {
      console.error("Could not save the YOLO run's summary", err);
      warnUser(msg("The YOLO run's summary couldn't be saved: {@why}. Each site's outcome is still saved in the site list.", { why: whyNotSaved(err) }));
    }
  }
  if (profileId() === activeProfileId()) toSidebar("yolo:status", run);
  if (yolos.length > 1 && yolos.some((part) => part.run === run)) toSidebar("yolo:group", yoloGroupView());
}

/** Publishes `part`'s run (publishYolo) in its own profile, from a call that may be in another's (Stop, from the sidebar). */
function publishPart(part: YoloPart): void {
  withProfileId(part.profile, () => publishYolo(part.run));
}

/**
 * The YOLO run of several profiles at once going on, or the last, as the sidebar shows it; null
 * for none. Before one this session (or of another kind than `kind`, where asked), the profile in
 * use's latest saved run of several (of `kind`), with each other profile's saved run of the same
 * start (YoloRun.group).
 */
function yoloGroupView(kind?: YoloScope): YoloGroupView | null {
  if (yolos.length > 1 && (!kind || yolos[0]!.run.kind === kind)) return { parts: yolos.map(({ profile, name, run }) => ({ profile, name, run })) };
  if (yolos.length && !kind) return null;
  const { active, profiles } = profilesView();
  const saved = savedYoloRuns();
  const own = kind ? (saved[kind]?.group ? saved[kind] : undefined) : Object.values(saved).filter((run) => run.group).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  if (!own) return null;
  const parts = profiles.flatMap(({ id, name }) => {
    let run: YoloRun | undefined;
    try {
      run = id === active ? own : withProfileId(id, () => savedYoloRuns()[own.kind]);
    } catch (err) {
      console.error("Could not read another profile's YOLO runs", err);
    }
    return run?.group === own.group ? [{ profile: id, name, run: run! }] : [];
  });
  return parts.length > 1 ? { parts } : null;
}

/** `group` with each ended part's sites under Needs you that still need its profile (YoloGroupView's `needing`), read from its ledger. */
async function withNeeding(group: YoloGroupView | null): Promise<YoloGroupView | null> {
  if (!group) return null;
  const parts = await Promise.all(group.parts.map(async (part) => {
    if (!part.run.endedAt && !part.run.interrupted) return part;
    try {
      const records = await withProfileId(part.profile, async () => {
        const stored = await loadProfile();
        return stored ? ledger.records(testEmail ?? stored.email) : {};
      });
      return { ...part, needing: part.run.sites.filter((s) => s.state === "needs-user" && needsYou(records[s.id])).map((s) => s.id) };
    } catch (err) {
      console.error("Could not read another profile's site outcomes", err);
      return part;
    }
  }));
  return { parts };
}

/** A section's last YOLO run, or the last Everything run, not a pass over Needs you: the one going on, or the last saved, of the profile a call is in. */
function lastYoloRun(scope: YoloScope): YoloRun | undefined {
  const own = yoloOf()?.run;
  return own?.kind === scope && !own.attended ? own : savedYoloRuns()[scope];
}

/** The latest saved YOLO run of each section, and of every section. */
function savedYoloRuns(): Partial<Record<YoloScope, YoloRun>> {
  const dir = yoloDir();
  const latest: Partial<Record<YoloScope, YoloRun>> = {};
  // Newest first, by the start time each is named by: only each section's newest that can be read
  // is. Each is sealed; one an older version wrote in plaintext beside them is sealed as it is read.
  const files = existsSync(dir) ? [...new Set(readdirSync(dir).filter((f) => /\.(bin|json)$/.test(f)).map((f) => f.replace(/\.json$/, ".bin")))].sort().reverse() : [];
  for (const file of files) {
    const named = /-([a-z]+)\.bin$/.exec(file)?.[1];
    if (isScope(named) && latest[named]) continue;
    try {
      const run = readResult(path.join(dir, file), profileVault(), YOLO_RUN);
      if (run && isScope(run.kind)) latest[run.kind] ??= run;
    } catch (err) {
      console.error(`Could not read the YOLO summary ${file}`, err);
    }
  }
  for (const run of Object.values(latest)) {
    // A saved run that never ended was cut short by the app closing (or is the one going on).
    if (run.endedAt) continue;
    run.interrupted = true;
    delete run.waiting;
    for (const entry of run.sites) {
      if (entry.state !== "running") continue;
      entry.state = "stopped";
      entry.reason = msg("The app closed during this site's run.");
    }
  }
  return latest;
}

/**
 * Where a site's run leaves it in a YOLO run, and why, worded for a summary read after the panel
 * has moved on to the next site. `attended`: a run the user watched, not one parked in a YOLO
 * run, so a prequalification's final step is in front of them in the panel.
 */
function yoloOutcome(adapter: Adapter, { state, message, outcome, emailed, prequal, accountSaid, rateCheckSaid }: RunResult, attended = false): [YoloState, string] {
  switch (state) {
    case "submitted":
      if (prequal?.sent) return ["done", message];
      if (emailed === "link unread") return ["needs-user", message.startsWith("Sign-up sent. ") ? msg("Sign-up sent, but it may not be finished. {@rest}", { rest: message.slice("Sign-up sent. ".length) }) : message];
      if (emailed === "code unread") {
        return ["needs-user", msg("Sign-up sent, but it may not be finished. This site emails a code to finish the account, and Gmail isn't connected to read it. Check your email, then sign in on the site to finish.")];
      }
      if (adapter.kind === "quote") return ["done", msg("Quote asked for; nothing was bought or applied for.")];
      return ["done", emailed === "link opened" ? msg("Sign-up sent, and the link it emailed you was opened.") : YOLO_MESSAGE.submitted];
    case "results":
      return ["done", YOLO_MESSAGE["results-page"]];
    case "ready-to-submit":
      // Left for review, with why: its final page didn't say the check is a soft pull.
      if (outcome === "review-before-submit") return ["needs-user", message];
      // A hard-pull application, filled for the user to submit: in front of them where they watched,
      // else under Needs you, to run again and submit.
      if (adapter.kind === "hardpull") return attended ? ["done", message] : ["needs-user", APPLICATION_PARKED];
      // A review-only rate check, filled for the user to submit, the same: with the lender's own soft-inquiry sentence.
      if (isReviewOnly(adapter) && outcome === "final-step") return attended ? ["done", message] : ["needs-user", rateCheckMessage(rateCheckSaid ?? "", true)];
      // A sign-up stops on its create button only in a test run; a prequalification always does.
      return adapter.kind === "signup" || adapter.kind === "quote" || attended
        ? ["done", message]
        : ["needs-user", msg("Filled up to its final step, which you submit yourself. Run it again to review it in the panel.")];
    case "stopped":
      return outcome === "existing-account" ? ["done", accountSaid ? msg("Account already exists: the site says \"{said}\"", { said: accountSaid }) : YOLO_MESSAGE["existing-account"]]
        : outcome === "unrecognized-page" ? ["needs-user", YOLO_MESSAGE["unrecognized-page"]]
        : ["needs-user", message];
    case "parked":
      return ["needs-user", message];
    case "cancelled":
      return ["stopped", message];
    default:
      return ["failed", message];
  }
}

/**
 * The sites a YOLO run of the section, or of every section, takes, in its order (yoloSites): those
 * the ledger doesn't have as done or with an account for the saved profile's email, or with
 * `includeDone` those done too; never one left out for the profile (SiteRecord.skipped).
 */
async function yoloQueue(scope: YoloScope, includeDone: boolean, hardPull = false): Promise<Adapter[]> {
  const stored = await loadProfile();
  const records = stored ? ledger.records(testEmail ?? stored.email) : {};
  return yoloSites(scope, hardPull).filter((a) => !isSkipped(records[a.id]) && (includeDone || !isDone(records[a.id])));
}

/**
 * What a YOLO run of `scope` would do, for its confirmation. An Everything run's leaves the Hard
 * pull applications out, and says how many it would add were they picked (YoloPlan.hardPull).
 */
async function planYolo(scope: YoloScope): Promise<YoloPlan> {
  const queue = await yoloQueue(scope, false);
  const waiting = codesWaiting(queue, await runEmail());
  const all = await yoloQueue(scope, true);
  const plan: YoloPlan = { kind: scope, count: queue.length, done: all.length - queue.length, test: trial, ...(waiting.length ? { waiting } : {}) };
  if (scope !== EVERYTHING) return plan;
  const [hardQueue, hardAll] = onTrial() ? [[], []] : await Promise.all([yoloQueue("hardpull", false), yoloQueue("hardpull", true)]);
  const hardPull = hardAll.length ? { hardPull: { count: hardQueue.length, done: hardAll.length - hardQueue.length } } : {};
  return { ...plan, sections: planSections(queue, all, everythingSection), ...(onTrial() ? { trialOnly: true } : {}), ...hardPull };
}

/**
 * The Profile check (profileCheck.ts) of the profile in use, for the sites a YOLO run of
 * `ask.scope` would take, or with no scope every site it has left to run: null before its details
 * are saved, or where they can't be read. Nothing of it is logged, and it loads no site.
 */
async function profileCheckOf(ask: ProfileCheckAsk): Promise<ProfileCheck | null> {
  const stored = await loadProfile().catch(() => null);
  if (!stored) return null;
  const records = typeof stored.email === "string" ? ledger.records(testEmail ?? stored.email) : {};
  // With no scope, what an Everything run with the Hard pull applications would take: every site left that the plan runs.
  const sites = ask.scope ? await yoloQueue(ask.scope, ask.includeDone, ask.hardPull) : await yoloQueue(EVERYTHING, false, true);
  return checkProfile(stored, sites.map((a) => ({ id: a.id, kind: a.kind ?? "prequal" })), records, new Date());
}

/**
 * Starts a YOLO run (yoloStart.ts): of a section's sites, or of every section's, for the profile in
 * use or for several profiles at once (YoloStart.profiles), each in its own profile. Validates up
 * front, like startRun; each part's queue then runs on, reported as yolo:status events (the profile
 * in use's) and yolo:group ones (a run of several), with its share of the sites at once, and
 * yoloDone ends with them all. The one way a YOLO run starts, whoever asks: the sidebar's YOLO, a
 * scheduled run's passes (startScheduled), and the phone's relay, whose request is checked first
 * (yoloStart.ts checkYoloStart). Resolves with the runs once they have started; another start
 * asked meanwhile is refused (oneStart).
 */
async function startYoloRun(start: YoloStart): Promise<YoloRun[]> {
  let started: YoloRun[] = [];
  await oneStart(async () => {
    started = await startYolo<Adapter>(start, {
      check: (scope) => {
        canRun();
        trialAllows(trialKind(scope));
      },
      inUse: activeProfileId,
      nameOf: nameOfProfile,
      inProfile: (profile, work) => withProfileId(profile, work),
      ready: async () => {
        await sessionForRun();
        return (await claimedForRun()).fingerprint;
      },
      queue: yoloQueue,
      total: (scope, hardPull) => yoloSites(scope, hardPull).length,
      sectionOf: everythingSection,
      charge: (fingerprint) => chargedForRun(fingerprint),
      test: trial,
      begin: beginYolos,
      now: Date.now,
    });
  });
  return started;
}

/** Profile `profile`'s name, as the profile menu has it. */
function nameOfProfile(profile: string): string {
  return profilesView().profiles.find((p) => p.id === profile)?.name ?? "A profile";
}

/**
 * Each profile's run of `runs` said to the backend (chargedForRun), in its own profile, as the
 * person claimed for it; should one fail, those already said are told so (StartedRun.failed, which
 * refunds a charged run), and it throws why, naming the profile where there are several.
 */
async function chargedForEach(runs: ReadonlyArray<{ profile: string; fingerprint: string | null }>): Promise<StartedRun[]> {
  const charges: StartedRun[] = [];
  try {
    for (const { profile, fingerprint } of runs) charges.push(await withProfileId(profile, () => chargedForRun(fingerprint)));
  } catch (err) {
    for (const charge of charges) void charge.failed(err);
    const failed = runs[charges.length];
    throw runs.length > 1 && failed ? new Error(msg("{profile}: {@problem}", { profile: nameOfProfile(failed.profile), problem: err instanceof Error ? err.message : String(err) })) : err;
  }
  return charges;
}

/**
 * Shows each profile's run of a YOLO start and runs its queue (runYolo), in its own profile, all
 * at once, sharing the computer's Sites at once (yoloQueue.ts QueueGroup); yoloDone ends once they
 * all have, and the phones that asked are told it finished.
 */
function beginYolos(parts: ReadonlyArray<{ profile: string; run: YoloRun; charge: StartedRun; parallel: number }>): void {
  yolos = parts.map(({ profile, run }) => ({ profile, name: nameOfProfile(profile), run, endWait: null, refused: null }));
  const group = new QueueGroup();
  const begun = yolos.map((part, i) => withProfileId(part.profile, () => {
    publishYolo(part.run);
    return runYolo(part, parts[i]!.charge, group);
  }));
  yoloDone = Promise.allSettled(begun).then((ended) => {
    // The phones that asked are told it finished, once a site of it ran.
    notifyFinished(yolos.filter((part, i) => ended[i]?.status === "fulfilled" && ended[i].value && part.run.endedAt));
    const failed = ended.find((result) => result.status === "rejected");
    if (failed) throw failed.reason;
  });
}

/**
 * Continues the last YOLO run of the section, or of every section, stopped or cut short, of each
 * profile `shares` names (the profile in use's alone, or several at once), with the sites it
 * didn't get to (as many as each share's count), each share's at once.
 */
async function resumeYolo(scope: YoloScope, shares: readonly YoloShare[]): Promise<void> {
  canRun();
  trialAllows(trialKind(scope));
  const several = shares.length > 1;
  const said = (profile: string, message: string) => new Error(several ? msg("{profile}: {@problem}", { profile: nameOfProfile(profile), problem: message }) : message);
  const ready: Array<{ share: YoloShare; run: YoloRun; left: YoloSite[]; fingerprint: string | null }> = [];
  for (const share of shares) {
    ready.push(await withProfileId(share.profile, async () => {
      const run = lastYoloRun(scope);
      const left = run ? yoloLeft(run) : [];
      if (!run || !left.length) throw said(share.profile, msg("That YOLO run has no sites left to run"));
      if (run.test !== trial) throw said(share.profile, run.test ? msg("That was a test YOLO run: continue it in test mode.") : msg("That YOLO run wasn't a test: continue it outside test mode."));
      if (left.length !== share.count) throw said(share.profile, msg("That YOLO run changed. Click Continue again."));
      await sessionForRun();
      const { fingerprint } = await claimedForRun();
      return { share, run, left, fingerprint };
    }));
  }
  // Within a day of its pass, part of it (while the profile is the same person); after, a pass of its own.
  const charges = await chargedForEach(ready.map(({ share, fingerprint }) => ({ profile: share.profile, fingerprint })));
  const at = new Date().toISOString();
  // Continued together: one group, the first's where they were one, so a later Continue takes them up together again.
  const group = several ? (ready.every(({ run }) => run.group && run.group === ready[0]!.run.group) ? ready[0]!.run.group! : at) : undefined;
  beginYolos(ready.map(({ share, run, left }, i) => {
    run.resumedAt = at;
    if (group) run.group = group;
    requeue(run, left, share.parallel);
    return { profile: share.profile, run, charge: charges[i]!, parallel: share.parallel };
  }));
}

/**
 * Runs the sites `ids` of the section's last YOLO run of each profile `items` names, the one
 * started at its `startedAt`, again, those of them still failed, its `parallel` at once, all at
 * once: a scheduled run's one retry of them (schedule.ts). Each is marked as retried. Answers each
 * profile's run, or null where none is still failed (run by hand since, say).
 */
async function retryYolo(section: SiteSection, items: ReadonlyArray<{ profile: string; startedAt: string; ids: readonly string[]; parallel: number }>): Promise<Array<YoloRun | null>> {
  canRun();
  trialAllows(trialKind(section));
  const ready: Array<{ profile: string; run: YoloRun; again: YoloSite[]; parallel: number; fingerprint: string | null } | null> = [];
  for (const { profile, startedAt, ids, parallel } of items) {
    ready.push(await withProfileId(profile, async () => {
      const run = lastYoloRun(section);
      if (!run || run.startedAt !== startedAt || run.test !== trial) throw new Error(items.length > 1 ? msg("{profile}: {@problem}", { profile: nameOfProfile(profile), problem: msg("Another YOLO run of its section has run since.") }) : msg("Another YOLO run of its section has run since."));
      const again = run.sites.filter((s) => ids.includes(s.id) && s.state === "failed");
      if (!again.length) return null;
      await sessionForRun();
      const { fingerprint } = await claimedForRun();
      return { profile, run, again, parallel: Math.min(parallel, again.length), fingerprint };
    }));
  }
  const going = ready.filter((r) => r !== null);
  if (!going.length) return ready.map(() => null);
  // Within a day of its pass, part of it, as a Continue is.
  const charges = await chargedForEach(going.map(({ profile, fingerprint }) => ({ profile, fingerprint })));
  const at = new Date().toISOString();
  beginYolos(going.map(({ profile, run, again, parallel }, i) => {
    for (const entry of again) entry.retried = true;
    run.retriedAt = at;
    requeue(run, again, parallel);
    return { profile, run, charge: charges[i]!, parallel };
  }));
  return ready.map((r) => r?.run ?? null);
}

/** Puts `entries` of the ended `run` back in its queue, `parallel` of them at once, for beginYolos to run it on. */
function requeue(run: YoloRun, entries: readonly YoloSite[], parallel: number): void {
  for (const entry of entries) {
    Object.assign(entry, { state: "queued", reason: "" });
    delete entry.startedAt;
    delete entry.endedAt;
    delete entry.deferred;
    delete entry.account;
  }
  delete run.endedAt;
  delete run.interrupted;
  delete run.waiting;
  if (parallel > 1) run.parallel = parallel;
  else delete run.parallel;
  run.stopping = false;
  delete run.stoppedFor;
  delete run.leftFor;
}

/**
 * The section's Needs you sites, those of `need` or all of them, group by group (NEEDS) and in
 * list order within each: those a pass over Needs you takes.
 */
function passQueue(section: SiteSection, need: Need | null, records: Record<string, SiteRecord>): Adapter[] {
  const group = (a: Adapter) => NEEDS.indexOf(needsYou(records[a.id])!);
  return yoloSites(section)
    .filter((a) => {
      const what = needsYou(records[a.id]);
      return !!what && (!need || what === need);
    })
    .sort((a, b) => group(a) - group(b));
}

async function planPass(section: SiteSection, need: Need | null): Promise<YoloPlan> {
  const stored = await loadProfile();
  const count = stored ? passQueue(section, need, ledger.records(testEmail ?? stored.email)).length : 0;
  return { kind: section, count, done: 0, test: trial };
}

/** Validates up front, like startYolo; the pass then runs on as a YOLO run that waits for the user, of the profile in use. */
async function startPass(section: SiteSection, need: Need | null, count: number): Promise<void> {
  canRun();
  trialAllows(trialKind(section));
  await sessionForRun();
  const { profile, fingerprint } = await claimedForRun();
  const queue = passQueue(section, need, ledger.records(profile.email));
  if (queue.length !== count) throw new Error(msg("The Needs you list changed. Click Go through again."));
  if (!queue.length) throw new Error(msg("No sites need you"));
  const charge = await chargedForRun(fingerprint);
  const run: YoloRun = {
    kind: section,
    test: trial,
    attended: true,
    startedAt: new Date().toISOString(),
    stopping: false,
    sites: queue.map(({ id, name }) => ({ id, name, state: "queued", reason: "" })),
  };
  beginYolos([{ profile: activeProfileId(), run, charge, parallel: 1 }]);
}

/** The address a run fills in: the saved profile's, or --test-email's in a test run that has one. */
async function runEmail(): Promise<string> {
  return testEmail ?? (await loadProfile())?.email ?? "";
}

/**
 * The inbox a run's sites' emails are read from, as a key (inboxKey): the Gmail connected, else the
 * address it fills in. Two profiles' runs that read one inbox (a profile whose address forwards to
 * another's Gmail, connected to it) never wait for an email from one sender at once.
 */
async function runInbox(): Promise<string> {
  const { connected, account } = await gmailConnection().catch(() => ({ connected: false, account: null }));
  return inboxKey(connected && account && !testEmail ? account : await runEmail());
}

/**
 * Runs a profile's part of a YOLO run (`part`, in its profile): its queued sites in order
 * (runQueue), as many at once as it takes (YoloRun.parallel). The profile the sidebar shows has
 * its first site in the site panel and the others each in a hidden window beside it; another
 * profile's are each in a hidden window, in its own browser storage. A run of several profiles at
 * once shares `group` with the others. A pass over Needs you takes one at a time, in the panel, as
 * it waits for the user. Its first site waits on the backend (beforeFirstSite); a run that fails
 * before its first site says so (`charge.failed`), which refunds a charged one. Resolves with
 * whether any of its sites started.
 */
async function runYolo(part: YoloPart, charge: StartedRun, group: QueueGroup): Promise<boolean> {
  const { run } = part;
  part.refused = null;
  const first = beforeFirstSite(charge, (err) => {
    run.stopping = true;
    part.refused = err instanceof Error ? err.message : String(err);
  });
  let started = false;
  let hidden: Array<Lane & { close(): void }> = [];
  try {
    const parallel = run.attended ? 1 : Math.min(Math.max(1, run.parallel ?? 1), MAX_PARALLEL);
    const panel = part.profile === activeProfileId();
    const [width, height] = site.getBounds().width > 0 ? [site.getBounds().width, site.getBounds().height] : [1280, 900];
    hidden = Array.from({ length: parallel - (panel ? 1 : 0) }, () => hiddenLane({ partition: profilePartition(), parent: sidebar, width, height, allowed: isAllowedUrl, opened: (contents, adapter) => requests.open(contents, adapter) }));
    await runQueue<Lane>(run, {
      adapter: findAdapter,
      platformOf: sitePlatform,
      quota: async (adapter, pending, pendingHere) => quotas.state(sitePlatform(adapter), await runEmail(), Date.now(), pending, pendingHere),
      // Read for each site, as the profile can change while the queue runs.
      runSite: async (adapter, lane, entry) => {
        started = true;
        await first();
        const lateLink = entry.lateEmail?.kind === "link" ? Date.parse(entry.lateEmail.since) : undefined;
        // A site its platform refused once in this run goes under Needs you the second time.
        return runSite(adapter, await profileForRun(), run.attended ? "pass" : "park", undefined, lane, undefined, false, { defer: !entry.platformRefused, ...(lateLink ? { lateLink } : {}) });
      },
      lanes: [...(panel ? [panelLane()] : []), ...hidden],
      group,
      inbox: await runInbox(),
      // A command-line run loads its sites no faster than one every --gap seconds.
      gapMs: cliYoloIds ? cliGapMs : 0,
      spacingMs: parallel > 1 || yolos.length > 1 ? Math.max(START_SPACING_MS, cliYoloIds ? cliGapMs : 0) : 0,
      platformSpacingMs: parallel > 1 || yolos.length > 1 ? PLATFORM_SPACING_MS : 0,
      publish: publishYolo,
      ...(cliYoloIds ? { log: (line: string) => console.log(line) } : {}),
      onWait: (end) => {
        part.endWait = end;
      },
      // A run the user started runs its failed sites once more at its end; a scheduled run does that
      // itself (schedule.ts), a pass over Needs you waits for the user, and a command-line run ends.
      ...(!run.attended && !scheduled && !cliYoloIds ? { retryAfterMs: RETRY_AFTER_MS } : {}),
      // At its end, Gmail looked in once more for the codes and links that came after their site's
      // wait (a test run reads none), each site's own wait kept at WAIT_MS.
      ...(!run.attended && !cliYoloIds && !trial ? { emailCame: lateEmailCame } : {}),
    });
    // Ended with no site started (every one left for the next run, its platform taking none now,
    // or Stop before the first): a charged run is refunded, as one that failed to start is.
    if (!started) void charge.failed(new Error(run.leftFor ? `No site started: ${run.leftFor.map((left) => left.cause).join("; ")}` : "The run ended before its first site started."));
  } catch (err) {
    // Failed before any site started: a charged run is refunded.
    if (!started) void charge.failed(err);
    throw err;
  } finally {
    for (const lane of hidden) lane.close();
    afterTrialRun();
  }
  return started;
}

/** Whether `adapter`'s emailed code or link has reached Gmail since `since` (ms): one look, for the sweep at a YOLO run's end. */
async function lateEmailCame(adapter: Adapter, _kind: "code" | "link", since: number): Promise<boolean> {
  const reader = gmailReader(adapter, { signal: new AbortController().signal, startedAt: since, fromStart: true, waitMs: POLL_MS, log: () => undefined });
  return !!reader && "found" in (await reader.read());
}

/** Stops the YOLO run going on after the sites running: every profile's part of it. */
function stopYolo(): void {
  for (const part of yolos) {
    if (part.run.endedAt || part.run.stopping) continue;
    part.run.stopping = true;
    publishPart(part);
    part.endWait?.();
  }
}

/** Ends the YOLO run's waits before its next site now: every profile's part's. */
function endYoloWaits(): void {
  for (const part of yolos) part.endWait?.();
}

/** Of these sites, those whose platform won't send `email` another code yet, by platform: for a YOLO run's confirmation. */
function codesWaiting(sites: Adapter[], email: string): NonNullable<YoloPlan["waiting"]> {
  const byPlatform = new Map<string, { platform: string; count: number; until: string }>();
  for (const adapter of sites) {
    const quota = quotaFor(adapter, email);
    if (quota.open) continue;
    const platform = sitePlatform(adapter);
    const entry = byPlatform.get(platform.id) ?? { platform: platform.name, count: 0, until: new Date(quota.until).toISOString() };
    entry.count++;
    byPlatform.set(platform.id, entry);
  }
  return [...byPlatform.values()];
}

// Scheduled runs: YOLO runs at a time of day, while the app is open (schedule.ts)

/** The scheduled runs, each account's. */
/**
 * The profile in use's inbox cleanup (inboxCleanup.ts): its sign-ups' marketing email, unsubscribed
 * from once per sender, on the user's Clean up now or after a scheduled run's sites.
 */
const inboxCleanup = new InboxCleanup({
  file: () => cleanupFile(profileDir()),
  vault: profileVault,
  account: async () => {
    const status = await gmailConnection();
    return status.connected ? status.account ?? "connected" : null;
  },
  sites: async () => {
    const profile = await loadProfile();
    return profile ? cleanupSites(adapters, ledger.records(profile.email)) : [];
  },
  name: (id) => adapters.find((a) => a.id === id)?.name,
  deps: {
    messages: (senders, since, signal) => cleanupMessages(senders, since, MESSAGES_PER_SITE, signal),
    message: wholeMessage,
    oneClick: oneClickUnsubscribe,
    page: (href, signal) => pageUnsubscribe(href, signal, { parent: sidebar }),
    pause: (ms, signal) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms);
        signal.addEventListener("abort", () => {
          clearTimeout(timer);
          resolve();
        }, { once: true });
      }),
    now: Date.now,
  },
  publish: (view) => toSidebar("inbox:status", view),
  warn: warnUser,
});

/**
 * The profile in use's Welcome offers (welcomeOffers.ts): the discounts its stores emailed after the
 * sign-ups made here. Never in a test run, whose sign-ups make no account.
 */
const welcomeOffers = new WelcomeOffers({
  file: () => welcomeFile(profileDir()),
  vault: profileVault,
  // A build with no backend has no account, and no policy to agree to.
  agreed: () => !trial && (backend().config.state !== "configured" || agreesToWelcome(backend().auth.acceptedTerms())),
  gmail: async () => {
    const { connected, account, address, mismatch } = await gmailConnection();
    return connected ? { account: account ?? "connected", address, mismatch } : null;
  },
  stores: async () => {
    const email = (await loadProfile())?.email;
    if (!email) return { stores: [], add: () => undefined };
    return {
      stores: welcomeStores(adapters, ledger.records(email), (a) => siteCategory(a, domainOf(a.startUrl))),
      add: (siteId, offers) => ledger.addWelcome(email, siteId, offers),
    };
  },
  offers: async () => Object.fromEntries(Object.entries(await activeRecords()).flatMap(([id, { welcome }]) => (welcome ? [[id, welcome]] : []))),
  setMark: async (siteId, id, mark) => {
    const of = profileId();
    const email = (await loadProfile())?.email;
    // Another profile in use by now: the mark was the last one's.
    if (email && profileId() === of) ledger.markWelcome(email, siteId, id, mark, new Date().toISOString());
  },
  listed: (siteId) => storeUrl(adapters, siteId) !== null,
  deps: {
    messages: (senders, since, until, signal) => welcomeMessages(senders, since, until, MESSAGES_PER_STORE, signal),
    message: wholeMessage,
    now: Date.now,
  },
  publish: (view) => toSidebar("welcome:status", view),
  warn: warnUser,
});

/** The Welcome offers list: its view, its setting, Check now, an offer's marks and Open store. */
function registerWelcomeIpc(): void {
  ipcMain.handle("welcome:get", (event): Promise<WelcomeOffersView> => {
    fromApp(event);
    return welcomeOffers.view();
  });
  ipcMain.handle("welcome:set", (event, on: unknown): Promise<WelcomeOffersView> => {
    fromApp(event);
    if (typeof on !== "boolean") throw new Error("Bad Welcome offers request");
    return welcomeOffers.set(on);
  });
  ipcMain.handle("welcome:check", async (event, asked: unknown): Promise<WelcomeOffersView> => {
    fromApp(event);
    await welcomeOffers.check(asked === true);
    return welcomeOffers.view();
  });
  ipcMain.handle("welcome:mark", (event, siteId: unknown, id: unknown, mark: unknown): Promise<WelcomeOffersView> => {
    fromApp(event);
    const { used, hidden } = (mark ?? {}) as { used?: unknown; hidden?: unknown };
    if (typeof siteId !== "string" || typeof id !== "string" || (typeof used === "boolean") === (typeof hidden === "boolean")) throw new Error("Bad Welcome offers request");
    return welcomeOffers.setMark(siteId, id, typeof used === "boolean" ? { used } : { hidden: hidden as boolean });
  });
  ipcMain.on("welcome:copy", (event, code: unknown) => {
    if (appEvent(event) && typeof code === "string" && /^[A-Za-z0-9-]{3,24}$/.test(code)) clipboard.writeText(code);
  });
  ipcMain.on("welcome:open", (event, siteId: unknown) => {
    if (!appEvent(event)) return;
    const url = snapshotAnswers ? null : storeUrl(adapters, siteId);
    if (url) void shell.openExternal(url);
  });
}

/** The sidebar's inbox cleanup card: its view, its setting, Clean up now and Stop. */
function registerInboxCleanupIpc(): void {
  ipcMain.handle("inbox:get", (event): Promise<InboxCleanupView> => {
    fromApp(event);
    return inboxCleanup.view();
  });
  ipcMain.handle("inbox:set", (event, on: unknown, withSchedule: unknown): Promise<InboxCleanupView> => {
    fromApp(event);
    if (typeof on !== "boolean" || typeof withSchedule !== "boolean") throw new Error("Bad inbox cleanup request");
    return inboxCleanup.set(on, withSchedule);
  });
  ipcMain.handle("inbox:clean", async (event): Promise<InboxCleanupView> => {
    fromApp(event);
    await inboxCleanup.start("you");
    return inboxCleanup.view();
  });
  ipcMain.on("inbox:stop", (event) => {
    if (appEvent(event)) inboxCleanup.stop();
  });
}

const scheduleStore = new ScheduleStore(() => scheduleFile(app.getPath("userData")), vault, warnUser);
/** The scheduled run going on, if any: its account's, what stops it, and the YOLO run it has going. */
let scheduled: { run: ScheduledRun; account: string; stop: AbortController; current: YoloRun[] | null } | null = null;
/** A scheduled run due now that waits to start, while a run of the user's goes on: when it was due, and why it waits. */
let scheduleWaits: { at: string; why: string } | null = null;
/** Whether the profile editor is open: a scheduled run changes the profile in use only once it closes. */
let editing = false;
/** How often the clock is read for a scheduled run due. */
const SCHEDULE_TICK_MS = 15_000;

/** Whether this app can open itself when the user logs in: a packaged one, on macOS or Windows (a checkout's would open a bare Electron). */
function loginItems(): boolean {
  return app.isPackaged && (process.platform === "darwin" || process.platform === "win32");
}

/** The account's scheduled run, a run left going by the app closing marked as cut short. */
function scheduleRecord(account: string): ScheduleRecord {
  return scheduleStore.load(account, scheduled?.run);
}

/** The time a scheduled run last dealt with was due, in ms, or null for none. */
function handledOf(record: ScheduleRecord): number | null {
  return record.handled ? Date.parse(record.handled) : null;
}

function scheduleView(): ScheduleView {
  const account = profilesAccount();
  const record: ScheduleRecord = account ? scheduleRecord(account) : { schedule: null };
  const { schedule } = record;
  let next = schedule ? nextDue(schedule, handledOf(record)) : null;
  // A daily one's time passed while the app was closed: missed (scheduleTick says so), and due next at its time after now.
  if (schedule?.repeat === "daily" && next !== null && next < Date.now() - GRACE_MS) next = timeAfter(schedule.time, Date.now());
  return {
    // One saved on a bigger computer shows with as many sites at once as it runs here.
    schedule: schedule && { ...schedule, parallel: parallelHere(schedule.parallel) },
    next: next === null ? null : new Date(next).toISOString(),
    last: (scheduled?.account === account ? scheduled?.run : undefined) ?? record.last ?? null,
    openAtLogin: loginItems() && app.getLoginItemSettings().openAtLogin,
    loginItems: loginItems(),
  };
}

function sendSchedule(): void {
  toSidebar("schedule:status", scheduleView());
}

/** Saves `account`'s scheduled run as `change` leaves it, and shows it. */
function changeSchedule(account: string, change: (record: ScheduleRecord) => void): void {
  const record = scheduleRecord(account);
  change(record);
  scheduleStore.save(account, record);
  if (account === profilesAccount()) sendSchedule();
}

/**
 * Why a scheduled run can't start its next YOLO run yet, in a clause: a run of the user's going on,
 * or, to change profiles (`switching`), Gmail signing in or the profile editor open, whose edits a
 * change would leave behind. Null while nothing holds it.
 */
function scheduleBusy(switching: boolean): string | null {
  if (starting || activeRun || sideRuns.size || yoloGoing()) return msg("a site was running");
  if (health) return msg("a health check was running");
  if (switching && gmailSigningIn()) return msg("Gmail was signing in");
  if (switching && inboxCleanup.running()) return msg("an inbox cleanup was running");
  if (switching && editing) return msg("the profile editor was open");
  return null;
}

/** Waits for nothing to hold the scheduled run (scheduleBusy) GRACE_MS at most, then throws why. */
async function whenFree(switching: boolean, signal: AbortSignal): Promise<void> {
  const until = Date.now() + GRACE_MS;
  for (let why = scheduleBusy(switching); why; why = scheduleBusy(switching)) {
    signal.throwIfAborted();
    if (Date.now() > until) throw new Error(msg("Not run: {@why} for {minutes} minutes.", { why, minutes: GRACE_MS / 60_000 }));
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  signal.throwIfAborted();
}

/** The YOLO run just started by a scheduled run (each profile's part of it), once it ends. */
async function scheduledEnd(): Promise<YoloRun[]> {
  const runs = yolos.map((part) => part.run);
  if (scheduled) scheduled.current = runs;
  try {
    await yoloDone;
  } finally {
    if (scheduled) scheduled.current = null;
  }
  return runs;
}

/**
 * Runs `account`'s scheduled run due at `at` (schedule.ts runScheduled): its YOLO runs started as
 * the user's are, the profile in use changed between them. The computer is kept from sleeping
 * while it goes on (its display may), as a run cut short by sleep would wait until morning.
 */
async function startScheduled(account: string, schedule: Schedule, at: string): Promise<void> {
  const run: ScheduledRun = { dueAt: at, passes: [] };
  const stop = new AbortController();
  scheduled = { run, account, stop, current: null };
  const awake = powerSaveBlocker.start("prevent-app-suspension");
  const publish = (shown: ScheduledRun) => changeSchedule(account, (record) => (record.last = shown));
  console.log(`SCHEDULE started, due ${at}`);
  try {
    await runScheduled(run, schedule, {
      profiles: () => profilesView().profiles,
      inUse: profileId,
      use: async (id, wait) => {
        if (id === profileId()) return;
        if (wait) await whenFree(true, stop.signal);
        else if (scheduleBusy(true)) return;
        canChangeProfile();
        switchProfile(id);
        profileChanged();
        toSidebar("profiles:switched", profilesView());
      },
      yolo: async (section, shares) => {
        await whenFree(false, stop.signal);
        // Each profile's sites to run, in its own profile: one with none has no run.
        const counted: YoloShare[] = [];
        for (const { profile, parallel } of shares) {
          const count = (await withProfileId(profile, () => yoloQueue(section, false))).length;
          counted.push({ profile, count, parallel: Math.min(parallel, Math.max(1, count)) });
        }
        const going = counted.filter((share) => share.count);
        if (!going.length) return shares.map(() => null);
        await startYoloRun({ scope: section, count: going[0]!.count, includeDone: false, parallel: going[0]!.parallel, profiles: going });
        const runs = await scheduledEnd();
        return shares.map((share) => runs[going.findIndex((g) => g.profile === share.profile)] ?? null);
      },
      retry: async (section, items) => {
        await whenFree(false, stop.signal);
        let started: Array<YoloRun | null> = items.map(() => null);
        await oneStart(async () => {
          started = await retryYolo(section, items);
        });
        if (started.some(Boolean)) await scheduledEnd();
        return started;
      },
      hasAfter: (id) => withProfileId(id, () => inboxCleanup.withSchedule()),
      afterProfile: async (_id, signal) => {
        if (!inboxCleanup.withSchedule()) return;
        const stop = () => inboxCleanup.stop(msg("The scheduled run was stopped."));
        try {
          const { done } = await inboxCleanup.start("schedule");
          signal.addEventListener("abort", stop, { once: true });
          await done;
        } catch (err) {
          console.log(`SCHEDULE inbox cleanup not run: ${err instanceof Error ? err.message : String(err)}`);
        } finally {
          signal.removeEventListener("abort", stop);
        }
      },
      stopped: () => yoloRefused() ?? sessionEnded ?? (backendApi?.updates.current() ? msg("OneProfile needs an update, so it stopped.") : msg("You stopped it.")),
      sleep: (until, signal) =>
        new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, Math.max(0, until - Date.now()));
          signal.addEventListener("abort", () => {
            clearTimeout(timer);
            resolve();
          }, { once: true });
        }),
      publish,
      now: Date.now,
    }, stop.signal);
  } catch (err) {
    console.error("The scheduled run ended on an error", err);
    run.note ??= err instanceof Error ? err.message : String(err);
    run.endedAt ??= new Date().toISOString();
  } finally {
    powerSaveBlocker.stop(awake);
    scheduled = null;
    publish(run);
    console.log(`SCHEDULE ended${run.note ? `: ${run.note}` : ""}`);
    // The phones that asked are told it finished, once one of its YOLO runs ran.
    if (run.passes.some((p) => p.done !== undefined)) {
      const sum = (key: "done" | "needsYou" | "failed") => run.passes.reduce((n, p) => n + (p[key] ?? 0), 0);
      const parts = [msgn(sum("done"), "{n} done", "{n} done"), ...(sum("needsYou") ? [msgn(sum("needsYou"), "{n} needs you", "{n} need you")] : []), ...(sum("failed") ? [msgn(sum("failed"), "{n} failed", "{n} failed")] : [])];
      void remote?.notify(msg("YOLO run finished"), `${msg("Scheduled run: {@summary}.", { summary: parts.join(", ") })}${run.note ? ` ${run.note}` : ""}`);
    }
  }
}

/** Ends the scheduled run going on: the YOLO run it has going after its sites running, and its wait to run failed sites again. */
function stopScheduled(): void {
  if (!scheduled || scheduled.run.stopping) return;
  scheduled.run.stopping = true;
  scheduled.stop.abort(new Error(msg("You stopped it.")));
  if (scheduled.current && yolos.some((part) => scheduled!.current!.includes(part.run))) stopYolo();
  changeSchedule(scheduled.account, (record) => (record.last = scheduled!.run));
}

/**
 * Reads the clock for the account's scheduled run: one due now starts, or, while a run of the
 * user's goes on, waits for it to end, GRACE_MS at most; one whose time passed longer ago than
 * that (the app closed, or the computer asleep, then) is recorded as missed, or as not started
 * and why. Only in the app as the user opens it, the window up.
 */
function scheduleTick(): void {
  const account = profilesAccount();
  if (!account || !appOpen() || scheduled) return;
  const record = scheduleRecord(account);
  if (!record.schedule) return;
  const due = dueAt(record.schedule, handledOf(record), Date.now());
  if (!due) return;
  const at = new Date(due.at).toISOString();
  if (due.missed) {
    const waited = scheduleWaits?.at === at ? scheduleWaits.why : null;
    scheduleWaits = null;
    changeSchedule(account, (r) => {
      r.handled = at;
      r.last = { dueAt: at, endedAt: new Date().toISOString(), passes: [], ...(waited ? { note: msg("Not started: {@why} for {minutes} minutes after its time.", { why: waited, minutes: GRACE_MS / 60_000 }) } : { missed: true }) };
    });
    return;
  }
  const why = scheduleBusy(false);
  if (why) {
    scheduleWaits = { at, why };
    return;
  }
  scheduleWaits = null;
  const schedule = record.schedule;
  changeSchedule(account, (r) => (r.handled = at));
  void startScheduled(account, schedule, at);
}

/** Reads the clock for a scheduled run from now on: every SCHEDULE_TICK_MS, and as the computer wakes. */
function startSchedules(): void {
  sidebar.webContents.on("did-start-loading", () => {
    editing = false;
  });
  setInterval(scheduleTick, SCHEDULE_TICK_MS);
  powerMonitor.on("resume", scheduleTick);
  scheduleTick();
}

function registerScheduleIpc(): void {
  ipcMain.handle("schedule:get", (event): ScheduleView => {
    fromApp(event);
    return scheduleView();
  });
  ipcMain.handle("schedule:save", (event, input: unknown): ScheduleView => {
    fromApp(event);
    const schedule = { ...checkSchedule(input, profilesView().profiles), savedAt: new Date().toISOString() };
    changeSchedule(profilesAccount()!, (record) => (record.schedule = schedule));
    return scheduleView();
  });
  ipcMain.handle("schedule:remove", (event): ScheduleView => {
    fromApp(event);
    changeSchedule(profilesAccount()!, (record) => (record.schedule = null));
    return scheduleView();
  });
  ipcMain.handle("schedule:login", (event, open: unknown): ScheduleView => {
    fromApp(event);
    if (typeof open !== "boolean") throw new Error("Bad schedule request");
    if (!loginItems()) throw new Error(msg("This copy of OneProfile can't open itself at login."));
    app.setLoginItemSettings({ openAtLogin: open });
    return scheduleView();
  });
  ipcMain.on("schedule:stop", (event) => {
    if (!appEvent(event)) return;
    stopScheduled();
  });
  ipcMain.on("profile:editing", (event, open: unknown) => {
    if (!appEvent(event)) return;
    editing = open === true;
  });
}

// The phone companion: a paired phone watches, starts, stops and answers runs here (phone/remote.ts)

/** This computer's paired phones, an account's each (phone/store.ts). */
const phoneStore = new PhoneStore(path.join(app.getPath("userData"), "phone"), vault);
/** Remote control from the paired phones: the app's own launch alone (startPhones), never a command-line run, a spool runner or a snapshot. */
let remote: RemoteControl | null = null;

/** The sidebar's channels whose news a watching phone is told too (remote.changed). */
const PHONE_CHANNELS = new Set(["yolo:status", "run:status", "schedule:status", "profiles:switched", "ledger:update", "health:status", "session:status", "update:required", "profile:update"]);

/** The phone app's address, for the pairing's QR code: the environment's downloads distribution's /phone/, or null in a build with no backend. */
function phoneUrl(): string | null {
  const built = builtBackend();
  return built.state === "configured" && built.downloadsUrl ? `${built.downloadsUrl}/phone/` : null;
}

/** Why no run may start here now, as the phone says it: an update required, another computer's session, a health check; null where a start may be asked. */
function phoneBlocked(): string | null {
  if (backendApi?.updates.current()) return "OneProfile on your computer is out of date. Update it there to keep using it.";
  if (sessionSeen === "elsewhere" || sessionSeen === "taken-over") return "OneProfile is in use on another computer. Choose Use it here instead on this computer to run sites here.";
  if (health) return "A health check is running on your computer.";
  return null;
}

/** What the phone shows of the app now (phone/snapshot.ts): never a profile value. */
/** The newest saved YOLO run that ended, of a profile's folder: read once a folder, as this session's own runs are in memory. */
let savedLastRun: { dir: string; run: YoloRun | null } | null = null;

/** The last YOLO run that ended, of the profile in use. */
function lastEndedYolo(): YoloRun | null {
  const dir = yoloDir();
  if (savedLastRun?.dir !== dir) savedLastRun = { dir, run: lastEnded(Object.values(savedYoloRuns())) };
  return lastEnded([savedLastRun.run, yoloOf()?.run]);
}

async function phoneSnapshot(): Promise<HostSnapshot> {
  const { active, profiles } = profilesView();
  const stored = await loadProfile();
  const redact = stored ? (message: string) => redactReason(stored, message) : (message: string) => message;
  // A step waiting on the user, without its clause to click the sidebar's Continue: the phone has its own buttons.
  const told = (status: RunStatus): RunStatus => (status.state === "needs-user" ? { ...status, message: beforeContinue(status.message) || status.message } : status);
  // Each status with the values of its own run's profile taken out: a run of several profiles at
  // once has another's beside the profile in use's. One whose profile can't be read says nothing.
  const redacts = new Map<string, (message: string) => string>([[active, redact]]);
  for (const part of yolos) {
    if (redacts.has(part.profile)) continue;
    const values = await withProfileId(part.profile, () => loadProfile()).catch(() => null);
    redacts.set(part.profile, values ? (message: string) => redactReason(values, message) : () => msg("Running"));
  }
  const statuses = new Map<string, RunStatus>();
  for (const run of [...sideRuns, ...(activeRun ? [activeRun] : [])]) {
    if (run.status) statuses.set(run.status.siteId, told({ ...run.status, message: (redacts.get(run.status.profile ?? active) ?? redact)(run.status.message) }));
  }
  const name = profiles.find((p) => p.id === active)?.name;
  const several = profiles.length > 1 ? name : undefined;
  let running: RunningView | null = null;
  if (yoloGoing()) {
    const pass = scheduled?.run.passes.findIndex((p) => p.state === "running") ?? -1;
    const place = scheduled && pass !== -1 ? `Scheduled · ${pass + 1} of ${scheduled.run.passes.length}` : scheduled ? "Scheduled" : undefined;
    // A run of several profiles: one, its sites each named with its profile's.
    const together = yolos.length > 1 ? togetherRun(yolos) : yolos[0]!.run;
    running = yoloRunning(together, statuses, (message) => message, Date.now(), yolos.length > 1 ? listedNames(yolos.map((part) => part.name)) : several, place);
  } else if (activeRun?.status) {
    running = siteRunning(adapters.find((a) => a.id === activeRun!.status!.siteId)?.name ?? "A site", told(activeRun.status), redact);
  } else if (scheduled) {
    // Between its YOLO runs, or waiting to run its failed sites again: what it did so far.
    const { run } = scheduled;
    const sum = (key: "done" | "needsYou" | "failed" | "skipped") => run.passes.reduce((n, p) => n + (p[key] ?? 0), 0);
    const ended = sum("done") + sum("needsYou") + sum("failed") + sum("skipped");
    running = {
      kind: "yolo",
      title: msg("Scheduled run"),
      startedAt: run.dueAt,
      total: ended,
      ended,
      done: sum("done"),
      needs: sum("needsYou"),
      failed: sum("failed"),
      now: [],
      stopping: !!run.stopping,
      ...(run.retryAt ? { waiting: { until: run.retryAt, reason: msgn(sum("failed"), "It runs its {n} failed site once more then.", "It runs its {n} failed sites once more then.") } } : {}),
    };
  } else if (health) {
    const checked = health.check.sites.filter((s) => s.state === "checked").length;
    running = { kind: "health", title: "Health check", total: health.check.sites.length, ended: checked, done: checked, needs: 0, failed: 0, now: [], stopping: health.check.stopping };
  }
  const sections = SITE_SECTIONS.filter((section) => yoloSites(section).length);
  const schedule = scheduleView().schedule;
  const sites = adapters.map((a) => ({ id: a.id, name: a.name, kind: a.kind ?? "prequal" }));
  return {
    blocked: phoneBlocked(),
    profiles,
    profile: active,
    choices: [...(sections.length > 1 ? [EVERYTHING as YoloScope] : []), ...sections].map((scope) => ({ scope, title: scopeTitle(scope) })),
    maxParallel: MAX_PARALLEL,
    together: true,
    running,
    schedule: schedule ? { what: scheduleWhat(schedule, profiles), next: scheduleView().next } : null,
    lastRun: lastRunOf(lastEndedYolo(), several),
    results: stored ? resultsOf(ledger.records(testEmail ?? stored.email), sites) : [],
    questions: stored ? questionsOf(profileView(stored).siteQuestions, adapters) : [],
  };
}

/** "Sam", "Sam and Sam Jr", "Sam, Alex and Sam Jr". */
function listedNames(names: readonly string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "";
}

/**
 * The parts of a YOLO run of several profiles at once as one run, for the phone: every part's
 * sites, each named with its profile's, its Sites at once theirs added up, stopping once each is.
 */
function togetherRun(parts: readonly YoloPart[]): YoloRun {
  const [first] = parts;
  const parallel = parts.reduce((n, part) => n + (part.run.parallel ?? 1), 0);
  return {
    ...first!.run,
    parallel,
    stopping: parts.every((part) => part.run.stopping || !!part.run.endedAt),
    sites: parts.flatMap((part) => part.run.sites.map((entry) => ({ ...entry, name: `${part.name} · ${entry.name}` }))),
  };
}

/** A YOLO run's plan for the phone, for profile `profileId` (the one in use, or another's, read without switching to it). */
async function phonePlan(profileId: string, scope: YoloScope): Promise<YoloPlanView> {
  const { active, profiles } = profilesView();
  const entry = profiles.find((p) => p.id === profileId);
  if (!entry) throw new Error(msg("That profile isn't on this computer any more."));
  const plan = profileId === active ? await planYolo(scope) : await withProfile(entry.name, () => planYolo(scope));
  return {
    scope,
    profileId,
    count: plan.count,
    done: plan.done,
    test: plan.test,
    ...(plan.sections ? { sections: plan.sections.map((s) => ({ title: scopeTitle(s.section), count: s.count, done: s.done })) } : {}),
    ...(plan.trialOnly ? { trialOnly: true } : {}),
    ...(plan.waiting ? { waiting: plan.waiting } : {}),
    ...(scope === "hardpull" ? { note: HARD_PULL_YOLO } : {}),
  };
}

/**
 * A YOLO run started from the phone: the profile `profileId` made the one in use first, as a
 * scheduled run changes profiles (not while anything runs, the editor is open or Gmail signs in),
 * then started as the sidebar's YOLO starts one (startYoloRun): every rule a start here meets. One
 * of several profiles at once (`profiles`) is started as the sidebar's, the profile in use staying.
 */
async function phoneStart(start: { profileId: string; scope: YoloScope; count: number; parallel: number; profiles?: PhoneShare[] }): Promise<void> {
  if (start.profiles && start.profiles.length > 1) {
    // Sites at once as the sidebar takes them: shared, up to this computer's most, each no more than its sites.
    const shares = start.profiles.map(({ profileId: profile, count, parallel }) => ({ profile, count, parallel: Math.max(1, Math.min(parallel, count)) }));
    await startYoloRun(checkYoloStart({ scope: start.scope, count: 0, includeDone: false, parallel: 1, profiles: shares }));
    return;
  }
  if (start.profileId !== profileId()) {
    const why = scheduleBusy(true);
    if (why) throw new Error(msg("Not now: {@why}.", { why }));
    canChangeProfile();
    switchProfile(start.profileId);
    profileChanged();
    toSidebar("profiles:switched", profilesView());
  }
  // Sites at once as the sidebar takes it: up to this computer's most (MAX_PARALLEL, from its memory and processor), and no more than the sites.
  await startYoloRun(checkYoloStart({ scope: start.scope, count: start.count, includeDone: false, parallel: Math.max(1, Math.min(start.parallel, MAX_PARALLEL, start.count)) }));
}

/** The scheduled run started now, from the phone, as it starts at its time. */
async function phoneScheduleNow(): Promise<void> {
  const account = profilesAccount();
  const schedule = account ? scheduleRecord(account).schedule : null;
  if (!account || !schedule) throw new Error(msg("There's no scheduled run on your computer. Set one up in its Scheduled card."));
  if (scheduled) throw new Error(msg("The scheduled run is going on already."));
  canRun();
  const why = scheduleBusy(false);
  if (why) throw new Error(msg("Not now: {@why}.", { why }));
  void startScheduled(account, schedule, new Date().toISOString());
}

/** Stops what runs, from the phone: the scheduled run, a YOLO run (after the sites running), a site run alone, or the health check. */
function phoneStop(): void {
  if (scheduled) return stopScheduled();
  if (yoloGoing()) return stopYolo();
  if (activeRun) {
    activeRun.controller.abort(new Error(msg("Cancelled")));
    if (!site.webContents.isDestroyed()) site.webContents.stop();
    return;
  }
  if (health) return stopHealth();
  throw new Error(msg("Nothing is running on your computer."));
}

/** A site question of the profile in use answered from the phone, for the site's next run: one the profile lists, unanswered or not. */
async function phoneQuestion(siteId: string, question: string, answer: string): Promise<void> {
  const stored = await loadProfile();
  const entry = stored?.siteQuestions.find((q) => q.site === siteId && q.question === question);
  if (!entry) throw new Error(msg("That question isn't listed for your profile any more."));
  if (entry.control === "choice" && !entry.options.includes(answer)) throw new Error(msg("That isn't one of the site's options."));
  const saved = await answerSiteQuestion(siteId, question, answer, entry.control);
  if (!saved) throw new Error(msg("The answer couldn't be saved."));
  showProfile(saved);
}

/** Remote control, from this launch on: the app's own (not a command-line run, a spool runner or a snapshot), following the gate's account. */
function startPhones(): void {
  remote = new RemoteControl({
    phone: () => (backendApi?.api ? backendApi.phone : null),
    store: phoneStore,
    host: {
      account: () => (appOpen() && backendApi?.auth.signedIn() ? openFor : null),
      phoneUrl,
      computer: async () => ({ label: await computerName(process.platform), platform: process.platform }),
      snapshot: phoneSnapshot,
      plan: phonePlan,
      start: phoneStart,
      scheduleNow: phoneScheduleNow,
      stop: phoneStop,
      question: phoneQuestion,
      show: (view) => toSidebar("phone:status", view),
      log: (line) => console.log(line),
    },
  });
  remote.follow();
}

/**
 * Wraps a run's emailed-code reader (gmailReader's) so a watching phone can type the code: while
 * the run waits on it (up to EMAIL_WAIT_MS, as for Gmail), the phones are shown it, and whichever
 * comes first, Gmail's code or the phone's, is typed. Where Gmail isn't connected, the run waits on
 * the phone alone. With no phone watching, the reader is as it was.
 */
function phoneReader(reader: EmailReader | undefined, adapter: Adapter): EmailReader | undefined {
  if (reader?.kind !== "code") return reader;
  const read = reader.read.bind(reader);
  reader.read = async (stop) => {
    if (!remote?.phoneWatching()) return read(stop);
    const ours = new AbortController();
    const prompt = remote.prompt({ site: adapter.name, kind: "code", reason: msg("{site} emailed you a code. Type it here, and it goes in the site's code box.", { site: adapter.name }), until: Date.now() + EMAIL_WAIT_MS, canSkip: false });
    const gmail = read(stop ? AbortSignal.any([stop, ours.signal]) : ours.signal);
    try {
      const timeout = new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), EMAIL_WAIT_MS));
      const stopped = new Promise<"stopped">((resolve) => stop?.addEventListener("abort", () => resolve("stopped"), { once: true }));
      const phone = prompt.answer.then((answer) => (answer && "code" in answer ? answer.code : null));
      // Gmail's word first, unless it can't give a code: then the phone's, until the wait is over.
      const first = await Promise.race([gmail.then((got) => ({ gmail: got })), phone.then((code) => ({ code })), stopped, timeout]);
      if (typeof first === "object" && "code" in first && first.code) return { found: first.code, from: "phone" };
      if (typeof first === "object" && "gmail" in first && ("found" in first.gmail || first.gmail.missing === "")) return first.gmail;
      if (first === "stopped") return { missing: "" };
      if (first === "timeout") return gmail;
      const after = await Promise.race([phone.then((code) => ({ code })), stopped, timeout]);
      if (typeof after === "object" && after.code) return { found: after.code, from: "phone" };
      return after === "stopped" ? { missing: "" } : (first as { gmail: Awaited<typeof gmail> }).gmail;
    } finally {
      prompt.end();
      ours.abort();
    }
  };
  return reader;
}

/** The phone's prompt of a run waiting on the user at a hand-off: what for, and what the phone can answer with. */
async function handOffPrompt(adapter: Adapter, reason: string, redacted: string): Promise<PromptHandle | null> {
  if (!remote?.phoneWatching()) return null;
  const need = needOf(reason);
  // The run's words, but the clause to click the sidebar's Continue: the phone has its own buttons.
  const said = beforeContinue(redacted);
  if (need === "code") return remote.prompt({ site: adapter.name, kind: "code", reason: msg("{site} is waiting for the code it emailed you. Type it here, and it goes in the site's code box.", { site: adapter.name }), canSkip: true });
  if (need === "question") {
    const questions = (await loadProfile())?.siteQuestions.filter((q) => q.site === adapter.id && !q.answer && (q.control === "text" || q.options.length)) ?? [];
    if (questions.length) return remote.prompt({ site: adapter.name, kind: "question", reason: said, questions: questions.map(({ question, control, options }) => ({ question, control, options })), canSkip: true });
  }
  return remote.prompt({ site: adapter.name, kind: "step", reason: msg("{@said} That needs you at the computer: do it in the site panel there, or skip this site from here.", { said }), canSkip: true });
}

/**
 * A YOLO run's end, told to each phone that asked: the summary of each profile's part of it that
 * ran (not a pass over Needs you's, nor each of a scheduled run's YOLO runs, whose own end is told).
 */
function notifyFinished(parts: readonly YoloPart[]): void {
  const told = parts.filter((part) => !part.run.attended && !part.run.test);
  if (!remote || !told.length || scheduled) return;
  const several = profilesView().profiles.length > 1;
  const summaries = told.map((part) => finishedSummary(part.run, several ? part.name : undefined));
  void remote.notify(summaries[0]!.title, summaries.map((summary) => summary.body).join(" "));
}

// Health checks: every site once in test mode, a few at a time (healthRunner.ts)

/** How many sites a health check runs at once: test-mode loads stay few. `--parallel <n>` (1 to 3) for a command-line one. */
const HEALTH_CONCURRENCY = (() => {
  const value = option("--parallel");
  // A YOLO run's --parallel is its own (cliParallel).
  if (value === undefined || !healthIds) return 3;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 3) throw new Error(`--parallel takes 1, 2 or 3, not "${value}"`);
  return n;
})();
/** The least time between two of its sites starting. */
const HEALTH_GAP_MS = 15_000;
/** Why a check didn't start for an account that isn't the owner's or a tester's. */
const HEALTH_REFUSED = msg("The health check is for the owner's and testers' accounts.");

/** The sites a health check takes, in its order (checkOrder): every one, or a command-line check's. */
function healthSites(): Adapter[] {
  const sites = healthIds?.length ? healthIds.map(findAdapter) : adapters;
  return checkOrder(sites, healthStore.load().check);
}

/**
 * Whether this account may run a health check: the owner's or a tester's while the backend lets it
 * in (PlanView.role), never a customer's. A command-line run (--health-check, --snapshot) drives the
 * card itself, as the operator's tooling, and asks no backend for it.
 */
function healthOffered(): boolean {
  if (commandLine) return true;
  const plan = backendApi?.subscription.last();
  return !!plan && (plan.role === "owner" || plan.role === "tester") && plan.allowed;
}

function healthView(): HealthView {
  return { ...healthStore.view(health?.check ?? null), offered: healthOffered() };
}

function sendHealth(): void {
  toSidebar("health:status", healthView());
}

function planHealth(): HealthPlan {
  if (!healthOffered()) throw new Error(HEALTH_REFUSED);
  const count = healthSites().length;
  return { count, concurrency: HEALTH_CONCURRENCY, minutes: minutesFor(count, HEALTH_CONCURRENCY), address: HEALTH_EMAIL };
}

/**
 * Starts a health check (healthRunner.ts) of every site, in fresh storage: nothing is created and
 * the ledger isn't touched. The owner's internal build fills in the saved profile's values but its
 * test address (HEALTH_EMAIL), which takes the codes; a customer's, the profile as it is, and no
 * request carries its email, phone or SSN (healthProfile), so no site is asked for a code. Saved
 * as it goes; a full check that ends without Stop is the one the reminder counts.
 */
async function startHealth(count: number): Promise<void> {
  if (!healthOffered()) throw new Error(HEALTH_REFUSED);
  canRun();
  await sessionForRun();
  const { profile, withheld } = healthProfile(await profileForRun(), HEALTH_EMAIL);
  const sites = healthSites();
  if (sites.length !== count) throw new Error(msg("The list of sites changed. Click Run check again."));
  const saved = healthStore.load();
  const check: HealthCheck = {
    startedAt: new Date().toISOString(),
    stopping: false,
    full: !healthIds?.length,
    concurrency: HEALTH_CONCURRENCY,
    sites: sites.map((a) => ({ id: a.id, name: a.name, kind: a.kind ?? "prequal", state: "queued", reason: "" })),
  };
  const stop = new AbortController();
  const publish = () => {
    healthStore.save({ ...healthStore.load(), check });
    sendHealth();
  };
  const run = async () => {
    const fingerprints = await runHealthCheck(check, {
      adapters: new Map(sites.map((a) => [a.id, a])),
      profile,
      parent: sidebar,
      allowed: (adapter, url) => isAllowedUrl(adapter, url),
      opened: (contents, adapter) => requests.open(contents, adapter),
      platformOf: sitePlatform,
      ...(withheld.length ? { withhold: (session: Session, held: (url: string) => void) => requests.withhold(session, withheld, held) } : {}),
      // Codes go to the owner's test address alone: a customer's check asks for none.
      quota: (platform, pending) => (HEALTH_EMAIL ? quotas.state(platform, HEALTH_EMAIL, Date.now(), pending) : { open: true }),
      recordCode: (platform, site, at) => void (HEALTH_EMAIL && quotas.record(platform, HEALTH_EMAIL, { at, site, result: "unknown" })),
      fingerprints: saved.fingerprints,
      concurrency: HEALTH_CONCURRENCY,
      gapMs: healthIds ? cliGapMs || HEALTH_GAP_MS : HEALTH_GAP_MS,
      timeLimitMs,
      publish,
      ...(healthIds ? { log: (line: string) => console.log(line) } : {}),
    }, stop.signal).catch((err) => {
      console.error("The health check failed", err);
      return {};
    });
    check.endedAt = new Date().toISOString();
    const whole = check.full && !check.stopping && check.sites.every((s) => s.state === "checked");
    const data = healthStore.load();
    healthStore.save({ check, lastFull: whole ? check.endedAt : data.lastFull, fingerprints: { ...data.fingerprints, ...fingerprints } });
    health = null;
    sendHealth();
  };
  health = { check, stop, done: Promise.resolve() };
  publish();
  health.done = run();
}

function stopHealth(): void {
  if (!health || health.check.stopping) return;
  health.check.stopping = true;
  health.stop.abort();
  healthStore.save({ ...healthStore.load(), check: health.check });
  sendHealth();
}

// Profiles

/** Throws why the profile in use can't change now: a site is running, or Gmail is signing in. */
function canChangeProfile(): void {
  if (activeRun || sideRuns.size || yoloGoing()) throw new Error(msg("A site is running. Wait for it to end, or stop it, to change profiles."));
  if (health) throw new Error(msg("A health check is running. Wait for it to end, or stop it, to change profiles."));
  if (gmailSigningIn()) throw new Error(msg("Finish or cancel the Gmail sign-in first, to change profiles."));
  if (inboxCleanup.running()) throw new Error(msg("An inbox cleanup is running. Wait for it to end, or stop it, to change profiles."));
}

/**
 * Once the profile in use has changed: nothing of the last one stays in this process. Its YOLO
 * run is forgotten (its summary is saved in its folder), and the panel, which held its last
 * site's page, is made again in this profile's browser storage, empty and closed.
 */
function profileChanged(): void {
  welcomeOffers.stop();
  yolos = [];
  yoloDone = null;
  currentAdapter = null;
  const old = site;
  sidebar.contentView.removeChildView(old);
  old.webContents.close();
  createSiteView();
  setPanel({ siteId: null, open: false });
}

/** Deletes profile `id`, revoking its Gmail access and clearing its browser storage; a notice says what couldn't be done. */
async function removeProfile(id: string): Promise<ProfilesView & { notice?: string }> {
  const using = id === profileId();
  if (using) canChangeProfile();
  if (profilesView().profiles.length === 1) throw new Error(msg("This is your only profile, so it can't be deleted"));
  const { dir, partition } = profileStore(id);
  // What its person was, and its code: its drafts are given back once it is gone (releaseRemoved).
  const values = await loadProfile(path.join(dir, "profile.bin")).catch(() => null);
  const code = backendApi?.api ? backendApi.runs.profileCode(id) : null;
  // Not where a profile staying reads the same Gmail: Google would end its access too.
  const failed = await revokeGmailOf(dir, true);
  // Checked again: a run may have started while Google was asked.
  if (using) canChangeProfile();
  deleteProfile(id);
  if (code) void releaseRemoved(code, values);
  if (using) profileChanged();
  const storage = session.fromPartition(partition);
  await storage.clearStorageData();
  await storage.clearCache();
  const notice = failed && msg("Google couldn't be reached to revoke the deleted profile's Gmail access ({problem}). Remove the app's access at myaccount.google.com/connections.", { problem: failed });
  return { ...profilesView(), ...(notice ? { notice } : {}) };
}

/**
 * A deleted account's profiles on this computer (DELETE /account), its sign-in here ended: the app
 * shut first, so none is in use, and what it kept of the account's backup forgotten; then with `remove` each deleted, its Gmail access revoked and its
 * browser storage cleared, as Delete profile does; or else kept, of no account, for the next one
 * signed in here. What became of them, in words, or nothing when it had none here.
 */
async function deletedAccountProfiles(owner: string, remove: boolean): Promise<string> {
  syncGate();
  // Its backup was deleted with it: the key and sync this computer kept of it go, whatever becomes of the profiles.
  backup().forgetAccount(owner);
  // So were its phones' pairs: their keys go too.
  remote?.forget(owner);
  try {
    const stores = accountProfileStores(owner);
    // An account with no profile here (one that never got past choosing a plan) has nothing to say of them.
    if (!stores.length) {
      forgetAccountProfiles(owner, remove);
      return "";
    }
    if (!remove) {
      forgetAccountProfiles(owner, false);
      return msg("Its profiles stay on this computer, encrypted: the next OneProfile account signed in here gets them.");
    }
    const failed = (await Promise.all(stores.map((store) => revokeGmailOf(store.dir)))).filter(Boolean);
    forgetAccountProfiles(owner, true);
    for (const { partition } of stores) {
      const storage = session.fromPartition(partition);
      await storage.clearStorageData();
      await storage.clearCache();
    }
    const deleted = msgn(stores.length, "Its profile on this computer is deleted too.", "Its {n} profiles on this computer are deleted too.");
    return failed.length ? msg("{@deleted} Google couldn't be reached to revoke their Gmail access: remove the app's access at myaccount.google.com/connections.", { deleted }) : deleted;
  } catch (err) {
    const problem = err instanceof Error ? err.message : String(err);
    return remove ? msg("Its profiles on this computer couldn't be deleted ({problem}).", { problem }) : msg("Its profiles on this computer couldn't be kept for the next account ({problem}).", { problem });
  }
}

function registerProfileIpc(): void {
  ipcMain.handle("profiles:get", (event): ProfilesView => {
    fromApp(event);
    return profilesView();
  });
  ipcMain.handle("profiles:switch", (event, id: unknown): ProfilesView => {
    fromApp(event);
    if (typeof id !== "string") throw new Error("Bad profile request");
    if (id !== profileId()) {
      canChangeProfile();
      switchProfile(id);
      profileChanged();
    }
    return profilesView();
  });
  ipcMain.handle("profiles:limit", (event): ProfileLimit => {
    fromApp(event);
    return profileLimit();
  });
  // The profile menu, or the editor of a blank profile, opened: a limit the owner changed since is asked for.
  ipcMain.handle("profiles:limit-refresh", (event): void => {
    fromApp(event);
    if (Date.now() - limitAsked < LIMIT_ASK_MS) return;
    limitAsked = Date.now();
    peopleChanged();
  });
  // Replace this person (the Account card): the profile in use's person takes one of the plan's
  // people's place, a person swap, as POST /profiles/claim decides. Not while a run is going, nor
  // for a profile not in use: its card was another profile's.
  ipcMain.handle("profiles:replace-person", async (event, id: unknown): Promise<ProfileClaimView> => {
    fromApp(event);
    if (typeof id !== "string") throw new Error("Bad profile request");
    canChangeProfile();
    if (id !== profileId()) throw new Error(msg("Choose that profile first: Replace this person is for the profile in use."));
    const profile = await profileForRun();
    await sessionForRun();
    const { view } = await claimFor(profile, { swap: true });
    if (!view) throw new Error(msg("Sign in to OneProfile to replace a person."));
    if (!view.included) throw new Error(claimRefusal(view));
    return view;
  });
  ipcMain.handle("profiles:add", (event, name: unknown, copy: unknown): ProfilesView => {
    fromApp(event);
    if (typeof name !== "string" || typeof copy !== "boolean") throw new Error("Bad profile request");
    canChangeProfile();
    // A profile past the plan's people couldn't run (POST /profiles/claim refuses it): not made
    // while the profiles with details saved take them all (a blank one doesn't count).
    const limit = profileLimit();
    if (atProfileLimit(limit, profilesView().saved.length)) throw new Error(profileLimitNote(limit));
    // Each profile connects its own Gmail, with the same client to start with.
    addProfile(name, copy, copyGmailClient);
    profileChanged();
    return profilesView();
  });
  ipcMain.handle("profiles:rename", (event, id: unknown, name: unknown): ProfilesView => {
    fromApp(event);
    if (typeof id !== "string" || typeof name !== "string") throw new Error("Bad profile request");
    renameProfile(id, name);
    return profilesView();
  });
  ipcMain.handle("profiles:delete", (event, id: unknown) => {
    fromApp(event);
    if (typeof id !== "string") throw new Error("Bad profile request");
    return removeProfile(id);
  });
}

/**
 * Only the sidebar's own page may call the privileged IPC handlers: its window's top frame, showing
 * the app's page (SIDEBAR_PAGE), never a page that came to be loaded in it nor a frame in one.
 */
function fromSidebar(event: IpcMainInvokeEvent | IpcMainEvent): void {
  let own = false;
  try {
    const frame = event.senderFrame;
    own = event.sender === sidebar.webContents && !!frame && frame.parent === null && onPage(frame.url, SIDEBAR_PAGE);
  } catch {
    // The frame went away as it asked.
  }
  if (!own) throw new Error("IPC from untrusted sender");
}

/** The sidebar's own page, with the app open (appOpen): an account's profiles, sites, runs, Activity and Gmail are refused to it otherwise. */
function fromApp(event: IpcMainInvokeEvent | IpcMainEvent): void {
  fromSidebar(event);
  syncGate();
  if (!appOpen()) throw new Error(LOCKED);
}

/** The same for a message that asks for no answer: one sent while the app is shut does nothing. */
function appEvent(event: IpcMainEvent): boolean {
  fromSidebar(event);
  syncGate();
  return appOpen();
}

function registerIpc(): void {
  registerProfileIpc();
  registerScheduleIpc();
  registerInboxCleanupIpc();
  registerWelcomeIpc();
  registerBackupIpc(fromApp, backup, (open) => {
    editorOpen = open;
    if (!open) backup().free();
  });
  registerMoveFileIpc({
    fromApp,
    window: () => sidebar,
    canChangeProfile,
    profileChanged,
    // Asked again for an import; offline, the last answer's within the day (the gate's) counts.
    limit: async () => {
      await backend().subscription.current({ timeoutMs: 10_000, retries: 1 }).catch(() => undefined);
      return profileLimit();
    },
  });
  registerGmailIpc(fromApp, (status) => toSidebar("gmail:status", status));
  registerAccountIpc(
    fromSidebar,
    (view) => toSidebar("auth:status", view),
    () => backend().auth,
    () => backend().subscription,
    () => backend().device,
    (view) => {
      toSidebar("devices:status", view);
      devicesChanged(view);
    },
    (view) => toSidebar("plan:status", view),
    // A snapshot's Switch quotes what its shot sets: its made-up account has no subscription to quote.
    () => (snapshotAnswers ? { view: () => backend().upgrade.view(), start: (...args) => backend().upgrade.start(...args), quote: async () => snapshotAnswers.quote } : backend().upgrade),
    () => backend().testers,
    (view) => toSidebar("testers:status", view),
    accountChanged,
    // Signing out shuts the app: not while a run fills a page.
    () => {
      if (activeRun || sideRuns.size || yoloGoing() || health) throw new Error(msg("A site is running. Wait for it to end, or stop it, to sign out."));
    },
  );
  registerDataIpc(fromSidebar, {
    data: () => backend().data,
    save: async (name) => {
      const answer = await dialog.showSaveDialog(sidebar, { title: t("Download your OneProfile data"), defaultPath: path.join(app.getPath("downloads"), name), buttonLabel: t("Save"), filters: [{ name: "JSON", extensions: ["json"] }] });
      return answer.canceled || !answer.filePath ? null : answer.filePath;
    },
    // Deleting signs out, which shuts the app: not while a run fills a page.
    canDelete: () => {
      if (activeRun || sideRuns.size || yoloGoing() || health) throw new Error(msg("A site is running. Wait for it to end, or stop it, to delete your account."));
    },
    userId: () => backend().auth.userId(),
    profilesAfter: deletedAccountProfiles,
    tell: (notice) => backend().auth.tell(notice),
  });
  registerBusinessIpc(fromSidebar, () => backend().business, (view) => toSidebar("business:status", view));
  registerAdminIpc(
    fromSidebar,
    () => snapshotAdmin ?? backend().admin,
    () => snapshotSuggest ?? backend().siteRequests,
    async (name, text) => {
      const { canceled, filePath } = await dialog.showSaveDialog(sidebar, { title: t("Save the report"), defaultPath: path.join(app.getPath("downloads"), name), filters: [{ name: "Report", extensions: ["json"] }] });
      if (canceled || !filePath) return null;
      await writeFile(filePath, text, { mode: 0o600 });
      return filePath;
    },
    () => snapshotLimits ?? backend().limits,
    {
      name: (siteId) => adapters.find((a) => a.id === siteId)?.name ?? null,
      // The site's file on GitHub, by its id alone (a kebab-case file name): never a link the page names, and none from a snapshot.
      open: (siteId) => {
        if (snapshotAnswers || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(siteId)) return;
        void shell.openExternal(`${SITE_FILES_URL}/${siteId}.ts`);
      },
    },
  );
  registerReportIpc(fromSidebar, {
    app: () => ({
      version: app.getVersion(),
      environment: builtBackend().environment,
      // The ad pictures show the app as customers have it, which an internal build stands in for (it holds the sites).
      build: adShots ? "customer" : BUILD,
      platform: process.platform === "darwin" || process.platform === "win32" ? process.platform : "linux",
      arch: process.arch,
      os: osName(process.platform, process.getSystemVersion()),
    }),
    files: () => logFiles(app.getPath("userData"), process.platform, process.env.LOCALAPPDATA, PRODUCT_NAME),
    // Every profile's saved values on this computer, the account's email and the health check's address: none of them leaves in a log.
    context: scrubContext,
    account: () => signedInEmail(),
    send: (body) => (snapshotAnswers ? snapshotAnswers.report(body) : backend().reports.send(body)),
    shown: (open) => {
      reportCovered = open;
      showPanel();
    },
  });
  registerPromotionsIpc(fromSidebar, () => backend().promotions, (view) => toSidebar("promotions:status", view));
  registerRewardsIpc(fromSidebar, () => backend().rewards, (view) => toSidebar("rewards:status", view));
  registerSessionIpc(fromSidebar, () => backend().session);
  registerRunPaymentIpc(fromSidebar, () => backend().runs, (view) => toSidebar("runs:payment", view));
  // The gate, which the sign-in screen and the steps after it show: never an account's data.
  ipcMain.handle("gate:get", (event): GateView => {
    fromSidebar(event);
    return syncGate();
  });
  ipcMain.handle("gate:check", async (event): Promise<GateView> => {
    fromSidebar(event);
    if (!snapshotGate) await backend().gate.check();
    return syncGate();
  });
  ipcMain.handle("gate:continue", (event): GateView => {
    fromSidebar(event);
    if (!snapshotGate) backend().gate.continue();
    return syncGate();
  });
  ipcMain.handle("profile:get", async (event) => {
    fromApp(event);
    const profile = await loadProfile();
    return profile && profileView(profile);
  });
  ipcMain.handle("profile:save", async (event, input: ProfileInput) => {
    fromApp(event);
    // A blank profile's first details, past the plan's people, would make one that couldn't run.
    const { active, saved } = profilesView();
    const limit = profileLimit();
    if (!saved.includes(active) && atProfileLimit(limit, saved.length)) throw new Error(profileLimitNote(limit));
    // The person the details are, claimed before they are written: another person past the plan's people isn't saved.
    await claimedForSave(await profileToSave(input));
    const profile = await saveProfile(input);
    // Its address may now be, or no longer be, its Gmail's.
    void gmailChanged();
    return profileView(profile);
  });
  ipcMain.handle("profile:otherAnswers", async (event): Promise<OfferedAnswer[]> => {
    fromApp(event);
    return otherSiteAnswers();
  });
  ipcMain.handle("profile:reveal", async (event, field: Revealable) => {
    fromApp(event);
    if (!(REVEALABLE as readonly string[]).includes(field)) throw new Error("Not a value the editor can show");
    return (await loadProfile())?.[field] ?? "";
  });
  ipcMain.handle("sites:list", (event) => {
    fromApp(event);
    return fixture()?.sites ?? appSites();
  });
  ipcMain.handle("sites:status", (event): SitesView => {
    fromApp(event);
    return sitesView();
  });
  ipcMain.handle("sites:run", async (event, siteId: string) => {
    fromApp(event);
    await oneStart(() => startRun(siteId));
  });
  ipcMain.handle("sites:test", async (event, siteId: string) => {
    fromApp(event);
    await oneStart(() => startRun(siteId, true));
  });
  // A sidebar loaded again mid-run (a reload) shows the run's banner and Stop again from this.
  ipcMain.handle("run:current", (event): RunStatus | null => {
    fromApp(event);
    return activeRun?.status ?? null;
  });
  ipcMain.on("run:resume", (event) => {
    if (!appEvent(event)) return;
    activeRun?.resume?.("continue");
  });
  ipcMain.on("run:skip", (event) => {
    if (!appEvent(event)) return;
    activeRun?.resume?.("skip");
  });
  // Only while the run waits on the user: a reload mid-fill would pull the page from under it.
  ipcMain.on("run:reload", (event) => {
    if (!appEvent(event)) return;
    if (activeRun?.resume) site.webContents.reload();
  });
  ipcMain.on("run:cancel", (event) => {
    if (!appEvent(event)) return;
    // Stopping a YOLO run's site stops the queue too, and the sites it runs beside it.
    stopYolo();
    for (const run of sideRuns) run.controller.abort(new Error(msg("Cancelled")));
    if (!activeRun) return;
    activeRun.controller.abort(new Error(msg("Cancelled")));
    site.webContents.stop();
  });
  ipcMain.handle("yolo:max-parallel", (event) => {
    fromSidebar(event);
    return MAX_PARALLEL;
  });
  ipcMain.handle("yolo:plan", async (event, scope: unknown, profile: unknown = null) => {
    fromApp(event);
    if (!isScope(scope)) throw new Error(`Unknown section of sites "${scope}"`);
    if (profile !== null && typeof profile !== "string") throw new Error("Bad YOLO request");
    // Another profile's, for a run of several at once: read in its own profile, the one in use staying.
    return profile === null ? planYolo(scope) : withProfileId(profile, () => planYolo(scope));
  });
  ipcMain.handle("profile:check", async (event, input: unknown): Promise<ProfileCheck | null> => {
    fromApp(event);
    const ask = input as Partial<ProfileCheckAsk> | null;
    if (!ask || typeof ask !== "object" || (ask.scope !== null && !isScope(ask.scope)) || (ask.profile !== null && typeof ask.profile !== "string")) throw new Error("Bad profile check request");
    const checked: ProfileCheckAsk = { scope: ask.scope, includeDone: ask.includeDone === true, hardPull: ask.hardPull === true, profile: ask.profile };
    // Another profile's is read in its own profile, the one in use staying, as its YOLO plan is.
    return checked.profile === null ? profileCheckOf(checked) : withProfileId(checked.profile, () => profileCheckOf(checked));
  });
  ipcMain.handle("yolo:start", async (event, start: unknown) => {
    fromApp(event);
    await startYoloRun(checkYoloStart(start));
  });
  ipcMain.handle("yolo:resume", async (event, scope: unknown, shares: unknown) => {
    fromApp(event);
    if (!isScope(scope)) throw new Error("Bad YOLO request");
    // Checked as a start's: the profiles, each one's count, and their sites at once fitted to this computer's.
    const checked = checkYoloStart({ scope, count: 0, includeDone: false, parallel: 1, profiles: shares });
    await oneStart(() => resumeYolo(scope, checked.profiles!));
  });
  ipcMain.handle("yolo:resume-plan", async (event, scope: unknown): Promise<ResumePlan[]> => {
    fromApp(event);
    if (!isScope(scope)) throw new Error("Bad YOLO request");
    return resumePlans(scope);
  });
  ipcMain.handle("yolo:plan-pass", async (event, section: unknown, need: unknown) => {
    fromApp(event);
    if (!isSection(section) || !isNeedOrAll(need)) throw new Error("Bad Needs you request");
    return planPass(section, need);
  });
  ipcMain.handle("yolo:pass", async (event, section: unknown, need: unknown, count: unknown) => {
    fromApp(event);
    if (!isSection(section) || !isNeedOrAll(need) || typeof count !== "number") throw new Error("Bad Needs you request");
    await oneStart(() => startPass(section, need, count));
  });
  ipcMain.on("yolo:stop", (event) => {
    if (!appEvent(event)) return;
    stopYolo();
  });
  ipcMain.on("yolo:end-wait", (event) => {
    if (!appEvent(event)) return;
    endYoloWaits();
  });
  ipcMain.handle("yolo:last", (event): YoloRun[] => {
    fromApp(event);
    const runs = savedYoloRuns();
    const own = yoloOf(activeProfileId())?.run;
    if (own && !own.attended) runs[own.kind] = own;
    return [...Object.values(runs), ...(own?.attended ? [own] : [])];
  });
  ipcMain.handle("yolo:group", async (event, kind: unknown = null): Promise<YoloGroupView | null> => {
    fromApp(event);
    if (kind !== null && !isScope(kind)) throw new Error("Bad YOLO request");
    return withNeeding(yoloGroupView(kind ?? undefined));
  });
  ipcMain.handle("phone:get", (event): PhoneView => {
    fromApp(event);
    return remote?.view() ?? { state: "unavailable", remote: false, pairs: [], max: 0, pairing: null, connected: false, problem: null };
  });
  ipcMain.handle("phone:pair", async (event): Promise<PhoneView> => {
    fromApp(event);
    if (!remote) throw new Error(msg("This copy of OneProfile can't pair a phone."));
    return remote.pair();
  });
  ipcMain.handle("phone:cancel", async (event): Promise<PhoneView> => {
    fromApp(event);
    if (!remote) throw new Error(msg("This copy of OneProfile can't pair a phone."));
    return remote.cancelPairing();
  });
  ipcMain.handle("phone:unpair", async (event, pairId: unknown): Promise<PhoneView> => {
    fromApp(event);
    if (!remote || typeof pairId !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(pairId)) throw new Error("Bad phone request");
    return remote.unpair(pairId);
  });
  ipcMain.handle("phone:remote", (event, on: unknown): PhoneView => {
    fromApp(event);
    if (!remote || typeof on !== "boolean") throw new Error("Bad phone request");
    return remote.setRemote(on);
  });
  ipcMain.handle("ledger:get", async (event) => {
    fromApp(event);
    return activeRecords();
  });
  ipcMain.handle("ledger:mark-done", async (event, profile: unknown, ids: unknown, done: unknown): Promise<string[]> => {
    fromApp(event);
    if ((profile !== null && typeof profile !== "string") || !Array.isArray(ids) || !ids.every((id) => typeof id === "string") || typeof done !== "boolean") throw new Error("Bad Needs you request");
    return markDone(profile ?? activeProfileId(), ids, done);
  });
  ipcMain.handle("ledger:profiles", async (event): Promise<ProfileProgress[]> => {
    fromApp(event);
    const { active, profiles } = profilesView();
    const mine = await activeRecords();
    // A fixture's other profile is the first one not in use.
    const other = profiles.find((p) => p.id !== active)?.id;
    const made = fixture();
    const theirs = (id: string) => (made ? (id === other ? made.other : { accounts: [], done: [], skipped: [] }) : progressOf(lastRecordsIn(profileStore(id).dir, trial)));
    return profiles.map(({ id, name }) => ({ id, name, ...(id === active ? progressOf(mine) : theirs(id)) }));
  });
  ipcMain.handle("panel:get", (event): PanelStatus => {
    fromApp(event);
    return panel;
  });
  ipcMain.on("panel:open", (event) => {
    if (!appEvent(event)) return;
    if (panel.siteId) setPanel({ ...panel, open: true });
  });
  // Not while a run fills the page, so the user sees what it does.
  ipcMain.on("panel:close", (event) => {
    if (!appEvent(event)) return;
    if (!activeRun) setPanel({ ...panel, open: false });
  });
  // The Offers board's action: the site's own prequalification page, from its file, in the user's
  // browser. Nothing is filled, clicked or applied for: applying is the user's own step on the site.
  ipcMain.on("offers:open", (event, siteId: unknown) => {
    if (!appEvent(event)) return;
    const url = snapshotAnswers ? null : offerSiteUrl(adapters, siteId);
    if (url) void shell.openExternal(url);
  });
  ipcMain.on("panel:top", (event, top: unknown) => {
    fromSidebar(event);
    if (typeof top !== "number" || !Number.isFinite(top)) return;
    panelTop = Math.round(Math.min(Math.max(top, 0), 320));
    layout();
  });
  ipcMain.handle("health:get", (event) => {
    fromApp(event);
    return healthView();
  });
  ipcMain.handle("health:plan", (event) => {
    fromApp(event);
    return planHealth();
  });
  ipcMain.handle("health:start", async (event, count: unknown) => {
    fromApp(event);
    if (typeof count !== "number") throw new Error("Bad health check request");
    await startHealth(count);
  });
  ipcMain.on("health:stop", (event) => {
    if (!appEvent(event)) return;
    stopHealth();
  });
  ipcMain.handle("background:get", (event) => {
    fromApp(event);
    return runnerView(app.getPath("userData"));
  });
  ipcMain.handle("backend:status", (event): Promise<BackendStatus> => {
    fromSidebar(event);
    // The overview's picture says Connected, as a signed-in app does, without asking a backend.
    if (overviewShot || adShots) return Promise.resolve({ environment: "prod", state: "online" });
    return backend().status.check();
  });
  ipcMain.handle("app:warnings", (event) => {
    fromApp(event);
    return warnings;
  });
  ipcMain.handle("notice:get", (event): NoticeView => {
    fromSidebar(event);
    return notices?.current() ?? null;
  });
  // The link of the notice main read, never one the page names.
  ipcMain.on("notice:open", (event) => {
    fromSidebar(event);
    const url = notices?.current()?.url;
    if (url) void shell.openExternal(url);
  });
  ipcMain.handle("whats-new:get", (event): WhatsNewView => {
    fromSidebar(event);
    // The ad pictures' What's new lists the recent versions' notes, and Version history all, as the app's own shows them.
    return whatsNewOf()?.view() ?? { version: app.getVersion(), recent: adShots ? recentNotes(app.getVersion()) : [], history: adShots ? historyNotes(app.getVersion()) : [], unseen: false };
  });
  ipcMain.on("whats-new:seen", (event) => {
    fromSidebar(event);
    whatsNewOf()?.seen();
  });
  ipcMain.on("whats-new:cover", (event, open: unknown) => {
    fromSidebar(event);
    whatsNewCovered = open === true;
    showPanel();
  });
  ipcMain.handle("update:get", (event): UpdateView => {
    fromSidebar(event);
    return updates?.current() ?? { state: "none" };
  });
  ipcMain.handle("update:install", (event) => {
    fromSidebar(event);
    return updates?.install() ?? false;
  });
  ipcMain.on("update:download", (event) => {
    fromSidebar(event);
    const view = updates?.current();
    if (view?.state === "available") void shell.openExternal(view.url);
  });
  ipcMain.handle("update:required", (event): UpdateRequiredView => {
    fromSidebar(event);
    return updateRequiredView();
  });
  // Update now: installed in place where this app can install its updates; its download opened where it can't.
  ipcMain.handle("update:now", async (event) => {
    fromSidebar(event);
    if (!backendApi?.updates.current()) return;
    if (updates?.installs()) return updates.installNow();
    const view = updates?.current();
    const url = view?.state === "available" ? view.url : installerUrl();
    if (url) await shell.openExternal(url);
  });
  ipcMain.on("update:installer", (event) => {
    fromSidebar(event);
    const url = installerUrl();
    if (url) void shell.openExternal(url);
  });
  ipcMain.handle("theme:get", (event) => {
    fromSidebar(event);
    return nativeTheme.themeSource;
  });
  // Help improve sites, the Account card's switch: offered in a customer build with a backend, whose account agreed to its sites' outcomes being sent.
  ipcMain.handle("improve-sites:get", (event): ImproveSitesView => {
    fromSidebar(event);
    return improveSitesView();
  });
  ipcMain.handle("improve-sites:set", (event, on: unknown): ImproveSitesView => {
    fromSidebar(event);
    if (typeof on !== "boolean") throw new Error("Help improve sites is on or off");
    improveSites().set(on);
    return improveSitesView();
  });
  ipcMain.handle("theme:set", async (event, theme: unknown) => {
    fromSidebar(event);
    if (!isTheme(theme)) throw new Error(`Unknown theme "${theme}"`);
    await saveTheme(theme);
  });
  // The sidebar's preload asks it as the page loads, before anything is drawn.
  ipcMain.on("language:get", (event) => {
    fromSidebar(event);
    event.returnValue = language();
  });
  ipcMain.handle("language:set", (event, chosen: unknown) => {
    fromSidebar(event);
    if (!isLanguage(chosen)) throw new Error(`Unknown language "${chosen}"`);
    // A snapshot's language is its own, saved nowhere.
    if (process.argv.includes("--snapshot")) setLanguage(chosen);
    else saveLanguage(chosen);
    setMenu();
  });
}

/**
 * `--dump-site <id>`: loads the site's start page and writes its visible form
 * controls and a screenshot to userData/dumps, for writing the adapter.
 */
async function dumpSite(siteId: string): Promise<void> {
  const adapter = findAdapter(siteId);
  currentAdapter = adapter;
  requests.open(site.webContents, adapter);
  site.setVisible(true);
  const cdp = new Cdp(site.webContents, new AbortController().signal, (url) => isAllowedUrl(adapter, url));
  cdp.attach();
  await cdp.goto(adapter.startUrl);
  await cdp.sleep(5000);
  const dir = path.join(app.getPath("userData"), "dumps");
  await mkdir(dir, { recursive: true });
  const base = path.join(dir, `${siteId}-${Date.now()}`);
  const { fields, buttons, url } = await scanPage(cdp);
  await writeFile(`${base}.json`, JSON.stringify({ url, fields, buttons }, null, 2));
  await writeFile(`${base}.png`, await cdp.screenshot());
  console.log(`DUMP ${base}.json`);
  console.log(`DUMP ${base}.png`);
  cdp.detach();
}

/** The profile in use's ledger, as the sidebar shows it: a --test-email run's outcomes are kept for that address. */
/**
 * Marks the sites `ids` that need profile `profile` (Needs you) as done by the user, or with
 * `done` false takes that back from those marked (SiteLedger.markDone), in its own profile, and
 * shows it. Answers the sites changed. A fixture or snapshot's made-up outcomes change in memory.
 */
async function markDone(profile: string, ids: readonly string[], done: boolean): Promise<string[]> {
  return withProfileId(profile, async () => {
    const stored = await loadProfile();
    if (!stored) throw new Error(msg("Save your profile first."));
    const changed = ledger.markDone(testEmail ?? stored.email, ids, done ? new Date().toISOString() : null);
    for (const [id, record] of Object.entries(changed)) sidebarLedger(id, record);
    console.log(`NEEDS ${done ? "marked done" : "taken back"}: ${Object.keys(changed).length} of ${ids.length}`);
    return Object.keys(changed);
  });
}

/**
 * Each saved profile's last YOLO run of `scope` with sites it didn't get to, for a Continue's
 * confirmation: how many, whether it was a test, its sites at once and the start it was one profile
 * of (YoloRun.group), so the profiles of one start are continued together. The profile in use first.
 */
async function resumePlans(scope: YoloScope): Promise<ResumePlan[]> {
  const { active, profiles, saved } = profilesView();
  const plans: ResumePlan[] = [];
  for (const { id, name } of [...profiles.filter((p) => p.id === active), ...profiles.filter((p) => p.id !== active)]) {
    if (!saved.includes(id)) continue;
    const run = withProfileId(id, () => lastYoloRun(scope));
    const left = run ? yoloLeft(run).length : 0;
    if (!run || !left) continue;
    plans.push({ profile: id, name, left, test: run.test, parallel: run.parallel ?? 1, ...(run.group ? { group: run.group } : {}) });
  }
  return plans;
}

async function activeRecords(): Promise<Record<string, SiteRecord>> {
  const made = fixture();
  if (made) return made.records;
  const stored = await loadProfile();
  return stored ? ledger.records(testEmail ?? stored.email) : {};
}

/** The app's sites as the sidebar lists them. */
function appSites(): SiteInfo[] {
  return adapters.map((a): SiteInfo => ({ id: a.id, name: a.name, kind: a.kind ?? "prequal", domain: domainOf(a.startUrl), category: siteCategory(a, domainOf(a.startUrl)), simple: isSimpleSignup(a), ssn: needsSsn(a) }));
}

/** A profile's progress from its ledger: the sites it has an account on, those done without one, and those left out. */
function progressOf(records: Record<string, SiteRecord>): Pick<ProfileProgress, "accounts" | "done" | "skipped"> {
  const entries = Object.entries(records);
  return {
    accounts: entries.filter(([, r]) => r.account).map(([id]) => id),
    done: entries.filter(([, r]) => !r.account && !isSkipped(r) && r.done).map(([id]) => id),
    skipped: entries.filter(([, r]) => !r.account && isSkipped(r)).map(([id]) => id),
  };
}

/** An address's registrable domain, near enough: "example.com" for www.example.com, "example.co.uk" for shop.example.co.uk. */
function domainOf(url: string): string {
  return registrableDomain(new URL(url).hostname);
}

/**
 * `--explore <id or url> [--steps <steps>] [--domains <a,b>] [--out <file>]`: for writing a site
 * file without a scratch adapter. Opens a site's start page (or the address), takes each step
 * (see parseSteps: click a link or button by its text, go to an address, or go on inside a frame),
 * and writes a dump of every page's fields, buttons, links and frames: labels redacted, no values. It never types into
 * or fills a field. The panel stays within the site's allowedDomains, or for an address its
 * domain, unless --domains names others. A bot check that stays ends it early (see explore).
 * Returns whether it got through every step.
 */
async function exploreSite(target: string): Promise<boolean> {
  const byUrl = /^[a-z]+:\/\//i.test(target);
  if (byUrl && !target.startsWith("https://")) throw new Error(`--explore takes a site id or an https:// address, not "${target}"`);
  const adapter = byUrl ? null : findAdapter(target);
  const startUrl = adapter?.startUrl ?? target;
  const allowedDomains = option("--domains")?.split(",").filter(Boolean) ?? adapter?.allowedDomains ?? [domainOf(startUrl)];
  const steps = parseSteps(option("--steps") ?? "");
  // Labels and page text can repeat what the site remembers (a returning visitor's email).
  const profile = await loadProfile().catch(() => null);
  const redactProfile = profile ? redactor(profile) : (s: string) => s;
  const redact = (s: string) => redactProfile(s).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "<email>");

  currentAdapter = { allowedDomains };
  requests.open(site.webContents, currentAdapter);
  site.setVisible(true);
  const controller = new AbortController();
  const limit = startTimeLimit(controller);
  const cdp = new Cdp(site.webContents, controller.signal, (url) => isAllowedUrl({ allowedDomains }, url));
  const pages: ExplorePage[] = [];
  let failure: string | undefined;
  let stopped: string | undefined;
  cdp.attach();
  try {
    stopped = await explore(cdp, startUrl, steps, {
      redact,
      allowed: (url) => isAllowedUrl({ allowedDomains }, url),
      log: (line) => console.log(`EXPLORE ${redact(line)}`),
      onPage: (page) => {
        pages.push(page);
        console.log(`EXPLORE ${pages.length} ${page.step}: ${page.url} - ${page.fields.length} fields, ${page.buttons.length} buttons, ${page.links.length} links, ${page.frames.length} frames${page.blocker ? `, ${page.blocker}` : ""}${page.error ? ` (failed: ${page.error})` : ""}`);
      },
    });
    if (stopped) console.log(`EXPLORE stopped: ${stopped}`);
  } catch (err) {
    failure = limit.passed() ? (controller.signal.reason as Error).message : err instanceof Error ? err.message : String(err);
    console.log(`EXPLORE failed: ${redact(failure)}`);
  } finally {
    cdp.detach();
    limit.stop();
  }
  const name = adapter?.id ?? new URL(startUrl).hostname;
  const out = option("--out") ?? path.join(app.getPath("userData"), "explore", `${name}-${Date.now()}.json`);
  await mkdir(path.dirname(out), { recursive: true });
  const dump = { target, site: adapter && { id: adapter.id, kind: adapter.kind ?? "prequal" }, startUrl, allowedDomains, steps: steps.map((s) => s.spec), failure: failure && redact(failure), stopped, pages };
  await writeFile(out, JSON.stringify(dump, null, 2));
  console.log(`EXPLORE DUMP ${out}`);
  return !failure && !stopped && pages.every((p) => !p.error);
}

/**
 * `--count-emails <ISO time> [--sites <id,...>] [--from <domain,...>]`: for each sign-up (or these
 * sites), how many emails Gmail has from its domains (allowedDomains and emailed.from, or the
 * `--from` senders, to find who sends a site's emails) since that time, to check
 * that a real run's account was made (a welcome or confirmation email), with how many of them
 * welcome the user, send a code or link, or are anything else, told by their subjects alone
 * (emailKind). No email's body is read, and only the counts are printed.
 */
async function countEmails(since: string): Promise<void> {
  const at = Date.parse(since);
  if (Number.isNaN(at)) throw new Error(`--count-emails takes an ISO time, not "${since}"`);
  const ids = option("--sites")?.split(",").filter(Boolean);
  for (const adapter of adapters.filter((a) => (ids ? ids.includes(a.id) : a.kind === "signup"))) {
    // `--from <domain,...>`: these senders instead, for finding who sends a site's emails.
    const senders = option("--from")?.split(",").filter(Boolean) ?? [...new Set([...adapter.allowedDomains, ...((adapter.kind === "signup" || adapter.kind === "quote") && adapter.emailed ? adapter.emailed.from : [])])];
    const counted = await countMessagesFrom(senders, at).then(
      ({ count, kinds, spam }) => `${count} welcome=${kinds.welcome} code=${kinds.code} other=${kinds.other} spam=${spam}`,
      (err) => `failed (${err instanceof Error ? err.message : err})`,
    );
    console.log(`EMAILS ${adapter.id} ${counted}`);
  }
}

/**
 * `--unsubscribe <domain> --since <ISO time>`: undoes a marketing subscription a run made, as the
 * user would. Takes the unsubscribe link (List-Unsubscribe, else the body's) of the newest email
 * from that sender since then, and unsubscribes by it as the inbox cleanup does: RFC 8058's
 * one-click POST where the email offers it, else its page in a hidden window, its confirm button
 * clicked if it asks (unsubscribe.ts). No address, link or email text is printed. Returns whether
 * it is unsubscribed.
 */
async function unsubscribe(domain: string, since: string): Promise<boolean> {
  const at = Date.parse(since);
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) throw new Error(`--unsubscribe takes the sender's domain, not "${domain}"`);
  if (Number.isNaN(at)) throw new Error(`--unsubscribe needs --since <ISO time>, not "${since}"`);
  const link = await newestUnsubscribeLink([domain], at);
  if (!link) {
    console.log(`UNSUBSCRIBE ${domain} no email from it since then has an unsubscribe link`);
    return false;
  }
  console.log(`UNSUBSCRIBE ${domain} link on ${domainOf(link.href)}${link.oneClick ? " (one-click offered)" : ""}`);
  const signal = new AbortController().signal;
  const attempt = link.oneClick ? await oneClickUnsubscribe(link.href, signal) : await pageUnsubscribe(link.href, signal, { parent: sidebar });
  console.log(`UNSUBSCRIBE ${domain} ${attempt.state === "unsubscribed" ? `done (${attempt.how})` : `not confirmed: ${attempt.why}`}`);
  return attempt.state === "unsubscribed";
}

/**
 * `--skip-site <id> --reason <words>`: leaves the site out for the profile in use (or `--profile`'s),
 * saying why in the user's words, so YOLO runs and Needs you pass it by and the list shows it as
 * skipped; `--unskip-site <id>` takes that back. Only the site ledger changes.
 */
async function skipSite(id: string, reason: string | null): Promise<void> {
  const adapter = findAdapter(id);
  const stored = await loadProfile();
  if (!stored) throw new Error(msg("No profile is saved yet"));
  if (reason !== null && !reason.trim()) throw new Error("--skip-site needs --reason, in the user's words");
  ledger.skip(stored.email, adapter.id, reason === null ? null : reason.trim());
  console.log(`SKIP ${adapter.id} ${reason === null ? "taken back: runs take it again" : "left out for this profile"}`);
}

/**
 * Runs a --snapshot's step, `code`, in the sidebar's page, as a user's next click: tried again for
 * up to 5 seconds while it throws, as what it acts on may still be rendering on a busy computer,
 * then failing with the step itself, so a snapshot that fails says where.
 */
async function inSnapshotPage<T = unknown>(code: string): Promise<T> {
  code = inSnapshotLanguage(code);
  for (let waited = 0; ; waited += 100) {
    try {
      return (await sidebar.webContents.executeJavaScript(code)) as T;
    } catch (err) {
      if (waited >= 5000) throw new Error(`The snapshot's step failed: ${code.slice(0, 200)} (${err instanceof Error ? err.message : String(err)})`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

/**
 * A snapshot step in another language (`--language`): the English words it finds a button or link
 * by (its text equal to them, or starting with or holding them), said as the page says them. The
 * owner's Admin panels stay in English, as the app shows them.
 */
function inSnapshotLanguage(code: string): string {
  if (language() === "en" || /customers-card|tester|business|promotion|admin|health/i.test(code)) return code;
  return code.replace(/(textContent(?:\.trim\(\))? === |\.(?:includes|startsWith)\()"((?:[^"\\]|\\.)*)"/g, (_whole, lead: string, text: string) => {
    const english = JSON.parse(`"${text}"`) as string;
    const key = lead.startsWith("textContent") ? english : SNAPSHOT_KEYS().find((k) => k === english) ?? SNAPSHOT_KEYS().find((k) => k.startsWith(english));
    const said = key === undefined ? english : key === english ? tr(key) : tr(key).split("{")[0]!;
    return `${lead}${JSON.stringify(said)}`;
  });
}
let snapshotKeys: string[] | null = null;
const SNAPSHOT_KEYS = () => (snapshotKeys ??= DESKTOP_CATALOGS.flatMap((catalog) => Object.keys(catalog)).filter((k) => !k.includes("|")));

/**
 * `--snapshot <dir>`: screenshots the sidebar in its main states, for UI review.
 * Captures only the app's own page; the site panel is a separate view.
 */
/**
 * Page-side, for a --snapshot in another language: each element shown whose text is cut where it
 * isn't meant to be (wider than its box, which doesn't end it with an ellipsis), or that runs past
 * the window's right edge, as "<tag.class> <its words>".
 */
const OVERFLOWING = `(() => {
  const found = [];
  const right = document.documentElement.clientWidth;
  for (const el of document.querySelectorAll("body *")) {
    if (!el.getClientRects().length || el.closest("[hidden], [translate=no]")) continue;
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || el.matches("svg *, option, select, input, textarea, .sites-scroll, .chips, .quick-chips")) continue;
    const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue.trim()).join(" ").trim();
    const box = el.getBoundingClientRect();
    const cut = text && el.scrollWidth > el.clientWidth + 1 && style.overflowX !== "visible" && style.textOverflow !== "ellipsis";
    const past = text && box.width > 0 && box.right > right + 1 && !el.closest(".sites-scroll, .quick-chips, .chips, [role=tablist]");
    if (cut || past) found.push((el.tagName.toLowerCase() + (el.classList.length ? "." + [...el.classList].join(".") : "")) + " " + text.slice(0, 80));
  }
  return [...new Set(found)];
})()`;

async function snapshotUi(dir: string): Promise<void> {
  const ui = sidebar.webContents;
  await new Promise<void>((resolve) => ui.once("did-finish-load", () => resolve()));
  await mkdir(dir, { recursive: true });
  const shot = async (name: string) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    await writeFile(path.join(dir, `${name}.png`), (await ui.capturePage()).toPNG());
    // In another language, what its longer words cut or push out of their place (overflow.txt).
    if (language() !== "en") {
      const cut = await inSnapshotPage<string[]>(OVERFLOWING);
      if (cut.length) await appendFile(path.join(dir, "overflow.txt"), cut.map((line) => `${name}: ${line}\n`).join(""));
    }
  };
  await shot("1-initial");
  await inSnapshotPage(`document.getElementById("profile-edit").click()`);
  await shot("2-profile-form");
  await inSnapshotPage(`document.querySelector("[name=email]").closest("label").scrollIntoView({ block: "start" })`);
  await shot("2-profile-form-username");
  await inSnapshotPage(`document.querySelector("[name=phone]").scrollIntoView({ block: "start" })`);
  await shot("2-profile-form-phone");
  await inSnapshotPage(`document.querySelector("[name=occupation]").scrollIntoView({ block: "start" })`);
  await shot("2a-profile-form-work");
  await inSnapshotPage(`document.querySelector("[name=jobCategory]").scrollIntoView({ block: "start" })`);
  await shot("2a2-profile-form-more");
  await inSnapshotPage(`document.querySelector("[name=loanPurpose]").scrollIntoView({ block: "start" })`);
  await shot("2a3-profile-form-more-2");
  await inSnapshotPage(`document.querySelector(".sidebar").scrollTop = 1e6`);
  await shot("2b-profile-form-bottom");
  await inSnapshotPage(`document.querySelector("[name=bankAccounts][value=checking]").click(); document.querySelector("[name=preferredLanguage][value=english]").click(); document.querySelector("[name=bankAccounts]").scrollIntoView({ block: "center" })`);
  await shot("2c-profile-form-selected");
  await inSnapshotPage(`document.querySelector(".profile-form button[type=submit]").click()`);
  await new Promise((resolve) => setTimeout(resolve, 300));
  await inSnapshotPage(`document.querySelector(".profile-form .form-error:not([hidden])")?.scrollIntoView({ block: "center" })`);
  await shot("3-profile-error");
  await inSnapshotPage(`document.querySelector(".profile-form .secondary").click()`);
  // Saved without the SSN or date of birth, both optional: the card says so, a prequalification's
  // row says it needs the SSN, and the editor edits it. The theme shots save them later.
  await saveProfile({ ...SAMPLE_PROFILE, ssn: "", dateOfBirth: "" });
  ui.reload();
  await new Promise<void>((resolve) => ui.once("did-finish-load", () => resolve()));
  while (!(await inSnapshotPage(`!!document.querySelector("#sites .site")`))) await new Promise((resolve) => setTimeout(resolve, 100));
  await shot("3a-profile-no-ssn");
  await inSnapshotPage(`document.getElementById("profile-edit").click(); document.querySelector(".profile-form .form-actions").scrollIntoView({ block: "end" })`);
  await shot("3b-profile-form-edit");
  await inSnapshotPage(`document.querySelector(".profile-form .secondary").click()`);
  sendStatus("capital-one", "running", "Opening Capital One");
  sendStatus("capital-one", "running", "Page 1: 0 fields filled");
  sendStatus("capital-one", "needs-user", "It needs Mother's maiden name filled in. Then click Continue in the sidebar.");
  await shot("4-needs-user");
  sendStatus("capital-one", "ready-to-submit", "Form filled. Review it in the panel, and submit it yourself if it looks right.");
  await shot("5-ready");
  await inSnapshotPage(`document.getElementById("tab-signup").click()`);
  await shot("6-signups");
  // Gmail's card, its states shown as the main process would push them; nothing is saved.
  await inSnapshotPage(`document.getElementById("gmail-card").scrollIntoView({ block: "start" }); document.querySelector("#gmail-card .gmail-actions button").click()`);
  await shot("7-gmail-setup");
  await inSnapshotPage(`document.querySelector("#gmail-card .guide .gmail-actions .link").click()`);
  const gmail = { ...NO_GMAIL, clientId: "123456789012-example.apps.googleusercontent.com", connected: false, account: null, connecting: false };
  ui.send("gmail:status", gmail);
  await shot("7a-gmail-not-connected");
  ui.send("gmail:status", { ...gmail, connecting: true });
  await shot("7b-gmail-signing-in");
  ui.send("gmail:status", { ...gmail, connected: true, account: "you@gmail.com" });
  await shot("7c-gmail-connected");
  await snapshotThemes(shot);
  console.log(`SNAPSHOTS ${dir}`);
}

/** A made-up profile for the theme shots, saved only to the snapshot's own temp folder. */
const SAMPLE_PROFILE = {
  firstName: "Sam", middleName: "", lastName: "Sample", nameSuffix: "jr", dateOfBirth: "1990-01-01", ssn: "000000000", email: "sam@example.com",
  phone: "5555550100", phoneType: "mobile", addressLine1: "1 Example Street", addressLine2: "", city: "Springfield", state: "IL", zip: "00000",
  annualIncome: 50000, netAnnualIncome: 38000, incomePeriod: "monthly", netIncomePeriod: "annual", benefitIncome: "no", monthlyHousingPayment: 1000, housingStatus: "rent", employmentStatus: "employed",
  occupation: "Teacher", bankAccounts: "checking", cashAdvance: "no", usCitizen: "yes", otherCitizenship: "no", preferredLanguage: "english",
  accountPassword: "", securityAnswer: "", savedAnswers: [], siteAnswers: [],
} as unknown as ProfileInput;

/**
 * The main screen in the Light and Dark themes, picked in the sidebar's theme control as a
 * user would: the profile menu and what it asks, the YOLO confirmation, the profile editor, and
 * every run and YOLO badge.
 */
async function snapshotThemes(shot: (name: string) => Promise<void>): Promise<void> {
  const ui = sidebar.webContents;
  const js = (code: string) => inSnapshotPage(code);
  const both = async (name: string) => {
    for (const theme of ["light", "dark"]) {
      await js(`(() => { const t = document.getElementById("theme"); t.value = "${theme}"; t.dispatchEvent(new Event("change")); })()`);
      await shot(`8-${theme}-${name}`);
    }
  };
  await saveProfile(SAMPLE_PROFILE);
  // A second profile, for the menu that switches between them; the sample stays in use.
  const sample = profileId();
  renameProfile(sample, "Sam");
  addProfile("Alex", false);
  switchProfile(sample);
  ui.reload();
  await new Promise<void>((resolve) => ui.once("did-finish-load", () => resolve()));
  while (!(await js(`!!document.querySelector("#sites .site")`))) await new Promise((resolve) => setTimeout(resolve, 100));
  await snapshotAccount(both);
  await snapshotGuide(both);
  const menuItem = (text: string) => js(`[...document.querySelectorAll("#profile-menu .menu-item")].find((b) => b.textContent.includes(${JSON.stringify(text)})).click()`);
  await js(`document.getElementById("profile-switch").click()`);
  await both("profile-menu");
  await menuItem("New copy");
  await both("profile-add");
  await js(`document.querySelector("#profile-name-form .secondary").click(); document.getElementById("profile-switch").click()`);
  await menuItem("Delete");
  await both("profile-delete");
  await js(`document.querySelector("#profile-delete .secondary").click()`);
  // The move file's Export, and its Import's preview of a file made of these profiles, in the snapshot's own folder.
  await js(`document.getElementById("profile-switch").click()`);
  await menuItem("Export profiles");
  await js(`(() => { const input = document.querySelector("[name=movePassphrase]"); input.value = "violet tractor seldom"; input.dispatchEvent(new Event("input")); })()`);
  await both("profile-export");
  await js(`document.querySelector("#profile-move .secondary").click()`);
  const moveFile = path.join(app.getPath("userData"), "snapshot.oneprofile");
  await writeFile(moveFile, await sealMoveFile({ exportedAt: new Date().toISOString(), appVersion: app.getVersion(), profiles: profilesContent() }, "violet tractor seldom harbor"));
  answerMoveDialogs(moveFile);
  await js(`document.getElementById("profile-switch").click()`);
  await menuItem("Import profiles");
  await js(`(() => { document.querySelector("[name=moveUnlock]").value = "violet tractor seldom harbor"; document.querySelector("#profile-move button[type=submit]").click(); })()`);
  while (!(await js(`!!document.querySelector("#profile-move .move-profiles")`))) await new Promise((resolve) => setTimeout(resolve, 100));
  await both("profile-import");
  await js(`document.querySelector("#profile-move .secondary").click()`);
  await js(`document.getElementById("yolo").click()`);
  while (!(await js(`!document.getElementById("yolo-confirm").hidden`))) await new Promise((resolve) => setTimeout(resolve, 100));
  await both("yolo-confirm");
  // Its pick of every section's sites, in one run.
  await js(`(() => { const pick = document.getElementById("yolo-scope-everything"); pick.checked = true; pick.dispatchEvent(new Event("change")); })()`);
  await both("yolo-confirm-everything");
  await js(`document.getElementById("yolo-cancel").click(); document.getElementById("profile-edit").click()`);
  await both("profile-form");
  await js(`document.querySelector(".profile-form [name=nameSuffix]").scrollIntoView({ block: "center" })`);
  await both("profile-form-name");
  await js(`document.querySelector(".profile-form [name=annualIncome]").scrollIntoView({ block: "center" })`);
  await both("profile-form-income");
  await js(`document.querySelector(".profile-form [name=bankAccounts][value=checking]").scrollIntoView({ block: "center" })`);
  await both("profile-form-choices");
  await js(`document.querySelector(".profile-form [name=accountPasswordLong]").scrollIntoView({ block: "center" })`);
  await both("profile-form-passwords");
  await js(`document.querySelector(".profile-form .secondary").click()`);
  // The account's limit on people (docs/profile-limits.md): its count, then at it, New waits under
  // the menu saying why, and the editor's save of another person is refused, nothing saved.
  ui.send("profiles:limit", { max: 3, tester: true, used: 2 } satisfies ProfileLimit);
  await js(`document.querySelector(".sidebar").scrollTop = 0`);
  await both("profile-limit-count");
  ui.send("profiles:limit", { max: 3, tester: true, used: 3 } satisfies ProfileLimit);
  await js(`document.getElementById("profile-switch").click()`);
  await both("profile-limit-full");
  await js(`document.getElementById("profile-switch").click(); document.getElementById("profile-edit").click()`);
  snapshotSaveRefused = { max: 3, tester: true };
  await js(`(() => { const first = document.querySelector(".profile-form [name=firstName]"); first.value = "Robin"; document.querySelector(".profile-form button[type=submit]").click(); })()`);
  while (!(await js(`!!document.querySelector(".profile-form .form-error:not([hidden])")`))) await new Promise((resolve) => setTimeout(resolve, 100));
  await js(`document.querySelector(".profile-form .form-error").scrollIntoView({ block: "center" })`);
  await both("profile-save-refused");
  snapshotSaveRefused = null;
  await js(`document.querySelector(".profile-form .secondary").click()`);
  ui.send("profiles:limit", NO_PROFILE_LIMIT);
  const prequal = adapters.filter((a) => (a.kind ?? "prequal") === "prequal");
  const states: RunState[] = ["running", "needs-user", "ready-to-submit", "failed", "submitted", "stopped"];
  states.forEach((state, i) => sendStatus(prequal[i + 1]!.id, state, `Sample ${state} status`));
  const now = Date.now();
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const yoloStates: YoloState[] = ["done", "needs-user", "failed", "skipped", "stopped", "running", "queued", "queued"];
  const run: YoloRun = {
    kind: "prequal", test: false, startedAt: at(12), stopping: false,
    sites: yoloStates.map((state, i) => ({
      id: prequal[i]!.id, name: prequal[i]!.name, state, reason: state === "queued" || state === "running" ? "" : state === "skipped" ? WALL_SKIP_REASON : `Sample ${state} reason`,
      ...(state === "queued" ? {} : { startedAt: at(12 - i * 2) }),
      ...(state === "queued" || state === "running" ? {} : { endedAt: at(11 - i * 2) }),
    })),
  };
  ui.send("yolo:status", run);
  await js(`document.querySelector(".sidebar").scrollTop = 0`);
  await both("badges");
  await js(`document.getElementById("yolo-card").scrollIntoView({ block: "start" })`);
  await both("yolo-badges");
  // The overview's key hints at the narrowest window and a wide one.
  const { width, height } = sidebar.getBounds();
  for (const [name, w] of [["narrow", 1000], ["wide", 1600]] as const) {
    sidebar.setSize(w, height);
    await both(`overview-${name}`);
  }
  sidebar.setSize(width, height);
  // The simple sign-ups: their tab's list, and their card on the overview.
  await js(`document.getElementById("tab-simple").click(); document.getElementById("sites-card").scrollIntoView({ block: "start" }); [...document.querySelectorAll(".ov-section h2")].find((h) => h.textContent === "Simple sign-ups").closest(".ov-section").scrollIntoView({ block: "start" })`);
  await both("simple-signups");
  await js(`document.getElementById("tab-prequal").click(); document.querySelector(".sidebar").scrollTop = 0; document.querySelector(".overview").scrollTop = 0`);
  // A sign-up YOLO run that ended with its Shopify stores left for the next run, as Shopify sends no codes yet.
  const signups = adapters.filter((a) => a.kind === "signup");
  const shopify = signups.filter((a) => sitePlatform(a).id === "shopify").slice(0, 3);
  const others = signups.filter((a) => !sitePlatform(a).shared).slice(0, 2);
  const until = new Date(now + 47 * 60_000).toISOString();
  const clock = new Date(until).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const leftRun: YoloRun = {
    kind: "signup", test: false, startedAt: at(30), endedAt: at(1), stopping: false,
    leftFor: [{ cause: "Shopify sends one address about 4 codes per 65 min, and this one has had 4", until }],
    sites: [
      ...others.map((a, i) => ({ id: a.id, name: a.name, state: "done" as const, reason: "Sign-up sent.", startedAt: at(30 - i * 3), endedAt: at(28 - i * 3) })),
      ...shopify.map((a) => ({ id: a.id, name: a.name, state: "queued" as const, reason: "", deferred: { until, reason: `Waits for Shopify to send this address codes again, about ${clock}.` } })),
    ],
  };
  // The prequalification run ends first: the card shows the run going on.
  ui.send("yolo:status", { ...run, endedAt: at(0) });
  ui.send("yolo:status", leftRun);
  await js(`document.getElementById("tab-signup").click(); document.getElementById("yolo-details").open = true; document.getElementById("yolo-card").scrollIntoView({ block: "start" })`);
  await both("yolo-left-for-next-run");
  await js(`document.getElementById("yolo-details").open = false; document.getElementById("tab-prequal").click()`);
  await snapshotHealth(both);
  await snapshotSchedule(both);
  // A sign-up's account made with another of the saved passwords, as the ledger has it.
  const signup = adapters.find((a) => a.kind === "signup")!;
  ui.send("ledger:update", signup.id, { state: "submitted", done: true, reason: "Sample account created", at: at(5), account: "created", password: "long-special" } satisfies SiteRecord);
  await js(`(() => { document.getElementById("tab-signup").click(); const f = document.getElementById("site-filter"); f.value = ${JSON.stringify(signup.name)}; f.dispatchEvent(new Event("input")); document.getElementById("sites-card").scrollIntoView({ block: "start" }); })()`);
  await both("signup-password");
  // A search that matches nothing: the list says so, and Show all sites clears it.
  await js(`(() => { const f = document.getElementById("site-filter"); f.value = "zzzz"; f.dispatchEvent(new Event("input")); })()`);
  await both("sites-no-match");
  await js(`document.querySelector("#sites-empty .link").click()`);
  await snapshotListFilters(both);
  await snapshotYoloProgress(both);
  await snapshotGmailGuide(both);
  await snapshotReport(both);
  await snapshotInboxCleanup(both);
}

/**
 * Report a problem (docs/ui-review.md, decision 31): the dialog over the main screen with made-up
 * logs in the snapshot's own userData (a made-up email and code in them, taken out as shown), a
 * note typed (its email taken out, "Sent as" under it), a log opened, sent, and refused; then over
 * Update required, and from its link. The sign-in screen's is snapshotGateScreens'.
 */
async function snapshotReport(both: (name: string) => Promise<void>): Promise<void> {
  const ui = sidebar.webContents;
  const js = (code: string) => inSnapshotPage(code);
  const answers = snapshotAnswers!;
  const logs = path.join(app.getPath("userData"), "logs");
  await mkdir(logs, { recursive: true });
  const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  await writeFile(
    path.join(logs, "errors.log"),
    [
      `${at(42)} WARNING acme-signup said: "jordan.lee@example.com is already registered. Enter the code 482913 we sent."`,
      `${at(40)} GET /sites couldn't reach the backend (ENOTFOUND)`,
      `${at(12)} UNCAUGHT EXCEPTION TypeError: Cannot read properties of undefined (reading 'click')`,
      `    at fill (${path.join(homedir(), "Applications", "OneProfile.app", "Contents", "Resources", "app.asar", "dist", "main.js")}:20412:31)`,
      `${at(12)} WARNING Something went wrong in the app: Cannot read properties of undefined (reading 'click'). It goes on; the details are in logs/errors.log.`,
    ].join("\n") + "\n",
  );
  await writeFile(path.join(logs, "updates.log"), [`${at(30)} Checking for update`, `${at(30)} Update for version ${app.getVersion()} is not available (latest version: ${app.getVersion()}, downgrade is disallowed).`].join("\n") + "\n");
  await writeFile(path.join(logs, "notice.log"), `${at(29)} Notice: Questions or problems? Message us from the app. (https://example.com/help)\n`);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 500));
  await js(`document.querySelector(".sidebar").scrollTop = 0`);
  await js(`document.getElementById("report-open").click()`);
  await settle();
  await both("report");
  await js(`(() => { const n = document.querySelector("[name=report-note]"); n.value = "The Acme sign-up stopped at the code step. Email me at jordan.lee@example.com"; n.dispatchEvent(new Event("input")); })()`);
  await settle();
  await both("report-note");
  await js(`document.querySelector(".report-log").open = true`);
  await both("report-log");
  const bounds = sidebar.getBounds();
  sidebar.setBounds({ ...bounds, width: sidebar.getMinimumSize()[0]!, height: sidebar.getMinimumSize()[1]! });
  await both("report-small-window");
  sidebar.setBounds(bounds);
  answers.report = async () => {
    throw new Error("That's the most problem reports for today from this computer. Try again tomorrow.");
  };
  await js(`document.querySelector(".report-dialog button[type=submit]").click()`);
  await settle();
  await both("report-error");
  answers.report = async () => "Thanks. Your report was sent: its reference is 3F2A9C1B. We'll look into it.";
  await js(`document.querySelector(".report-dialog button[type=submit]").click()`);
  await settle();
  await both("report-sent");
  await js(`document.querySelector(".report-dialog .primary").click()`);
  // Over Update required, from its own link.
  const required: UpdateRequiredView = { required: true, version: app.getVersion(), minimumVersion: "9.0.0", installs: true, step: "idle", reason: null, download: "https://example.com/OneProfile-latest.exe" };
  ui.send("update:required", required);
  await settle();
  await both("update-required");
  await js(`document.querySelector(".update-report").click()`);
  await settle();
  await both("update-required-report");
  await js(`document.querySelector(".report-dialog .secondary").click()`);
  ui.send("update:required", { required: false } satisfies UpdateRequiredView);
  await settle();
}

/**
 * The overview's first-run guide (docs/ui-review.md, decision 24): its steps with the profile
 * saved and Gmail connected (as the snapshot's Gmail shots left it), a test run going on and
 * ended, its statuses pushed as the main process would (nothing runs), and once hidden, the
 * Account card's way back.
 */
async function snapshotGuide(both: (name: string) => Promise<void>): Promise<void> {
  const ui = sidebar.webContents;
  const js = (code: string) => inSnapshotPage(code);
  ui.send("plan:status", { state: "ACTIVE", plan: "pro", maxProfiles: null, usage: null, role: null, testerEndsAt: null, businessPriceCents: null, businessEndsAt: null, allowed: true, reason: "subscription_active", trialSignupsLeft: null, trialSignups: null, periodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString(), cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, interval: null } satisfies PlanView);
  await js(`document.querySelector(".overview").scrollTop = 0; document.querySelector(".sidebar").scrollTop = 0`);
  await both("guide");
  const site = adapters.find((a) => isSimpleSignup(a))!;
  sendStatus(site.id, "running", "Page 1: 6 fields filled", null, true);
  await both("guide-testing");
  sendStatus(site.id, "ready-to-submit", "Sign-up form filled; this test run stopped on the create button. A real run creates the account.", null, true);
  await both("guide-done");
  await js(`document.querySelector('[data-focus="guide:hide"]').click()`);
  await both("guide-hidden-account");
}

/**
 * The site list's quick filters (decision 25): sites new since the last visit (two of the
 * sign-ups taken out of what this computer has seen) with their badges and the New chip, a
 * category group's chip, and done sites left out of All until Show finished.
 */
async function snapshotListFilters(both: (name: string) => Promise<void>): Promise<void> {
  const ui = sidebar.webContents;
  const js = <T = unknown>(code: string) => inSnapshotPage<T>(code);
  await js(`document.getElementById("tab-signup").click(); document.getElementById("sites-card").scrollIntoView({ block: "start" })`);
  const ids = await js<string[]>(`[...document.querySelectorAll("#sites .site")].slice(0, 4).map((li) => li.dataset.id)`);
  await js(`(() => { const seen = JSON.parse(localStorage.getItem("oneprofile.seenSites")); localStorage.setItem("oneprofile.seenSites", JSON.stringify(seen.filter((id) => !${JSON.stringify(ids.slice(1, 3))}.includes(id)))); })()`);
  ui.send("sites:changed", sitesView());
  while (!(await js(`!!document.querySelector("#sites .new-badge:not([hidden])")`))) await new Promise((resolve) => setTimeout(resolve, 100));
  await both("sites-new");
  await js(`document.querySelector('#category-chips [data-quick="new"]').click()`);
  await both("sites-new-only");
  await js(`document.querySelector('#category-chips [data-quick="new"]').click(); document.querySelector('#category-chips [data-quick="group:Health"]').click()`);
  await both("sites-category-chip");
  await js(`document.querySelector('#category-chips [data-quick="group:Health"]').click()`);
  const at = new Date().toISOString();
  for (const id of [ids[0]!, ids[3]!]) ui.send("ledger:update", id, { state: "submitted", done: true, reason: "Sample account created", at, account: "created" } satisfies SiteRecord);
  await both("sites-finished-hidden");
  await js(`document.getElementById("show-finished").click()`);
  await both("sites-finished-shown");
  await js(`document.getElementById("show-finished").click(); document.getElementById("tab-prequal").click()`);
}

/**
 * A sign-up YOLO run part way, two sites at once (decision 26): its progress header, sites done
 * of all, the pace and time left, how many need the user or failed, and each running site's
 * latest step, one of them waiting on the user. Pushed as the main process would; nothing runs.
 */
async function snapshotYoloProgress(both: (name: string) => Promise<void>): Promise<void> {
  const ui = sidebar.webContents;
  const js = (code: string) => inSnapshotPage(code);
  const now = Date.now();
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const signups = adapters.filter((a) => a.kind === "signup").slice(10, 70);
  const ended: YoloState[] = [...Array<YoloState>(17).fill("done"), "needs-user", "needs-user", "needs-user", "failed", "failed"];
  const sites: YoloSite[] = signups.map((a, i) => {
    const state: YoloState = i < ended.length ? ended[i]! : i < ended.length + 2 ? "running" : "queued";
    const started = 15 - i * 0.6;
    return {
      id: a.id, name: a.name, state, reason: state === "done" ? "Sign-up sent." : state === "needs-user" ? "Check the box that says you're not a robot." : state === "failed" ? "Sample failed reason" : "",
      ...(state === "queued" ? {} : { startedAt: at(started) }),
      ...(state === "queued" || state === "running" ? {} : { endedAt: at(started - 0.5) }),
    };
  });
  const run: YoloRun = { kind: "signup", test: false, startedAt: at(15), stopping: false, parallel: 2, sites };
  const [first, second] = sites.filter((s) => s.state === "running");
  ui.send("yolo:status", run);
  sendStatus(first!.id, "running", "Page 2: 7 fields filled");
  sendStatus(second!.id, "needs-user", "Check the box that says you're not a robot, then click Continue in the sidebar.");
  await js(`document.getElementById("tab-signup").click(); document.getElementById("yolo-card").scrollIntoView({ block: "start" })`);
  await both("yolo-progress");
  ui.send("yolo:status", { ...run, endedAt: at(0), sites: sites.map((s) => (s.state === "running" ? { ...s, state: "stopped" as const, endedAt: at(0) } : s)) });
  // An Everything run, in its sign-ups after its simple sign-ups, says which section it is in.
  const simple = adapters.filter(isSimpleSignup).slice(0, 8);
  const everything: YoloRun = {
    kind: EVERYTHING, test: false, startedAt: at(20), stopping: false, parallel: 2,
    sites: [
      ...simple.map((a, i): YoloSite => ({ id: a.id, name: a.name, state: "done", reason: "Sign-up sent.", section: "simple", startedAt: at(20 - i * 0.6), endedAt: at(19.5 - i * 0.6) })),
      ...sites.filter((s) => !simple.some((a) => a.id === s.id)).map((s): YoloSite => ({ ...s, section: "signup" })),
      ...adapters.filter((a) => (a.kind ?? "prequal") === "prequal").slice(0, 12).map((a): YoloSite => ({ id: a.id, name: a.name, state: "queued", reason: "", section: "prequal" })),
    ],
  };
  ui.send("yolo:status", everything);
  sendStatus(first!.id, "running", "Page 2: 7 fields filled");
  sendStatus(second!.id, "running", "Page 1: 4 fields filled");
  await js(`document.getElementById("yolo-card").scrollIntoView({ block: "start" })`);
  await both("yolo-progress-everything");
  ui.send("yolo:status", { ...everything, endedAt: at(0), sites: everything.sites.map((s) => (s.state === "running" ? { ...s, state: "stopped" as const, endedAt: at(0) } : s)) });
  sendStatus(first!.id, "cancelled", "Stopped");
  sendStatus(second!.id, "cancelled", "Stopped");
  await js(`document.getElementById("tab-prequal").click()`);
}

/**
 * The Scheduled card in each of its states, as the main process would push them: none yet, its
 * form, set with the last run's result, going on, waiting to run failed sites again, and missed.
 * Nothing is saved, and no login item is set.
 */
async function snapshotSchedule(both: (name: string) => Promise<void>): Promise<void> {
  const ui = sidebar.webContents;
  const js = (code: string) => inSnapshotPage(code);
  const top = () => js(`document.querySelector(".sidebar").scrollTop = 0; document.getElementById("schedule-card").scrollIntoView({ block: "start" })`);
  const [sam, alex] = profilesView().profiles;
  const now = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  const tonight = timeAfter("02:00", now);
  const lastNight = tonight - 24 * 60 * 60_000;
  const schedule: Schedule = { sections: ["prequal", "signup"], profiles: [sam!.id, alex!.id], time: "02:00", repeat: "daily", parallel: 3, savedAt: iso(lastNight - 60 * 60_000) };
  const view = (over: Partial<ScheduleView>): ScheduleView => ({ schedule, next: iso(tonight), last: null, openAtLogin: false, loginItems: true, ...over });
  const pass = (profile: typeof sam, section: SiteSection, over: Partial<ScheduledPass>): ScheduledPass => ({ profile: profile!.id, name: profile!.name, section, state: "ended", ...over });
  ui.send("schedule:status", view({ schedule: null, next: null }));
  await top();
  await both("schedule-none");
  await js(`document.getElementById("schedule-edit").click()`);
  await top();
  await both("schedule-form");
  await js(`document.querySelector("#schedule-form .secondary").click()`);
  const ended: ScheduledRun = {
    dueAt: iso(lastNight), endedAt: iso(lastNight + 3 * 60 * 60_000),
    passes: [
      pass(sam, "prequal", { done: 41, needsYou: 6, failed: 1, skipped: 2, retried: 3 }),
      pass(sam, "signup", { done: 212, needsYou: 18, failed: 2, skipped: 9, retried: 5 }),
      pass(alex, "prequal", { note: "Every site is done." }),
      pass(alex, "signup", { note: "Your profile needs updating before this run (click Edit): SSN is required" }),
    ],
  };
  ui.send("schedule:status", view({ last: ended }));
  await top();
  await both("schedule-set");
  const going: ScheduledRun = { dueAt: iso(now - 40 * 60_000), passes: [pass(sam, "prequal", { done: 41, needsYou: 6, failed: 4, skipped: 2 }), pass(sam, "signup", { state: "running" }), pass(alex, "prequal", { state: "queued" }), pass(alex, "signup", { state: "queued" })] };
  ui.send("schedule:status", view({ last: going }));
  await top();
  await both("schedule-running");
  ui.send("schedule:status", view({ last: { ...going, retryAt: iso(now + 11 * 60_000), passes: going.passes.map((p) => ({ ...p, state: "ended", done: 120, needsYou: 9, failed: 3 })) } }));
  await top();
  await both("schedule-retry-wait");
  ui.send("schedule:status", view({ last: { dueAt: iso(lastNight), endedAt: iso(lastNight + 31 * 60_000), missed: true, passes: [] } }));
  await top();
  await both("schedule-missed");
  ui.send("schedule:status", view({ schedule: null, next: null }));
}

/**
 * The Gmail setup guide, every step in both themes as a user would go through it, Gmail's states
 * pushed as the main process would; nothing is saved and no browser opens.
 */
async function snapshotGmailGuide(both: (name: string) => Promise<void>): Promise<void> {
  const ui = sidebar.webContents;
  const js = (code: string) => inSnapshotPage(code);
  const next = () => js(`document.querySelector("#gmail-card .guide > .gmail-actions .primary").click()`);
  // Two profiles, the guide listing both addresses to add as test users.
  const sam = "sam.sample@gmail.com";
  const jr = "sam.sample.jr@gmail.com";
  const row = (id: string, name: string, over: Partial<GmailProfile>): GmailProfile => ({ id, name, inUse: false, connecting: false, clientId: "", connected: false, account: null, ended: false, address: "", mismatch: false, ...over });
  const two = [row("p1", "Sam Sample", { inUse: true, address: sam }), row("p2", "Sam Jr", { address: jr })];
  const none: GmailStatus = { ...NO_GMAIL, address: sam, profiles: two };
  ui.send("gmail:status", none);
  await js(`document.getElementById("gmail-card").scrollIntoView({ block: "start" })`);
  await both("gmail-card-setup");
  await js(`document.querySelector("#gmail-card .gmail-actions .primary").click()`);
  const steps = ["welcome", "project", "gmail-api", "consent-screen", "test-users", "scopes", "new-client"];
  for (const [i, step] of steps.entries()) {
    await both(`gmail-guide-${i + 1}-${step}`);
    await next();
  }
  await both("gmail-guide-8-client");
  await js(`(() => { document.querySelector("#gmail-card [name=clientId]").value = "GOCSPX-sample"; document.querySelector("#gmail-card .gmail-form").requestSubmit(); })()`);
  await both("gmail-guide-8-client-errors");
  const client = "123456789012-example.apps.googleusercontent.com";
  const saved: GmailStatus = { ...none, clientId: client, profiles: two.map((p) => ({ ...p, clientId: client })) };
  ui.send("gmail:status", saved);
  await both("gmail-guide-8-client-saved");
  await js(`document.querySelector("#gmail-card .gmail-form .gmail-actions .primary").click()`);
  await both("gmail-guide-9-connect");
  await js(`document.querySelector("#gmail-card .guide-help").open = true`);
  await both("gmail-guide-9-connect-help");
  await js(`document.querySelector("#gmail-card .guide-help").open = false`);
  ui.send("gmail:status", { ...saved, connecting: true });
  await both("gmail-guide-9-signing-in");
  // Signed in to another address's Gmail: the step says so, and stays.
  ui.send("gmail:status", { ...saved, connected: true, account: jr, mismatch: true });
  await both("gmail-guide-9-mismatch");
  const samConnected = row("p1", "Sam Sample", { inUse: true, clientId: client, connected: true, account: sam, address: sam });
  ui.send("gmail:status", { ...saved, connected: true, account: sam, profiles: [samConnected, row("p2", "Sam Jr", { clientId: client, address: jr })] });
  await both("gmail-guide-10-done");
  await next();
  await both("gmail-card-connected");
  // Each profile's Gmail: one connected, one not, one whose Gmail isn't its address, one Google ended.
  const four = [
    samConnected,
    row("p2", "Sam Jr", { clientId: client, address: jr }),
    row("p3", "Alex", { clientId: client, connected: true, account: sam, address: "alex.sample@example.com", mismatch: true }),
    row("p4", "Riley", { clientId: client, account: "riley.sample@gmail.com", address: "riley.sample@gmail.com", ended: true }),
  ];
  ui.send("gmail:status", { ...saved, connected: true, account: sam, profiles: four });
  await both("gmail-card-profiles");
  ui.send("gmail:status", { ...saved, connected: true, account: sam, connecting: true, profiles: four.map((p) => (p.id === "p2" ? { ...p, connecting: true } : p)) });
  await both("gmail-card-signing-in-other");
  // The profile in use's own: its Gmail isn't the address it signs up with, then Google ended it.
  const asJr = (over: Partial<GmailProfile>) => four.map((p) => ({ ...p, inUse: p.id === "p2", ...(p.id === "p2" ? over : {}) }));
  ui.send("gmail:status", { ...saved, address: jr, connected: true, account: sam, mismatch: true, profiles: asJr({ connected: true, account: sam, mismatch: true }) });
  await both("gmail-card-mismatch");
  ui.send("gmail:status", { ...saved, address: jr, account: jr, ended: true, profiles: asJr({ account: jr, ended: true }) });
  await both("gmail-card-ended");
  ui.send("gmail:status", saved);
  await both("gmail-card-not-connected");
  ui.send("gmail:status", { ...NO_GMAIL, clientId: client });
  await both("gmail-card-not-connected-one");
  ui.send("gmail:status", NO_GMAIL);
}

/**
 * The Inbox cleanup card under a connected Gmail card, each of its states pushed as the main
 * process would, with made-up sites and senders; nothing is saved, read or sent.
 */
async function snapshotInboxCleanup(both: (name: string) => Promise<void>): Promise<void> {
  const ui = sidebar.webContents;
  const js = (code: string) => inSnapshotPage(code);
  ui.send("gmail:status", { ...NO_GMAIL, clientId: "123456789012-example.apps.googleusercontent.com", connected: true, account: "sam.sample@gmail.com", connecting: false });
  // The card asks for its view again as Gmail's changes: the pushed ones below come after that answer.
  await new Promise((resolve) => setTimeout(resolve, 500));
  const top = () => js(`document.querySelector(".sidebar").scrollTop = 0; document.getElementById("gmail-card").scrollIntoView({ block: "start" })`);
  const now = Date.now();
  const iso = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
  const off: InboxCleanupView = { on: false, withSchedule: false, connected: true, going: null, last: null, sites: [] };
  ui.send("inbox:status", off);
  await top();
  await both("inbox-off");
  ui.send("inbox:status", { ...off, on: true });
  await top();
  await both("inbox-on");
  const sender = (domain: string, state: SenderUnsubscribe["state"], over: Partial<SenderUnsubscribe> = {}): SenderUnsubscribe => ({ domain, state, at: iso(30), attempts: 1, ...over });
  const sites: InboxCleanupView["sites"] = [
    { id: "a", name: "Aaptiv", senders: [sender("email.aaptiv.com", "unsubscribed", { how: "one-click" })] },
    { id: "b", name: "Barnes & Noble Membership Rewards", senders: [sender("bn.com", "unsubscribed", { how: "page" }), sender("email.bn.com", "unsubscribed", { how: "one-click" })] },
    { id: "c", name: "Crate & Barrel", senders: [sender("crateandbarrel.com", "needs-you", { why: "Its unsubscribe page asks you to sign in. Unsubscribe from one of its emails." })] },
    { id: "d", name: "Dick's Sporting Goods", senders: [sender("e.dcsg.com", "unsubscribed", { how: "one-click" })] },
    { id: "e", name: "Eventbrite", senders: [sender("eventbrite.com", "failed", { why: "Its sender answered 503." })] },
    { id: "f", name: "Fandango", senders: [sender("fandango.com", "needs-you", { why: "It unsubscribes only by email. In Gmail, open one of its emails and click Unsubscribe by its name." })] },
  ];
  ui.send("inbox:status", { ...off, on: true, withSchedule: true, going: { done: 12, total: 40, stopping: false }, last: { by: "you", startedAt: iso(3), checked: 12, sites: 40, unsubscribed: 3, needsYou: 1, failed: 0 }, sites });
  await top();
  await both("inbox-going");
  const last: CleanupSummary = { by: "schedule", startedAt: iso(40), endedAt: iso(31), checked: 40, sites: 40, unsubscribed: 4, needsYou: 2, failed: 1 };
  ui.send("inbox:status", { ...off, on: true, withSchedule: true, last, sites });
  await top();
  await both("inbox-done");
  await js(`document.querySelector("#inbox-card .inbox-sites").open = true`);
  await js(`document.getElementById("inbox-card").scrollIntoView({ block: "start" })`);
  await both("inbox-done-sites");
  ui.send("inbox:status", { ...off, on: true, last: { ...last, by: "you", checked: 17, unsubscribed: 2, needsYou: 0, failed: 0, note: "Google ended this profile's Gmail connection, so your email wasn't read. Google does this 7 days after connecting, for an app in testing mode. Click Reconnect Gmail on the Gmail codes card." }, sites: sites.slice(0, 2) });
  await top();
  await both("inbox-stopped");
  ui.send("inbox:status", { ...off, on: true, connected: false });
  ui.send("gmail:status", { ...NO_GMAIL, clientId: "123456789012-example.apps.googleusercontent.com", connected: false, account: null, connecting: false });
  await new Promise((resolve) => setTimeout(resolve, 500));
  ui.send("inbox:status", { ...off, on: true, connected: false });
  await top();
  await both("inbox-not-connected");
  ui.send("gmail:status", { ...NO_GMAIL, clientId: "", connected: false, account: null, connecting: false });
}

/**
 * The sign-in screen (snapshotGateScreens), then the Account card in each of its states, the
 * signed-in account as the main process would push it. The snapshot's own userData is signed out,
 * so nothing is sent but the forms' own checks.
 */
async function snapshotAccount(both: (name: string) => Promise<void>): Promise<void> {
  const ui = sidebar.webContents;
  const js = (code: string) => inSnapshotPage(code);
  const show = (view: Partial<AuthView>) => ui.send("auth:status", { available: true, email: null, step: null, terms: null, lastEmail: null, notice: null, emailChange: null, ...view } satisfies AuthView);
  const click = (text: string) => js(`[...document.querySelectorAll("#account-card button")].find((b) => b.textContent === ${JSON.stringify(text)}).click()`);
  await js(`document.querySelector(".sidebar").scrollTop = 0`);
  await snapshotGateScreens(both, show);
  show({ email: "sam@example.com", terms: "accepted" });
  await both("account-signed-in");
  // The account's status in each state, as GET /me would say it: the trial counted down, a paid
  // plan (Pro, and Run with its runs this month, and a run it couldn't charge), Pro switching to
  // Run, a payment that failed (in its grace, then paused), cancelled, each way of having ended,
  // and turned off, each with its buttons to Stripe's pages (either plan, a switch to the other,
  // Fix payment, Resubscribe, Manage, Update card, Confirm payment).
  const hour = 3_600_000;
  const plan = (view: Partial<PlanView>) => ui.send("plan:status", { state: "TRIAL", plan: "pro", maxProfiles: null, usage: null, role: null, testerEndsAt: null, businessPriceCents: null, businessEndsAt: null, allowed: true, reason: "trial", trialSignupsLeft: 27, trialSignups: 30, periodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, interval: null, ...view } satisfies PlanView);
  const paid = { trialSignupsLeft: null, trialSignups: null } as const;
  plan({});
  // A new account may still enter a friend's referral code, until it chooses a plan.
  ui.send("rewards:status", { state: "ready", referral: { code: "K7Q2M9XD", link: "https://d1example.cloudfront.net/billing/refer.html?code=K7Q2M9XD", referrals: 0, earnedCents: 0, creditCents: 0 }, referredBy: null, canEnterCode: true, promotion: null, canRedeem: false, notice: null } satisfies RewardsView);
  await both("account-status-trial");
  await click("Have a referral code?");
  await js(`document.querySelector("#account-card [name=referral-code]").value = "K7Q2M9XD"`);
  await both("account-referral-entering");
  await click("Cancel");
  plan({ trialSignupsLeft: 2 });
  await both("account-status-trial-few-left");
  plan({ trialSignupsLeft: 0 });
  await both("account-status-trial-used-up");
  plan({ ...paid, state: "ACTIVE", plan: "pro", reason: "subscription_active", periodEnd: new Date(Date.now() + 20 * 24 * hour).toISOString() });
  await both("account-status-active");
  // Pro's Switch to the other interval, with what it comes to now, as GET /billing/switch quotes it (dev's
  // preview, 10 days into a month and 30 days into a year): the card asks again as a plan moves interval.
  const quoted = (quote: SwitchQuoteView, view: Partial<PlanView>) => {
    if (snapshotAnswers) snapshotAnswers.quote = quote;
    plan({ ...paid, state: "ACTIVE", plan: "pro", reason: "subscription_active", ...view });
  };
  quoted({ interval: "year", priceCents: 69900, unusedCents: 13481, dueCents: 56419, creditCents: 0, renewsAt: new Date(Date.now() + 365 * 24 * hour).toISOString(), at: new Date().toISOString() }, { interval: "month", periodEnd: new Date(Date.now() + 21 * 24 * hour).toISOString() });
  await both("account-status-active-switch-quoted");
  plan({ ...paid, state: "ACTIVE", plan: "pro", reason: "subscription_active", interval: "year", periodEnd: new Date(Date.now() + 340 * 24 * hour).toISOString() });
  await both("account-status-active-yearly");
  quoted({ interval: "month", priceCents: 19900, unusedCents: 64155, dueCents: 0, creditCents: 44255, renewsAt: new Date(Date.now() + 30 * 24 * hour).toISOString(), at: new Date().toISOString() }, { interval: "year", periodEnd: new Date(Date.now() + 335 * 24 * hour).toISOString() });
  await both("account-status-active-yearly-switch-quoted");
  if (snapshotAnswers) snapshotAnswers.quote = null;
  // A discount on Pro's renewals: a free year the owner gave, and a promo code's 20% off for three months.
  const renews = new Date(Date.now() + 27 * 24 * hour);
  const later = (months: number) => new Date(Date.UTC(renews.getUTCFullYear(), renews.getUTCMonth() + months, renews.getUTCDate(), renews.getUTCHours())).toISOString();
  plan({ ...paid, state: "ACTIVE", plan: "pro", reason: "subscription_active", interval: "month", periodEnd: renews.toISOString(), discount: { percentOff: 100, amountOffCents: null, until: later(12) }, nextChargeCents: 0 });
  await both("account-status-active-free-year");
  plan({ ...paid, state: "ACTIVE", plan: "pro", reason: "subscription_active", interval: "month", periodEnd: renews.toISOString(), discount: { percentOff: 20, amountOffCents: null, until: later(3) }, nextChargeCents: 15920 });
  await both("account-status-active-discounted");
  // The account's data: Download and Delete account, deleting asked first, the profiles kept or not.
  await click("Delete account");
  await js(`document.querySelector("#account-card [name=delete-password]").value = "correct-horse-battery"`);
  await both("account-delete-confirm");
  await js(`document.querySelector("#account-card [name=delete-profiles]").click()`);
  await both("account-delete-keep-profiles");
  await click("Cancel");
  const run = { ...paid, state: "ACTIVE", plan: "run", reason: "subscription_active", usage: { runs: 2, centsPerRun: 5000 } } as const;
  plan(run);
  await both("account-status-active-run");
  // The referral link and its credits, and Run's promo code: entered under its line, then applied.
  const rewards = (view: Partial<RewardsView>) => ui.send("rewards:status", { state: "ready", referral: { code: "K7Q2M9XD", link: "https://d1example.cloudfront.net/billing/refer.html?code=K7Q2M9XD", referrals: 0, earnedCents: 0, creditCents: 0 }, referredBy: null, canEnterCode: false, promotion: null, canRedeem: true, notice: null, ...view } satisfies RewardsView);
  rewards({});
  await both("account-run-referral");
  await click("Have a promo code?");
  await js(`document.querySelector("#account-card [name=promotion-code]").value = "spring20"`);
  await both("account-run-promo-entering");
  await click("Cancel");
  rewards({ promotion: { code: "SPRING20", words: "20% off your next run" }, canRedeem: false, notice: "SPRING20 applied: 20% off your next run.", referral: { code: "K7Q2M9XD", link: "https://d1example.cloudfront.net/billing/refer.html?code=K7Q2M9XD", referrals: 2, earnedCents: 10000, creditCents: 5000 } });
  plan({ ...run, usage: { runs: 3, centsPerRun: 5000, chargedCents: 9050 } });
  await both("account-run-promo-credits");
  rewards({ canRedeem: false });
  // A run Run couldn't charge: the card refused, or its bank asking to confirm the payment.
  const payment = (view: RunPaymentView | null) => ui.send("runs:payment", view);
  payment({ kind: "declined", title: "Card declined", text: "Your card has insufficient funds, so nothing was charged. Update your card, then start the run again.", action: "update-card" });
  await both("account-run-declined");
  payment({ kind: "authentication", title: "Confirm this run's payment", text: "Your card's bank asks you to confirm this payment. Confirm it on Stripe's page, then start the run again: it starts on the payment you confirmed.", action: "confirm-payment" });
  await both("account-run-confirm-payment");
  payment(null);
  plan({ ...paid, state: "CANCELLED", plan: "pro", reason: "cancelled_until_period_end", periodEnd: new Date(Date.now() + 12 * 24 * hour).toISOString(), cancelAtPeriodEnd: true, followedBy: "run" });
  await both("account-status-switching-to-run");
  plan({ ...paid, state: "PAST_DUE", reason: "past_due_grace", periodEnd: new Date(Date.now() - hour).toISOString(), graceEndsAt: new Date(Date.now() + 52 * hour).toISOString() });
  await both("account-status-past-due");
  plan({ ...paid, state: "PAST_DUE", allowed: false, reason: "payment_past_due", graceEndsAt: new Date(Date.now() - hour).toISOString() });
  await both("account-status-paused");
  plan({ ...paid, state: "CANCELLED", reason: "cancelled_until_period_end", periodEnd: new Date(Date.now() + 12 * 24 * hour).toISOString(), cancelAtPeriodEnd: true });
  await both("account-status-cancelled");
  plan({ state: "EXPIRED", allowed: false, reason: "trial_ended", trialSignupsLeft: 0 });
  await both("account-status-trial-ended");
  plan({ ...paid, state: "EXPIRED", allowed: false, reason: "subscription_ended", periodEnd: new Date(Date.now() - 3 * 24 * hour).toISOString() });
  await both("account-status-subscription-ended");
  plan({ ...paid, state: "EXPIRED", plan: null, allowed: false, reason: "trial_used_on_this_computer" });
  await both("account-status-trial-used");
  plan({ ...paid, state: "EXPIRED", plan: null, allowed: false, reason: "computer_unidentified" });
  await both("account-status-unidentified");
  plan({ ...paid, state: "DISABLED", plan: null, allowed: false, reason: "account_disabled" });
  await both("account-status-disabled");
  // This computer among the account's, as the main process would push it: the plan's computers all
  // in use, removing one, and in use, with the list opened. A new plan has the card ask for the
  // computers again, which the signed-out snapshot answers with none: each is pushed after that.
  const settle = () => new Promise((resolve) => setTimeout(resolve, 300));
  plan({});
  await settle();
  const day = 86_400_000;
  const mac = { installationId: "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b", label: "Sam's MacBook Pro", platform: "darwin", status: "ACTIVE", current: false, lastSeenAt: new Date(Date.now() - 2 * day).toISOString() } as const;
  const pc = { installationId: "1c6b5f8e-4d2e-4f3a-8b9c-8d7e6f5a4b3c", label: "SAMS-WORK-PC", platform: "win32", status: "ACTIVE", current: false, lastSeenAt: new Date(Date.now() - 3 * 3_600_000).toISOString() } as const;
  const devices = (view: Partial<DevicesView>) => ui.send("devices:status", { state: "active", devices: [], limits: { maxDevices: 2, used: 2, swapsPer30Days: 2, swapsLeft: 1, nextSwapAt: null }, problem: null, notice: null, ...view } satisfies DevicesView);
  devices({ state: "limit", devices: [mac, pc] });
  await both("account-device-limit");
  plan(run);
  await settle();
  devices({ state: "limit", devices: [mac], limits: { maxDevices: 1, used: 1, swapsPer30Days: 2, swapsLeft: 0, nextSwapAt: new Date(Date.now() + 9 * 24 * hour).toISOString() } });
  await both("account-device-limit-run");
  plan({});
  await settle();
  devices({ state: "limit", devices: [mac, pc] });
  await js(`[...document.querySelectorAll("#account-card .device .link")][0].click()`);
  await both("account-device-confirm");
  devices({ state: "active", devices: [{ ...mac, current: true }, pc], notice: "This computer is added to your account." });
  await both("account-devices");
  await click("Manage");
  await both("account-devices-manage");
  await click("Done");
  await snapshotSession(both);
  ui.send("profiles:claim", { profile: "Sam Sample", included: true, used: 1, max: null } satisfies ProfileClaimView);
  await both("account-claim");
  // Refused past a tester's 2 people, the one limit on people.
  plan({ state: "TESTER", plan: "pro", role: "tester", reason: "tester", maxProfiles: 2, testerEndsAt: new Date(2026, 11, 1).toISOString(), trialSignupsLeft: null, trialSignups: null });
  await settle();
  ui.send("profiles:claim", { profile: "Sam Jr", profileId: "jr", included: false, used: 2, max: 2, replaceable: true, swapsLeft: 2, swapsPer30Days: 2, nextSwapAt: null, tester: true } satisfies ProfileClaimView);
  await both("account-claim-refused");
  plan({});
  await settle();
  await snapshotOwner(both, { plan, devices, mac, pc });
}

/**
 * The sign-in screen (gate.ts) in each of its states: its forms opened as a user opens them, with
 * their own checks' problems, and Cognito's steps, the backend asked, the terms, the plan step and
 * a new account's trial as the main process would push them. Nothing is sent: the views only go to
 * the window, while the snapshot's own gate stays open.
 */
async function snapshotGateScreens(both: (name: string) => Promise<void>, show: (view: Partial<AuthView>) => void): Promise<void> {
  const ui = sidebar.webContents;
  const js = (code: string) => inSnapshotPage(code);
  const gate = (view: Partial<GateView>) => ui.send("gate:status", { state: "signed-out", offline: false, problem: null, ...view } satisfies GateView);
  const click = (text: string) => js(`[...document.querySelectorAll("#gate button")].find((b) => b.textContent === ${JSON.stringify(text)} && b.getClientRects().length).click()`);
  const type = (name: string, value: string) => js(`(() => { const i = document.querySelector("#gate [name=${name}]"); i.value = ${JSON.stringify(value)}; i.dispatchEvent(new Event("input")); })()`);
  const hour = 3_600_000;
  show({});
  gate({});
  await both("gate-sign-in");
  // Report a problem, signed out: sent with the installation's id alone.
  snapshotAnswers!.account = null;
  await click("Report a problem");
  await new Promise((resolve) => setTimeout(resolve, 500));
  await both("gate-report");
  await js(`document.querySelector(".report-dialog .secondary").click()`);
  snapshotAnswers!.account = "sam@example.com";
  await type("email", "sam@example.com");
  await click("Sign in");
  await both("gate-sign-in-error");
  await click("Forgot password?");
  await both("gate-forgot");
  await click("Back to sign in");
  await click("Create account");
  await type("email", "sam@example.com");
  await type("password", "short");
  await js(`document.querySelector("#gate button[type=submit]").click()`);
  await both("gate-sign-up-error");
  show({ step: { kind: "reset-password", email: "sam@example.com", sentTo: "s***@e***" } });
  await both("gate-reset");
  show({ step: { kind: "new-password", email: "sam@example.com" } });
  await both("gate-new-password");
  show({ step: { kind: "mfa", email: "sam@example.com" } });
  await both("gate-mfa");
  show({ notice: REMOVED_NOTICE, lastEmail: "sam@example.com" });
  await both("gate-device-removed");
  show({ email: "sam@example.com", terms: "unknown" });
  gate({ state: "checking" });
  await both("gate-checking");
  gate({ state: "checking", problem: UNREACHABLE });
  await both("gate-unreachable");
  show({ email: "sam@example.com", terms: "required" });
  gate({ state: "terms" });
  await both("gate-terms");
  show({ email: "sam@example.com", terms: "accepted" });
  const plan = (view: Partial<PlanView>) => ui.send("plan:status", { state: "TRIAL", plan: "pro", maxProfiles: null, usage: null, role: null, testerEndsAt: null, businessPriceCents: null, businessEndsAt: null, allowed: true, reason: "trial", trialSignupsLeft: 27, trialSignups: 30, periodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, interval: null, ...view } satisfies PlanView);
  gate({ state: "welcome" });
  plan({});
  await both("gate-welcome-trial");
  gate({ state: "plan" });
  plan({ state: "EXPIRED", allowed: false, reason: "trial_ended", trialSignupsLeft: 0 });
  await both("gate-plan-trial-ended");
  plan({ state: "PAST_DUE", allowed: false, reason: "payment_past_due", trialSignupsLeft: null, trialSignups: null, graceEndsAt: new Date(Date.now() - hour).toISOString() });
  await both("gate-plan-paused");
  // An account the owner invited to OneProfile Business: its checkout, at its own price, is all it is offered.
  plan({ state: "EXPIRED", plan: "business", maxProfiles: null, allowed: false, reason: "business_invited", businessPriceCents: 49900, trialSignupsLeft: null, trialSignups: null });
  await both("gate-plan-business-invited");
  // GET /me answered nothing of the account as the plan step asked: why, with Try again.
  plan({ state: "unknown", plan: null, allowed: false, reason: null, trialSignupsLeft: null, trialSignups: null, businessPriceCents: null });
  await both("gate-plan-unknown");
  gate({ state: "open" });
}

/**
 * The owner's account: its plan line, its computers with no limit, and the Admin view, which the
 * sidebar offers it alone, with its Testers and Business panels in each state as the main process
 * would push them, at the narrowest window too; then a tester's own account, and a Business one's. The snapshot is signed out, so the
 * panel's own asks answer nothing, and each state is pushed after them.
 */
async function snapshotOwner(
  both: (name: string) => Promise<void>,
  given: { plan: (view: Partial<PlanView>) => void; devices: (view: Partial<DevicesView>) => void; mac: DevicesView["devices"][number]; pc: DevicesView["devices"][number] },
): Promise<void> {
  const ui = sidebar.webContents;
  const js = (code: string) => inSnapshotPage(code);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 300));
  const { plan, devices, mac, pc } = given;
  const day = 86_400_000;
  const testers = (view: Partial<TestersView>) => ui.send("testers:status", { state: "ready", testers: [], problem: null, notice: null, issued: null, defaults: { maxProfiles: 2, maxDevices: 2 }, ...view } satisfies TestersView);
  const inTesters = (code: string) => js(`(() => { const card = document.getElementById("testers-card"); ${code} })()`);
  plan({ state: "OWNER", plan: null, role: "owner", reason: "owner", trialSignupsLeft: null, trialSignups: null });
  // The owner's account refers no one: GET /me says no referral for it.
  ui.send("rewards:status", { state: "unknown", referral: null, referredBy: null, canEnterCode: false, promotion: null, canRedeem: false, notice: null } satisfies RewardsView);
  await settle();
  const third = { ...pc, installationId: "2d7c6a9f-5e3f-4a4b-9cad-9e8f7a6b5c4d", label: "Test Mac mini", platform: "darwin", status: "ACTIVE", lastSeenAt: new Date(Date.now() - 6 * day).toISOString() } as const;
  devices({ state: "active", devices: [{ ...mac, current: true }, { ...pc, status: "ACTIVE" }, third], limits: { maxDevices: null, used: 3, swapsPer30Days: null, swapsLeft: null, nextSwapAt: null } });
  ui.send("profiles:claim", { profile: "Sam Sample", included: true, used: 3, max: null } satisfies ProfileClaimView);
  await settle();
  testers({});
  await both("account-owner");
  await js(`[...document.querySelectorAll("#account-card button")].find((b) => b.textContent === "Manage").click()`);
  await both("account-owner-devices");
  await js(`[...document.querySelectorAll("#account-card button")].find((b) => b.textContent === "Done").click()`);
  // A tester's own, none set: 2 people and 2 computers.
  const testerLimits = { maxProfiles: 2, maxDevices: 2, set: { maxProfiles: "plan", maxDevices: "plan" }, defaults: { maxProfiles: 2, maxDevices: 2 }, profiles: 0, computers: 0 } as const;
  const rows: TestersView["testers"] = [
    { userId: "7e57e700-0000-4000-8000-000000000001", email: "tess.tester@example.com", state: "ACTIVE", signedIn: false, grantedAt: new Date().toISOString(), endsAt: new Date(2026, 11, 1).toISOString(), cancelledAt: null, limits: { ...testerLimits, maxProfiles: 3, set: { maxProfiles: 3, maxDevices: "plan" }, profiles: 3, computers: 1 } },
    { userId: "7e57e700-0000-4000-8000-000000000002", email: "ollie.reviewer@example.com", state: "ACTIVE", signedIn: true, grantedAt: new Date(Date.now() - 3 * day).toISOString(), endsAt: null, cancelledAt: null, limits: { ...testerLimits, profiles: 1, computers: 2 } },
    { userId: "7e57e700-0000-4000-8000-000000000003", email: "a-very-long-address-for-the-list@contractors.example.com", state: "ENDED", signedIn: true, grantedAt: new Date(Date.now() - 20 * day).toISOString(), endsAt: new Date(Date.now() - 2 * day).toISOString(), cancelledAt: null, limits: null },
    { userId: "7e57e700-0000-4000-8000-000000000004", email: "mara@example.com", state: "CANCELLED", signedIn: true, grantedAt: new Date(Date.now() - 30 * day).toISOString(), endsAt: null, cancelledAt: new Date(Date.now() - 9 * day).toISOString(), limits: null },
  ];
  await js(`document.getElementById("admin-open").click()`);
  await settle();
  await snapshotAdminPanels(both, { js, settle });
  await js(`document.querySelector('.admin-nav-item[data-panel="testers"]').click()`);
  await settle();
  testers({ state: "unknown" });
  await both("admin-testers-loading");
  testers({});
  await both("admin-testers-empty");
  testers({ testers: rows, notice: "Invited tess.tester@example.com.", issued: { email: "tess.tester@example.com", password: "kQ7#vHn2-pXw9Rt4=mZa" } });
  await both("admin-testers-invited");
  testers({ testers: rows, notice: "ollie.reviewer@example.com already has an account: it's now a tester's, with its own password." });
  await both("admin-testers-granted");
  testers({ testers: rows });
  // A tester's limits, asked under its row: raised to 5, as the owner raises one at its 3.
  await inTesters(`[...card.querySelectorAll(".tester .link")].find((b) => b.textContent === "Limits").click();`);
  // Limits lists the testers again, which the signed-out snapshot answers with nothing: the list is pushed after it.
  await settle();
  testers({ testers: rows });
  await settle();
  await inTesters(`const s = card.querySelector("[name=row-limits-max-profiles]"); s.value = "5"; s.dispatchEvent(new Event("change"));`);
  await both("admin-testers-limits");
  await inTesters(`[...card.querySelectorAll(".row-ask button")].find((b) => b.textContent === "Cancel").click();`);
  // The invite with its limits chosen.
  await inTesters(`const s = card.querySelector("[name=tester-max-profiles]"); s.value = "3"; s.dispatchEvent(new Event("change"));`);
  await both("admin-testers-invite-limits");
  await inTesters(`const s = card.querySelector("[name=tester-max-profiles]"); s.value = "plan"; s.dispatchEvent(new Event("change"));`);
  await inTesters(`[...card.querySelectorAll(".tester .link")].filter((b) => b.textContent === "End access")[1].click();`);
  await both("admin-testers-cancel-confirm");
  await inTesters(`[...card.querySelectorAll("button")].find((b) => b.textContent === "Keep").click(); const i = card.querySelector("[name=tester-email]"); i.value = "not an email"; card.querySelector("form button[type=submit]").click();`);
  await both("admin-testers-invite-error");
  const bounds = sidebar.getBounds();
  sidebar.setBounds({ ...bounds, width: sidebar.getMinimumSize()[0]! });
  await both("admin-testers-narrow");
  sidebar.setBounds(bounds);
  testers({ state: "offline", testers: [], problem: "Can't reach OneProfile's server. Check your internet connection and try again." });
  await both("admin-testers-offline");

  // The Business panel: the invite, the accounts in each state, a price change and an end asked under their rows.
  const business = (view: Partial<BusinessPanelView>) => ui.send("business:status", { state: "ready", accounts: [], problem: null, notice: null, issued: null, defaults: { maxProfiles: null, maxDevices: null }, ...view } satisfies BusinessPanelView);
  // Business's own, none set: any number of each.
  const businessLimits = { maxProfiles: null, maxDevices: null, set: { maxProfiles: "plan", maxDevices: "plan" }, defaults: { maxProfiles: null, maxDevices: null }, profiles: 0, computers: 0 } as const;
  const inBusiness = (code: string) => js(`(() => { const card = document.getElementById("business-card"); ${code} })()`);
  await js(`document.querySelector('.admin-nav-item[data-panel="business"]').click()`);
  await settle();
  business({ state: "unknown" });
  await both("admin-business-loading");
  business({});
  await both("admin-business-empty");
  const accounts: BusinessPanelView["accounts"] = [
    { userId: "b0000000-0000-4000-8000-000000000001", email: "ops@acme-lending.example", state: "INVITED", signedIn: false, priceCents: 49900, note: "Acme Lending, 12 seats, agreed on the Oct 14 call", invitedAt: new Date().toISOString(), periodEnd: null, endedAt: null, endsAt: null, limits: { ...businessLimits } },
    { userId: "b0000000-0000-4000-8000-000000000002", email: "it@brightpath-credit.example", state: "ACTIVE", signedIn: true, priceCents: 125000, note: "BrightPath Credit", invitedAt: new Date(Date.now() - 10 * day).toISOString(), periodEnd: new Date(Date.now() + 20 * day).toISOString(), endedAt: null, endsAt: null, limits: { ...businessLimits, maxProfiles: 25, set: { maxProfiles: 25, maxDevices: "plan" }, profiles: 18, computers: 6 } },
    { userId: "b0000000-0000-4000-8000-000000000003", email: "billing@northwind-auto-finance-partners.example.com", state: "PAST_DUE", signedIn: true, priceCents: 29900, note: "", invitedAt: new Date(Date.now() - 40 * day).toISOString(), periodEnd: new Date(Date.now() - day).toISOString(), endedAt: null, endsAt: null, limits: { ...businessLimits, profiles: 9, computers: 4 } },
    { userId: "b0000000-0000-4000-8000-000000000004", email: "team@harbor-loans.example", state: "CANCELLED", signedIn: true, priceCents: 79900, note: "Harbor Loans: moving to their own tool", invitedAt: new Date(Date.now() - 50 * day).toISOString(), periodEnd: new Date(Date.now() + 12 * day).toISOString(), endedAt: new Date(Date.now() - 2 * day).toISOString(), endsAt: new Date(Date.now() + 12 * day).toISOString(), limits: { ...businessLimits, profiles: 5, computers: 2 } },
    { userId: "b0000000-0000-4000-8000-000000000005", email: "hello@summit-cu.example", state: "CANCELLED", signedIn: true, priceCents: 19900, note: "", invitedAt: new Date(Date.now() - 90 * day).toISOString(), periodEnd: null, endedAt: new Date(Date.now() - 30 * day).toISOString(), endsAt: new Date(Date.now() - 30 * day).toISOString(), limits: null },
  ];
  business({ accounts, notice: "Invited ops@acme-lending.example to Business.", issued: { email: "ops@acme-lending.example", password: "R4v#tQ9m-Lp2Xw7=nKs" } });
  await both("admin-business-invited");
  business({ accounts });
  await both("admin-business-list");
  await inBusiness(`[...card.querySelectorAll(".business-row .link")].filter((b) => b.textContent === "Change price")[1].click();`);
  await both("admin-business-price");
  await inBusiness(`[...card.querySelectorAll("button")].find((b) => b.textContent === "Keep").click(); [...card.querySelectorAll(".business-row .link")].filter((b) => b.textContent === "End access")[1].click();`);
  await both("admin-business-end-confirm");
  await inBusiness(`[...card.querySelectorAll("button")].find((b) => b.textContent === "Keep").click(); [...card.querySelectorAll(".business-row .link")].filter((b) => b.textContent === "End access")[0].click();`);
  await both("admin-business-end-invited");
  await inBusiness(`[...card.querySelectorAll("button")].find((b) => b.textContent === "Keep").click(); card.querySelector("[name=business-email]").value = "ops@new-lender.example"; card.querySelector("[name=business-price]").value = "0.50"; card.querySelector("form.business-form button[type=submit]").click();`);
  await both("admin-business-invite-error");
  sidebar.setBounds({ ...bounds, width: sidebar.getMinimumSize()[0]! });
  await both("admin-business-narrow");
  sidebar.setBounds(bounds);
  business({ state: "offline", accounts: [], problem: "Can't reach OneProfile's server. Check your internet connection and try again." });
  await both("admin-business-offline");

  // The Promotions panel: making a code, the codes in each state, an end asked under its row.
  const promotions = (view: Partial<PromotionsPanelView>) => ui.send("promotions:status", { state: "ready", promotions: [], problem: null, notice: null, ...view } satisfies PromotionsPanelView);
  const inPromotions = (code: string) => js(`(() => { const card = document.getElementById("promotions-card"); ${code} })()`);
  await js(`document.querySelector('.admin-nav-item[data-panel="promotions"]').click()`);
  await settle();
  promotions({ state: "unknown" });
  await both("admin-promotions-loading");
  promotions({});
  await both("admin-promotions-empty");
  const codes: PromotionsPanelView["promotions"] = [
    { id: "promo_1", code: "FIRSTMONTH20", percentOff: 20, amountOffCents: null, duration: "once", months: null, expiresAt: null, maxRedemptions: null, redemptions: 14, state: "ACTIVE", createdAt: new Date().toISOString() },
    { id: "promo_2", code: "SPRING10", percentOff: null, amountOffCents: 1000, duration: "repeating", months: 3, expiresAt: new Date(Date.now() + 40 * day).toISOString(), maxRedemptions: 100, redemptions: 37, state: "ACTIVE", createdAt: new Date(Date.now() - 2 * day).toISOString() },
    { id: "promo_3", code: "LAUNCH50", percentOff: 50, amountOffCents: null, duration: "once", months: null, expiresAt: null, maxRedemptions: 25, redemptions: 25, state: "USED_UP", createdAt: new Date(Date.now() - 20 * day).toISOString() },
    { id: "promo_4", code: "BETA", percentOff: 100, amountOffCents: null, duration: "once", months: null, expiresAt: new Date(Date.now() - 5 * day).toISOString(), maxRedemptions: null, redemptions: 3, state: "EXPIRED", createdAt: new Date(Date.now() - 60 * day).toISOString() },
  ];
  promotions({ promotions: codes, notice: "FIRSTMONTH20 made. Customers enter it at Pro's or Business's checkout, or under OneProfile Run on their Account card." });
  await both("admin-promotions-made");
  promotions({ promotions: codes });
  await inPromotions(`card.querySelector("[name=promotion-duration]").value = "repeating"; card.querySelector("[name=promotion-duration]").dispatchEvent(new Event("change"));`);
  await both("admin-promotions-list");
  await inPromotions(`[...card.querySelectorAll(".promotion-row .link")][1].click();`);
  await both("admin-promotions-end-confirm");
  await inPromotions(`[...card.querySelectorAll("button")].find((b) => b.textContent === "Keep").click(); card.querySelector("[name=promotion-code]").value = "no spaces"; card.querySelector("form.promotion-form button[type=submit]").click();`);
  await both("admin-promotions-make-error");
  sidebar.setBounds({ ...bounds, width: sidebar.getMinimumSize()[0]! });
  await both("admin-promotions-narrow");
  sidebar.setBounds(bounds);
  promotions({ state: "offline", promotions: [], problem: "Can't reach OneProfile's server. Check your internet connection and try again." });
  await both("admin-promotions-offline");
  await js(`document.getElementById("admin-close").click()`);
  await both("admin-closed");
  // A tester's own account: Pro through its last day, then over.
  plan({ state: "TESTER", plan: "pro", role: "tester", reason: "tester", testerEndsAt: new Date(2026, 11, 1).toISOString(), trialSignupsLeft: null, trialSignups: null });
  await settle();
  const tester: Partial<DevicesView> = { state: "active", devices: [{ ...mac, current: true }], limits: { maxDevices: 2, used: 1, swapsPer30Days: 2, swapsLeft: 2, nextSwapAt: null } };
  devices(tester);
  ui.send("profiles:claim", { profile: "Sam Sample", included: true, used: 1, max: 2 } satisfies ProfileClaimView);
  await both("account-tester");
  plan({ state: "EXPIRED", plan: null, role: null, allowed: false, reason: "tester_ended", trialSignupsLeft: null, trialSignups: null });
  await settle();
  devices(tester);
  await both("account-tester-ended");
  // A Business account's own: invited at its price, then on it with any number of computers, ending as the owner ended it, and ended.
  plan({ state: "EXPIRED", plan: "business", maxProfiles: null, role: null, allowed: false, reason: "business_invited", businessPriceCents: 49900, testerEndsAt: null, trialSignupsLeft: null, trialSignups: null });
  await settle();
  devices({ state: "unavailable", devices: [], limits: null });
  await both("account-business-invited");
  const renews = new Date(Date.now() + 30 * day).toISOString();
  plan({ state: "ACTIVE", plan: "business", maxProfiles: null, allowed: true, reason: "subscription_active", businessPriceCents: 49900, periodEnd: renews });
  await settle();
  devices({ state: "active", devices: [{ ...mac, current: true }, { ...pc, status: "ACTIVE" }, third], limits: { maxDevices: null, used: 3, swapsPer30Days: null, swapsLeft: null, nextSwapAt: null } });
  ui.send("profiles:claim", { profile: "Sam Sample", included: true, used: 7, max: null } satisfies ProfileClaimView);
  await both("account-business-active");
  plan({ state: "CANCELLED", plan: "business", maxProfiles: null, allowed: true, reason: "cancelled_until_period_end", businessPriceCents: 49900, periodEnd: renews, cancelAtPeriodEnd: true, businessEndsAt: renews });
  await settle();
  await both("account-business-ending");
  plan({ state: "EXPIRED", plan: "business", maxProfiles: null, allowed: false, reason: "business_ended", businessPriceCents: 49900, periodEnd: null, cancelAtPeriodEnd: false, businessEndsAt: new Date(Date.now() - day).toISOString() });
  await settle();
  devices({ state: "unavailable", devices: [], limits: null });
  await both("account-business-ended");
}

/**
 * The "In use on another computer" screen and the Account card's line for it, as the main process
 * would push the session: another computer has it, the screen closed, taken over from this one,
 * and back here. Nothing is sent.
 */
/**
 * The owner's Overview, Customers and Site requests panels in their states, answered by
 * snapshotAnswers (made-up figures, no backend), at the narrowest window too; then Suggest a site
 * in the Sites card, and offered by a search that found nothing.
 */
async function snapshotAdminPanels(both: (name: string) => Promise<void>, given: { js: (code: string) => Promise<unknown>; settle: () => Promise<unknown> }): Promise<void> {
  const answers = snapshotAnswers!;
  const { js, settle } = given;
  const day = 86_400_000;
  const nav = async (panel: string) => {
    await js(`document.querySelector('.admin-nav-item[data-panel="${panel}"]').click()`);
    await settle();
  };
  const ago = (days: number) => new Date(Date.now() - days * day).toISOString();
  const offline = { state: "offline", data: null, problem: "Can't reach OneProfile's server. Check your internet connection and try again." } as const;
  const counts = [0, 1, 0, 2, 1, 0, 0, 3, 1, 2, 0, 1, 4, 2, 1, 0, 2, 3, 1, 5, 2, 1, 0, 3, 2, 6, 3, 2, 4, 1];
  const figures: OverviewFigures = {
    total: 64,
    byState: { NEW: 4, TRIAL: 17, ACTIVE: 26, PAST_DUE: 1, CANCELLED: 2, INVITED: 1, EXPIRED: 9, DISABLED: 0, TESTER: 3, OWNER: 1 },
    byPlan: { trial: 17, pro: 18, run: 8, business: 3, tester: 3, owner: 1, none: 14 },
    newAccounts: counts.map((count, i) => ({ day: new Date(Date.now() - (29 - i) * day).toISOString().slice(0, 10), count })),
    monthlyCents: 16 * 19900 + 174800,
    pro: { subscriptions: 16, monthlyCents: 16 * 19900 },
    business: { subscriptions: 2, monthlyCents: 174800 },
    run: { month: new Date().toISOString().slice(0, 7), charges: 23, chargedCents: 115000 },
    amountsFrom: "stripe",
  };
  answers.overview = new Promise(() => undefined);
  await nav("customers");
  await nav("overview");
  await both("admin-overview-loading");
  answers.overview = { state: "ready", data: figures, problem: null };
  await nav("customers");
  await nav("overview");
  await both("admin-overview");
  const bounds = sidebar.getBounds();
  sidebar.setBounds({ ...bounds, width: sidebar.getMinimumSize()[0]! });
  await both("admin-overview-narrow");
  sidebar.setBounds(bounds);
  answers.overview = { state: "ready", data: { ...figures, amountsFrom: "backend", total: 0, byState: { ...figures.byState, ...Object.fromEntries(Object.keys(figures.byState).map((k) => [k, 0])) } as OverviewFigures["byState"], byPlan: Object.fromEntries(Object.keys(figures.byPlan).map((k) => [k, 0])) as OverviewFigures["byPlan"], newAccounts: figures.newAccounts.map((d) => ({ ...d, count: 0 })), monthlyCents: 0, pro: { subscriptions: 0, monthlyCents: 0 }, business: { subscriptions: 0, monthlyCents: 0 }, run: { ...figures.run, charges: 0, chargedCents: 0 } }, problem: null };
  await nav("customers");
  await nav("overview");
  await both("admin-overview-empty");
  answers.overview = offline;
  await nav("customers");
  await nav("overview");
  await both("admin-overview-offline");

  const started = [0, 0, 1, 0, 2, 1, 0, 0, 3, 1, 1, 0, 2, 4, 1, 0, 2, 3, 1, 2, 0, 1, 3, 2, 1, 4, 2, 0, 3, 2];
  const signups = [2, 4, 1, 3, 5, 2, 0, 6, 3, 2, 4, 1, 7, 3, 2, 0, 5, 4, 2, 8, 3, 2, 1, 6, 4, 9, 5, 3, 6, 2];
  const runs: RunsFigures = {
    days: started.map((count, i) => ({ day: new Date(Date.now() - (29 - i) * day).toISOString().slice(0, 10), runStarted: count, runRetries: i % 7 === 0 ? 1 : 0, runCharged: Math.max(0, count - (i % 9 === 0 ? 1 : 0)), trialSignups: signups[i]! })),
    totals: { runStarted: 42, runRetries: 5, runCharged: 39, chargedCents: 195000, refunded: 2, declined: 1, trialSignups: 105 },
  };
  answers.runs = new Promise(() => undefined);
  await nav("runs");
  await both("admin-runs-loading");
  answers.runs = { state: "ready", data: runs, problem: null };
  await nav("overview");
  await nav("runs");
  await both("admin-runs");
  await js(`(() => { const c = [...document.querySelectorAll("#runs-card .column")]; c[13].dispatchEvent(new MouseEvent("mouseenter")); })()`);
  await both("admin-runs-hover");
  sidebar.setBounds({ ...bounds, width: sidebar.getMinimumSize()[0]! });
  await both("admin-runs-narrow");
  sidebar.setBounds(bounds);
  answers.runs = offline;
  await nav("overview");
  await nav("runs");
  await both("admin-runs-offline");

  // Site problems: two sites worse than usual, then the week's most problems, by real sites' ids so their names show.
  const sample = (hours: number, kind: SiteOutcomeKind, category: SiteProblem, reason: string, platform = "darwin") => ({ at: new Date(Date.now() - hours * 3_600_000).toISOString(), kind, category, reason, appVersion: app.getVersion(), platform, catalog: "20261027T120000Z-3fa9c2b41d07" });
  const outcomes = (made: number, failed: number, skipped = 0, needsYou = 0, exists = 0, ready = 0) => ({ made, exists, ready, skipped, failed, needsYou });
  const ids = appSites().map((a) => a.id);
  const pick = (i: number) => ids[Math.min(i, ids.length - 1)] ?? `site-${i}`;
  const problems: SiteProblemsFigures = {
    test: false,
    since: new Date(Date.now() - 29 * day).toISOString().slice(0, 10),
    days: 30,
    totals: { ...outcomes(812, 64, 21, 38, 17), sites: 143 },
    sites: [
      { siteId: pick(7), name: null, file: `src/main/sites/${pick(7)}.ts`, week: outcomes(2, 9), recent: outcomes(1, 9), usual: outcomes(41, 2), recentRate: 0.1, usualRate: 0.95, changed: true, categories: [{ category: "page-changed", count: 8 }, { category: "timeout", count: 1 }], samples: [sample(2, "failed", "page-changed", 'Couldn\'t find the "…" button'), sample(5, "failed", "page-changed", "Couldn't find the email box", "win32"), sample(30, "failed", "timeout", "Timed out waiting for the site's form")], lastProblemAt: null },
      { siteId: pick(19), name: null, file: `src/main/sites/${pick(19)}.ts`, week: outcomes(6, 1, 4), recent: outcomes(2, 1, 4), usual: outcomes(30, 1), recentRate: 2 / 7, usualRate: 30 / 31, changed: true, categories: [{ category: "bot-check", count: 4 }, { category: "error", count: 1 }], samples: [sample(1, "skipped", "bot-check", "Please tick the box that says I'm not a robot, then click Continue in the sidebar")], lastProblemAt: null },
      { siteId: pick(3), name: null, file: `src/main/sites/${pick(3)}.ts`, week: outcomes(11, 6, 0, 2), recent: outcomes(5, 3), usual: outcomes(40, 18, 0, 5), recentRate: 5 / 8, usualRate: 40 / 63, changed: false, categories: [{ category: "network", count: 6 }, { category: "code", count: 2 }], samples: [sample(3, "failed", "network", "net::ERR_CONNECTION_TIMED_OUT at https://www.example.com"), sample(9, "needs-you", "code", "Enter the code the site emailed you, then click Continue in the sidebar")], lastProblemAt: null },
      { siteId: pick(42), name: null, file: `src/main/sites/${pick(42)}.ts`, week: outcomes(20, 0, 0, 3), recent: outcomes(8, 0, 0, 1), usual: outcomes(60, 0, 0, 6), recentRate: 8 / 9, usualRate: 60 / 66, changed: false, categories: [{ category: "question", count: 3 }], samples: [sample(20, "needs-you", "question", "Couldn't answer \"…\" from your profile")], lastProblemAt: null },
    ],
  };
  answers.siteProblems = new Promise(() => undefined);
  await nav("problems");
  await both("admin-problems-loading");
  answers.siteProblems = { state: "ready", data: problems, problem: null };
  await nav("runs");
  await nav("problems");
  await both("admin-problems");
  await js(`document.querySelector("#problems-card .problem-row .tester-action .link").click()`);
  await settle();
  await both("admin-problems-reasons");
  sidebar.setBounds({ ...bounds, width: sidebar.getMinimumSize()[0]! });
  await both("admin-problems-narrow");
  sidebar.setBounds(bounds);
  answers.siteProblems = { state: "ready", data: { ...problems, sites: [] }, problem: null };
  await nav("runs");
  await nav("problems");
  await both("admin-problems-empty");
  answers.siteProblems = offline;
  await nav("runs");
  await nav("problems");
  await both("admin-problems-offline");

  const customers: CustomerRow[] = [
    { userId: "c0000000-0000-4000-8000-000000000001", email: "jordan.lee@example.com", createdAt: ago(0), signedIn: true, state: "TRIAL", plan: "trial", computers: 1, lastSeenAt: ago(0), limits: { maxProfiles: null, maxDevices: 2, set: { maxProfiles: "plan", maxDevices: "plan" }, defaults: { maxProfiles: null, maxDevices: 2 }, profiles: 1, computers: 1 } },
    { userId: "c0000000-0000-4000-8000-000000000002", email: "priya.n@example.com", createdAt: ago(1), signedIn: true, state: "NEW", plan: "none", computers: 0, lastSeenAt: null, limits: null },
    { userId: "c0000000-0000-4000-8000-000000000003", email: "marcus.whitfield-longname@credit-builders.example.com", createdAt: ago(3), signedIn: true, state: "ACTIVE", plan: "pro", computers: 2, lastSeenAt: ago(1), limits: { maxProfiles: 5, maxDevices: 2, set: { maxProfiles: 5, maxDevices: "plan" }, defaults: { maxProfiles: null, maxDevices: 2 }, profiles: 4, computers: 2 } },
    { userId: "c0000000-0000-4000-8000-000000000004", email: "ana@example.com", createdAt: ago(6), signedIn: true, state: "ACTIVE", plan: "run", computers: 1, lastSeenAt: ago(2), limits: { maxProfiles: null, maxDevices: 1, set: { maxProfiles: "plan", maxDevices: "plan" }, defaults: { maxProfiles: null, maxDevices: 1 }, profiles: 3, computers: 1 } },
    { userId: "c0000000-0000-4000-8000-000000000005", email: "it@brightpath-credit.example", createdAt: ago(10), signedIn: true, state: "ACTIVE", plan: "business", computers: 6, lastSeenAt: ago(0), limits: { maxProfiles: 25, maxDevices: null, set: { maxProfiles: 25, maxDevices: "plan" }, defaults: { maxProfiles: null, maxDevices: null }, profiles: 18, computers: 6 } },
    { userId: "c0000000-0000-4000-8000-000000000006", email: "ops@acme-lending.example", createdAt: ago(12), signedIn: false, state: "INVITED", plan: "business", computers: 0, lastSeenAt: null, limits: { maxProfiles: null, maxDevices: null, set: { maxProfiles: "plan", maxDevices: "plan" }, defaults: { maxProfiles: null, maxDevices: null }, profiles: 0, computers: 0 } },
    { userId: "c0000000-0000-4000-8000-000000000007", email: "tess.tester@example.com", createdAt: ago(14), signedIn: true, state: "TESTER", plan: "tester", computers: 1, lastSeenAt: ago(4), limits: { maxProfiles: 3, maxDevices: 2, set: { maxProfiles: 3, maxDevices: "plan" }, defaults: { maxProfiles: 2, maxDevices: 2 }, profiles: 4, computers: 1 } },
    { userId: "c0000000-0000-4000-8000-000000000008", email: "sam.k@example.com", createdAt: ago(20), signedIn: true, state: "PAST_DUE", plan: "pro", computers: 1, lastSeenAt: ago(5), limits: { maxProfiles: null, maxDevices: 2, set: { maxProfiles: "plan", maxDevices: "plan" }, defaults: { maxProfiles: null, maxDevices: 2 }, profiles: 2, computers: 1 } },
    { userId: "c0000000-0000-4000-8000-000000000009", email: "lee.r@example.com", createdAt: ago(33), signedIn: true, state: "CANCELLED", plan: "pro", computers: 1, lastSeenAt: ago(9), limits: { maxProfiles: null, maxDevices: 2, set: { maxProfiles: "plan", maxDevices: "plan" }, defaults: { maxProfiles: null, maxDevices: 2 }, profiles: 1, computers: 1 } },
    { userId: "c0000000-0000-4000-8000-000000000010", email: "chris@example.com", createdAt: ago(41), signedIn: true, state: "EXPIRED", plan: "none", computers: 1, lastSeenAt: ago(30), limits: { maxProfiles: null, maxDevices: 2, set: { maxProfiles: "plan", maxDevices: "plan" }, defaults: { maxProfiles: null, maxDevices: 2 }, profiles: 1, computers: 1 } },
    { userId: "c0000000-0000-4000-8000-000000000011", email: "", createdAt: ago(60), signedIn: false, state: "EXPIRED", plan: "none", computers: 0, lastSeenAt: null, limits: null },
  ];
  answers.customers = new Promise(() => undefined);
  await nav("customers");
  await both("admin-customers-loading");
  answers.customers = { state: "ready", data: customers, problem: null };
  await nav("overview");
  await nav("customers");
  await both("admin-customers");
  // A customer's limits, asked under its row: lowered below the people it has, saying what that does.
  await js(`[...document.querySelectorAll("#customers-card .customer-row .link")].find((b) => b.textContent === "Limits").click()`);
  await js(`(() => { const s = document.querySelector("#customers-card [name=row-limits-max-profiles]"); s.value = "3"; s.dispatchEvent(new Event("change")); })()`);
  await both("admin-customers-limits");
  await js(`[...document.querySelectorAll("#customers-card .row-ask button")].find((b) => b.textContent === "Cancel").click()`);
  await js(`(() => { const i = document.querySelector("[name=customers-search]"); i.value = "example.com lee"; i.dispatchEvent(new Event("input")); })()`);
  await both("admin-customers-search");
  await js(`(() => { const i = document.querySelector("[name=customers-search]"); i.value = "nobody"; i.dispatchEvent(new Event("input")); })()`);
  await both("admin-customers-no-match");
  await js(`(() => { const i = document.querySelector("[name=customers-search]"); i.value = ""; i.dispatchEvent(new Event("input")); const s = document.querySelector("#customers-card .facet"); s.value = "pro"; s.dispatchEvent(new Event("change")); })()`);
  await both("admin-customers-plan");
  sidebar.setBounds({ ...bounds, width: sidebar.getMinimumSize()[0]! });
  await both("admin-customers-narrow");
  sidebar.setBounds(bounds);
  answers.customers = offline;
  await nav("overview");
  await nav("customers");
  await both("admin-customers-offline");

  const requests: SiteRequestRow[] = [
    {
      domain: "acme-outdoor.com",
      name: "Acme Outdoor",
      status: "new",
      count: 3,
      firstAt: ago(9),
      lastAt: ago(1),
      requests: [
        { userId: "c0000000-0000-4000-8000-000000000001", email: "jordan.lee@example.com", name: "Acme Outdoor", url: "https://www.acme-outdoor.com/account/register", note: "Their store card has 10% off the first order.", at: ago(1) },
        { userId: "c0000000-0000-4000-8000-000000000003", email: "marcus.whitfield-longname@credit-builders.example.com", name: "Acme", url: "https://acme-outdoor.com/", note: "", at: ago(4) },
        { userId: "c0000000-0000-4000-8000-000000000004", email: "ana@example.com", name: "ACME outdoor gear", url: "https://acme-outdoor.com/signup", note: "", at: ago(9) },
      ],
    },
    { domain: "boltbikes.example", name: "Bolt Bikes", status: "planned", count: 2, firstAt: ago(15), lastAt: ago(3), requests: [] },
    { domain: "northwind-credit-union.example.org", name: "Northwind Credit Union: Visa Platinum prequalification", status: "new", count: 1, firstAt: ago(2), lastAt: ago(2), requests: [] },
    { domain: "fernleaf.example", name: "Fernleaf Books", status: "added", count: 1, firstAt: ago(25), lastAt: ago(25), requests: [] },
    { domain: "quickloans.example", name: "Quick Loans", status: "declined", count: 1, firstAt: ago(30), lastAt: ago(30), requests: [] },
  ];
  answers.requests = new Promise(() => undefined);
  await nav("requests");
  await both("admin-requests-loading");
  answers.requests = { state: "ready", data: [], problem: null };
  await nav("overview");
  await nav("requests");
  await both("admin-requests-empty");
  answers.requests = { state: "ready", data: requests, problem: null };
  await nav("overview");
  await nav("requests");
  await both("admin-requests");
  await js(`[...document.querySelectorAll("#requests-card .request-row .link")][0].click()`);
  await both("admin-requests-open");
  await js(`[...document.querySelectorAll("#requests-card .chip")][1].click()`);
  await both("admin-requests-new");
  sidebar.setBounds({ ...bounds, width: sidebar.getMinimumSize()[0]! });
  await both("admin-requests-narrow");
  sidebar.setBounds(bounds);
  answers.requests = offline;
  await nav("overview");
  await nav("requests");
  await both("admin-requests-offline");
  answers.requests = { state: "ready", data: requests, problem: null };

  // The problems customers reported: loading, none yet, the list, one read whole, and an unreachable server.
  const reports: ReportRow[] = [
    { reportId: "3f2a9c1b-0000-4000-8000-000000000001", at: ago(0.02), email: "jordan.lee@example.com", signedIn: true, version: "1.2.9", environment: "prod", platform: "darwin", os: "macOS 15.6", note: "The Acme sign-up stopped at the code step. Email me at [email]", bytes: 4210, logs: ["errors.log", "notice.log", "updates.log"] },
    { reportId: "8c41d7e0-0000-4000-8000-000000000002", at: ago(0.3), email: "", signedIn: false, version: "1.2.8", environment: "prod", platform: "win32", os: "Windows 10.0.26100", note: "The installer says OneProfile cannot be closed, even after a restart.", bytes: 9876, logs: ["errors.log", "updates.log", "install.log"] },
    { reportId: "b07e2a55-0000-4000-8000-000000000003", at: ago(2), email: "marcus.whitfield-longname@credit-builders.example.com", signedIn: true, version: "1.2.9", environment: "prod", platform: "win32", os: "Windows 10.0.22631", note: "", bytes: 1200, logs: ["updates.log"] },
    { reportId: "e5d9f310-0000-4000-8000-000000000004", at: ago(6), email: "", signedIn: true, version: "1.2.7", environment: "prod", platform: "darwin", os: "macOS 14.7.1", note: "Update required screen shows even after updating", bytes: 2048, logs: ["errors.log", "updates.log"] },
  ];
  const detail: ReportDetail = {
    reportId: reports[0]!.reportId,
    at: reports[0]!.at,
    received: "prod",
    userId: "c0000000-0000-4000-8000-000000000001",
    installationId: "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b",
    note: reports[0]!.note,
    app: { version: "1.2.9", environment: "prod", build: "customer", platform: "darwin", arch: "arm64", os: "macOS 15.6" },
    logs: [
      { name: "errors.log", text: `${ago(0.05)} WARNING acme-signup said: "[email] is already registered. Enter the code [number] we sent."\n${ago(0.04)} GET /sites couldn't reach the backend (ENOTFOUND)\n`, truncated: false },
      { name: "updates.log", text: `${ago(0.1)} Checking for update\n${ago(0.1)} Update for version 1.2.9 is not available (latest version: 1.2.9, downgrade is disallowed).\n`, truncated: true },
    ],
  };
  answers.reports = new Promise(() => undefined);
  await nav("reports");
  await both("admin-reports-loading");
  answers.reports = { state: "ready", data: [], problem: null };
  await nav("overview");
  await nav("reports");
  await both("admin-reports-empty");
  answers.reports = { state: "ready", data: reports, problem: null };
  answers.reportDetail = async () => detail;
  await nav("overview");
  await nav("reports");
  await both("admin-reports");
  await js(`document.querySelector("#reports-card .report-row .link").click()`);
  await settle();
  await js(`document.querySelector("#reports-card .report-log").open = true`);
  await both("admin-reports-open");
  sidebar.setBounds({ ...bounds, width: sidebar.getMinimumSize()[0]! });
  await both("admin-reports-narrow");
  sidebar.setBounds(bounds);
  answers.reports = offline;
  await nav("overview");
  await nav("reports");
  await both("admin-reports-offline");
  answers.reports = { state: "ready", data: reports, problem: null };

  // Suggest a site, from the Sites card: the form, a refusal, what was sent; and offered by a search that found nothing.
  await js(`document.getElementById("admin-close").click()`);
  await settle();
  await js(`document.getElementById("suggest-open").click()`);
  await both("sites-suggest");
  answers.suggest = async () => {
    throw new Error("You've suggested 5 sites today, the most for a day. You can suggest another Fri 2:30 PM.");
  };
  await js(`(() => { document.querySelector("[name=suggest-name]").value = "Acme Outdoor"; document.querySelector("[name=suggest-url]").value = "acme-outdoor.com/signup"; document.querySelector(".suggest-form button[type=submit]").click(); })()`);
  await settle();
  await both("sites-suggest-error");
  answers.suggest = async () => "Thanks. We'll look at adding acme-outdoor.com.";
  await js(`document.querySelector(".suggest-form button[type=submit]").click()`);
  await settle();
  await both("sites-suggest-sent");
  await js(`(() => { const i = document.getElementById("site-filter"); i.value = "acme outdoor"; i.dispatchEvent(new Event("input")); })()`);
  await settle();
  await both("sites-no-match-suggest");
  await js(`(() => { [...document.querySelectorAll("#sites-empty .link")].find((b) => b.textContent === "Suggest it as a site to add").click(); })()`);
  await both("sites-no-match-suggest-form");
  await js(`(() => { document.querySelector(".suggest-form .secondary").click(); const i = document.getElementById("site-filter"); i.value = ""; i.dispatchEvent(new Event("input")); })()`);
  await js(`document.getElementById("admin-open").click()`);
  await settle();
}

async function snapshotSession(both: (name: string) => Promise<void>): Promise<void> {
  const ui = sidebar.webContents;
  const minute = 60_000;
  const heldBy = { label: "SAMS-WORK-PC", platform: "win32", since: new Date(Date.now() - 95 * minute).toISOString(), lastSeenAt: new Date(Date.now() - minute).toISOString() };
  const session = (view: Partial<SessionView>) => ui.send("session:status", { state: "elsewhere", heldBy, screen: true, problem: null, notice: null, ...view } satisfies SessionView);
  ui.send("devices:status", { state: "active", devices: [], limits: { maxDevices: 2, used: 2, swapsPer30Days: 2, swapsLeft: 2, nextSwapAt: null }, problem: null, notice: null } satisfies DevicesView);
  session({});
  await both("session-in-use");
  session({ screen: false });
  await both("session-closed");
  session({ state: "taken-over", heldBy: { label: "Sam's MacBook Pro", platform: "darwin", since: new Date(Date.now() - 2 * minute).toISOString(), lastSeenAt: null }, screen: true });
  await both("session-taken-over");
  session({ state: "taken-over", heldBy: { label: "Sam's MacBook Pro", platform: "darwin", since: new Date(Date.now() - 2 * minute).toISOString(), lastSeenAt: null }, screen: false });
  await both("session-taken-over-closed");
  session({ state: "held", heldBy: null, screen: false, notice: "OneProfile is in use on this computer now." });
  await both("session-back-here");
  session({ state: "unknown", heldBy: null, screen: false });
}

/**
 * The window with the Overview filled in, for the product's own pictures (snapshotOverview,
 * snapshotAds): `person` saved as the profile in use and named `names[0]`, beside a second profile
 * `names[1]`, over the app's own sites with made-up outcomes (overviewFixture), signed in to a
 * made-up Pro account, each section's YOLO run finished, a health check passed this morning, Gmail
 * connected and a nightly schedule, pushed as the main process would; nothing runs. The window's
 * content is `size`, the first-run guide put away, the done sites listed. With `second`, the second
 * profile has its values saved too, so a YOLO run's Profiles can pick it.
 */
async function fillOverview(person: ProfileInput, names: [string, string], size: [number, number], second?: ProfileInput): Promise<void> {
  const ui = sidebar.webContents;
  const js = <T = unknown>(code: string) => inSnapshotPage<T>(code);
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  await saveProfile(person);
  // The site questions listed ahead of any run, answered as a user who has set up would have.
  const listed = (await loadProfile())?.siteQuestions ?? [];
  await saveProfile({ ...person, siteAnswers: listed.map((q) => ({ site: q.site, question: q.question, answer: q.answer || q.options?.[0] || "No" })) });
  const first = profileId();
  renameProfile(first, names[0]);
  addProfile(names[1], false);
  if (second) await saveProfile(second);
  switchProfile(first);
  sidebar.setContentSize(...size);
  ui.reload();
  await new Promise<void>((resolve) => ui.once("did-finish-load", () => resolve()));
  // Listed, or with every site done, all of them finished and left out of the list until shown.
  while (!(await js<boolean>(`!!document.querySelector("#sites .site") || !document.getElementById("show-finished-row").hidden`))) await sleep(50);
  const { sites, records } = fixture()!;
  const now = Date.now();
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  ui.send("auth:status", { available: true, email: person.email, step: null, terms: "accepted", lastEmail: null, notice: null, emailChange: null } satisfies AuthView);
  ui.send("plan:status", { state: "ACTIVE", plan: "pro", maxProfiles: null, usage: null, role: null, testerEndsAt: null, businessPriceCents: null, businessEndsAt: null, allowed: true, reason: "subscription_active", trialSignupsLeft: null, trialSignups: null, periodEnd: new Date(now + 19 * 86_400_000).toISOString(), cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, interval: null } satisfies PlanView);
  ui.send("gmail:status", { ...NO_GMAIL, clientId: "123456789012-example.apps.googleusercontent.com", connected: true, account: person.email, connecting: false });
  const checked = sites.map((s, i): HealthSite => ({ id: s.id, name: s.name, kind: s.kind, state: "checked", outcome: "passed", reason: "It reached its final step.", startedAt: at(420 - i / 10), endedAt: at(419 - i / 10) }));
  ui.send("health:status", { check: { startedAt: at(420), endedAt: at(230), stopping: false, full: true, concurrency: 3, sites: checked }, lastFull: at(230), due: false, offered: true } satisfies HealthView);
  // Each section's YOLO run, ended a while ago with every site tried: "Finished".
  for (const [i, section] of (["prequal", "signup", "simple", "quote"] as const).entries()) {
    const list = sites.filter((s) => inSection(s, section));
    const ended = 60 + i * 7;
    const run: YoloRun = {
      kind: section, test: false, startedAt: at(ended + list.length / 3), stopping: false, endedAt: at(ended),
      sites: list.map((s) => {
        const record = records[s.id];
        const state: YoloState = record?.done ? "done" : needsYou(record) ? "needs-user" : "failed";
        return { id: s.id, name: s.name, state, reason: record?.reason ?? "", startedAt: at(ended + 1), endedAt: at(ended) };
      }),
    };
    ui.send("yolo:status", run);
  }
  const [mine, theirs] = profilesView().profiles;
  const tonight = timeAfter("02:00", now);
  const schedule: Schedule = { sections: ["prequal", "signup"], profiles: [mine!.id, theirs!.id], time: "02:00", repeat: "daily", parallel: 3, savedAt: at(9 * 24 * 60) };
  const pass = (p: typeof mine, section: SiteSection, over: Partial<ScheduledPass>): ScheduledPass => ({ profile: p!.id, name: p!.name, section, state: "ended", ...over });
  ui.send("schedule:status", {
    schedule, next: new Date(tonight).toISOString(), openAtLogin: true, loginItems: true,
    last: { dueAt: new Date(tonight - 86_400_000).toISOString(), endedAt: new Date(tonight - 86_400_000 + 2 * 3_600_000).toISOString(), passes: [pass(mine, "prequal", { note: "Every site is done." }), pass(mine, "signup", { done: 14, needsYou: 2, failed: 1, retried: 2 }), pass(theirs, "prequal", { done: 6 }), pass(theirs, "signup", { done: 38, needsYou: 3, failed: 1, retried: 1 })] },
  } satisfies ScheduleView);
  // The first-run guide put away, the done sites listed, everything scrolled to the top.
  await js(`document.querySelector('[data-focus="guide:hide"]')?.click()`);
  await js(`(() => { const box = document.getElementById("show-finished"); if (!box.checked) box.click(); })()`);
  await js(`document.querySelector(".sidebar").scrollTop = 0; document.querySelector(".overview").scrollTop = 0`);
}

/**
 * Saves the window as it is, at twice its size, as `<name>.png` in `dir` (the window's debugger
 * attached; `tall`, its page laid out that many pixels high, for a dialog taller than the screen),
 * with the page's text, typed values and placeholders beside it (`<name>.txt`) to check for real
 * data. Resolves with that text.
 */
async function captureWindow(dir: string, name: string, tall?: number): Promise<string> {
  const ui = sidebar.webContents;
  const { width, height: shown } = sidebar.getContentBounds();
  const height = tall ?? shown;
  await ui.debugger.sendCommand("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: false });
  const { data } = (await ui.debugger.sendCommand("Page.captureScreenshot", { format: "png" })) as { data: string };
  await writeFile(path.join(dir, `${name}.png`), Buffer.from(data, "base64"));
  const text = await inSnapshotPage<string>(`[document.body.innerText, ...[...document.querySelectorAll("input, textarea")].flatMap((i) => [i.value, i.placeholder])].join("\\n")`);
  await writeFile(path.join(dir, `${name}.txt`), text);
  return text;
}

/**
 * `--snapshot <dir> --overview-shot`: the window with the Overview filled in, for the product's
 * own pictures: a made-up Pro account and two made-up profiles over the app's own sites
 * (fillOverview). Saved in Light and Dark at twice the window's size as overview-light.png and
 * overview-dark.png, each with the page's text beside it (overview-*.txt) to check for real data.
 */
async function snapshotOverview(dir: string): Promise<void> {
  const ui = sidebar.webContents;
  const js = <T = unknown>(code: string) => inSnapshotPage<T>(code);
  if (ui.isLoading()) await new Promise<void>((resolve) => ui.once("did-finish-load", () => resolve()));
  await mkdir(dir, { recursive: true });
  const joshuaArtz = { ...SAMPLE_PROFILE, firstName: "Joshua", lastName: "Artz", nameSuffix: "", dateOfBirth: "1988-04-12", ssn: "987654325", email: "joshua.artz@example.com", city: "Portland", state: "OR", zip: "97201" } as ProfileInput;
  await fillOverview(joshuaArtz, ["Joshua", "Maya"], [1300, 860]);
  ui.debugger.attach("1.3");
  try {
    for (const theme of ["light", "dark"]) {
      await js(`(() => { const t = document.getElementById("theme"); t.value = "${theme}"; t.dispatchEvent(new Event("change")); })()`);
      await new Promise((resolve) => setTimeout(resolve, 600));
      await captureWindow(dir, `overview-${theme}`);
    }
  } finally {
    ui.debugger.detach();
  }
  console.log(`SNAPSHOTS ${dir}`);
}

/**
 * A made-up YOLO run going on over `list`, at 6.2 sites a minute (snapshotAds, snapshotVideo): its
 * first `through` sites ended (a few needing John, for what `needing` says, or failed), the next 4
 * running, the rest queued. `through` may be part-way through a site, as a run is between two of them.
 */
function yoloGoingOn(list: Array<{ site: SiteInfo; section?: SiteSection }>, through: number, now: number, needing = "Check the box that says you're not a robot."): { startedAt: string; sites: YoloSite[] } {
  const perMinute = 6.2;
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const startedAgo = through / perMinute + 0.4;
  return {
    startedAt: at(startedAgo),
    sites: list.map(({ site, section }, i): YoloSite => {
      const state: YoloState = i < through ? (i % 97 === 41 ? "needs-user" : i % 211 === 17 ? "failed" : "done") : i < through + 4 ? "running" : "queued";
      const started = startedAgo - i / perMinute;
      return {
        id: site.id, name: site.name, state, reason: state === "done" ? "Sign-up sent." : state === "needs-user" ? needing : state === "failed" ? "Couldn't find the Create account button." : "",
        ...(section ? { section } : {}),
        ...(state === "queued" ? {} : { startedAt: at(started) }),
        ...(state === "queued" || state === "running" ? {} : { endedAt: at(started - 0.12) }),
      };
    }),
  };
}

/** The ledger as a made-up run (yoloGoingOn) has it meanwhile: its sites needing John (for what their reason says) or failed so, the running and queued ones not run yet. */
function ledgerAsRun(run: YoloSite[], now: number): void {
  const at = new Date(now - 60_000).toISOString();
  for (const s of run) {
    if (s.state === "done") continue;
    const record: SiteRecord | null = s.state === "needs-user" ? { state: "parked", done: false, reason: s.reason, at, need: needOf(s.reason) } : s.state === "failed" ? { state: "failed", done: false, reason: s.reason, at } : null;
    sidebar.webContents.send("ledger:update", s.id, record);
  }
}

/** The ad pictures' made-up person: SSN 987-65-4320, of the numbers the SSA keeps for advertising, and never shown. */
const JOHN_DOE = {
  ...SAMPLE_PROFILE, firstName: "John", lastName: "Doe", nameSuffix: "", dateOfBirth: "1985-06-15", ssn: "987654320", email: "john.doe@example.com", phone: "5555550123",
  addressLine1: "123 Main Street", city: "Springfield", state: "IL", zip: "62701", occupation: "Project manager", annualIncome: 72000, netAnnualIncome: 54000,
  accountPassword: "Maple-Harbor-2026",
} as ProfileInput;

/** The ad video's second made-up person, beside John: SSN 987-65-4321, of the same advertising numbers, and never shown. */
const JANE_DOE = { ...JOHN_DOE, firstName: "Jane", dateOfBirth: "1987-03-22", ssn: "987654321", email: "jane.doe@example.com" } as ProfileInput;

/** Puts the SSN out of the ad pictures and video: the profile card's line names the city alone, and the editor's SSN box says Saved. */
const HIDE_SSN = `(() => {
  for (const el of document.querySelectorAll("#profile-card .meta")) el.textContent = el.textContent.replace(/ · (SSN ending \\d{4}|No SSN saved)$/, "");
  for (const el of document.querySelectorAll("[name=ssn]")) if (/\\d/.test(el.placeholder)) el.placeholder = "Saved";
})()`;

/**
 * `--snapshot <dir> --ad-shots`: the product's advertising pictures, one for each feature, of a
 * made-up John Doe over the app's own sites, every one done on his profile (fillOverview), each
 * state pushed as the main process would; nothing runs and no backend is asked. Each is saved at
 * twice the window's size, in Light (and in Dark too, where both are named), with its text beside
 * it to check for real data. The SSN is never shown, not even its last four: the profile card's
 * line names the city alone and the editor's SSN box says Saved, in every picture, and a picture
 * whose text holds any of it fails the snapshot.
 */
async function snapshotAds(dir: string): Promise<void> {
  const ui = sidebar.webContents;
  const js = <T = unknown>(code: string) => inSnapshotPage<T>(code);
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  if (ui.isLoading()) await new Promise<void>((resolve) => ui.once("did-finish-load", () => resolve()));
  await mkdir(dir, { recursive: true });
  await fillOverview(JOHN_DOE, ["John", "Jane"], [1440, 900]);
  const { sites, records } = fixture()!;
  const now = Date.now();
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const hour = 3_600_000;
  const top = (id: string) => js(`document.querySelector(".sidebar").scrollTop = 0; document.getElementById(${JSON.stringify(id)}).scrollIntoView({ block: "start" })`);
  const shoot = async (name: string, themes: readonly ("light" | "dark")[] = ["light"], tall?: number) => {
    for (const theme of themes) {
      await js(`(() => { const t = document.getElementById("theme"); if (t.value !== "${theme}") { t.value = "${theme}"; t.dispatchEvent(new Event("change")); } })()`);
      await sleep(500);
      await js(HIDE_SSN);
      const text = await captureWindow(dir, themes.length > 1 ? `${name}-${theme}` : name, tall);
      if (/SSN ending|Ends in \d|987-?65-?432|\b4320\b/.test(text)) throw new Error(`The picture ${name} shows the SSN`);
    }
  };
  const plan = (view: Partial<PlanView>) => ui.send("plan:status", { state: "ACTIVE", plan: "pro", maxProfiles: null, usage: null, role: null, testerEndsAt: null, businessPriceCents: null, businessEndsAt: null, allowed: true, reason: "subscription_active", trialSignupsLeft: null, trialSignups: null, periodEnd: new Date(now + 19 * 86_400_000).toISOString(), cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, interval: "month", ...view } satisfies PlanView);
  ui.debugger.attach("1.3");
  try {
    await shoot("01-overview", ["light", "dark"]);
    // Each section's list, every site done, with its results: offers and approvals, accounts, quotes.
    for (const [i, tab] of (["prequal", "signup", "simple", "quote"] as const).entries()) {
      await js(`document.getElementById("tab-${tab}").click()`);
      await js(`(() => { const box = document.getElementById("show-finished"); if (!box.checked) box.click(); })()`);
      await top("sites-card");
      await shoot(`0${i + 2}-sites-${tab}`, tab === "simple" ? ["light", "dark"] : ["light"]);
    }

    await js(`document.getElementById("tab-prequal").click()`);
    await top("schedule-card");
    await shoot("09-schedule");
    await js(`document.getElementById("schedule-edit").click()`);
    await top("schedule-card");
    await shoot("09-schedule-form");
    await js(`document.querySelector("#schedule-form .secondary").click()`);

    // Profiles: the menu switching between them, and a new copy of John, his site answers with it.
    await js(`document.querySelector(".sidebar").scrollTop = 0; document.getElementById("profile-switch").click()`);
    await shoot("10-profiles");
    await js(`[...document.querySelectorAll("#profile-menu .menu-item")].find((b) => b.textContent.includes("New copy")).click()`);
    await shoot("11-profile-copy");
    await js(`document.querySelector("#profile-name-form .secondary").click()`);
    await js(`document.getElementById("profile-edit").click()`);
    await sleep(300);
    await js(`document.querySelector(".sidebar").scrollTop = 0`);
    await shoot("12-profile-editor");
    await js(`document.querySelector(".profile-form .secondary").click()`);

    // Encrypted cloud backup and sync: the line under the profile, and its settings.
    ui.send("backup:status", { state: "on", syncedAt: at(2), syncing: false, problem: null, conflicts: [] } satisfies BackupView);
    await sleep(300);
    await js(`document.querySelector(".sidebar").scrollTop = 0`);
    await shoot("13-backup");
    await js(`document.querySelector("#profile-backup button").click()`);
    await shoot("14-backup-settings");
    await js(`[...document.querySelectorAll("#profile-backup-panel button")].find((b) => b.textContent === "Done").click()`);

    // The Gmail setup guide, a step of it, then connected.
    const client = "123456789012-example.apps.googleusercontent.com";
    ui.send("gmail:status", { ...NO_GMAIL, clientId: "", connected: false, account: null, connecting: false });
    await sleep(300);
    await top("gmail-card");
    await js(`document.querySelector("#gmail-card .gmail-actions .primary").click()`);
    for (let i = 0; i < 3; i++) await js(`document.querySelector("#gmail-card .guide > .gmail-actions .primary").click()`);
    await top("gmail-card");
    await shoot("15-gmail-guide");
    await js(`[...document.querySelectorAll("#gmail-card button")].find((b) => b.textContent === "Close").click()`);
    ui.send("gmail:status", { ...NO_GMAIL, clientId: client, connected: true, account: JOHN_DOE.email, connecting: false });
    await sleep(300);
    await top("gmail-card");
    await shoot("16-gmail-connected");

    // Inbox cleanup, after a run: the senders it unsubscribed John from.
    const senders = sites.filter((s) => s.kind === "signup").slice(0, 7);
    const sender = (domain: string, state: SenderUnsubscribe["state"], over: Partial<SenderUnsubscribe> = {}): SenderUnsubscribe => ({ domain, state, at: at(30), attempts: 1, ...over });
    const cleaned: InboxCleanupView["sites"] = senders.map((s, i) => ({ id: s.id, name: s.name, senders: [i === 4 ? sender(`email.${s.domain}`, "needs-you", { why: "It unsubscribes only by email. In Gmail, open one of its emails and click Unsubscribe by its name." }) : sender(`email.${s.domain}`, "unsubscribed", { how: i % 2 ? "page" : "one-click" })] }));
    ui.send("inbox:status", { on: true, withSchedule: true, connected: true, going: null, last: { by: "schedule", startedAt: at(40), endedAt: at(31), checked: 212, sites: 212, unsubscribed: 6, needsYou: 1, failed: 0 }, sites: cleaned } satisfies InboxCleanupView);
    await sleep(300);
    await js(`document.querySelector("#inbox-card .inbox-sites").open = true`);
    await top("inbox-card");
    await shoot("17-inbox-cleanup");

    // The phone: pairing with its QR code, then paired, told when a YOLO run finishes.
    const url = "https://d1szvn61jilevt.cloudfront.net/phone/#pair=K7QM3XRD";
    const phone = (view: Partial<PhoneView>) => ui.send("phone:status", { state: "ready", remote: true, pairs: [], max: 5, pairing: null, connected: true, problem: null, ...view } satisfies PhoneView);
    phone({ pairing: { code: "K7QM-3XRD", url, qr: qrPath(qrCode(url)), expiresAt: new Date(now + 9 * 60_000).toISOString(), phase: "waiting" } });
    await sleep(300);
    await top("phone-card");
    await shoot("18-phone-pairing");
    phone({ pairs: [{ pairId: "Jd8x2Qm4Vt7Rk1Np5Ls9Wa", label: "iPhone", platform: "ios", pairedAt: at(3), online: true, notifications: true }] });
    await sleep(300);
    await top("phone-card");
    await shoot("19-phone-paired");

    // Account and plans: Pro monthly with its switch to yearly quoted, paying the difference; Run; the plans to choose from.
    snapshotAnswers!.quote = { interval: "year", priceCents: 69900, unusedCents: 12605, dueCents: 57295, creditCents: 0, renewsAt: new Date(now + 365 * 24 * hour).toISOString(), at: new Date().toISOString() };
    plan({});
    await sleep(500);
    await js(`document.querySelector(".sidebar").scrollTop = 0`);
    await shoot("20-account-pro");
    snapshotAnswers!.quote = null;
    plan({ plan: "run", usage: { runs: 3, centsPerRun: 5000 }, interval: null });
    await sleep(500);
    await js(`document.querySelector(".sidebar").scrollTop = 0`);
    await shoot("21-account-run");
    plan({});
    await sleep(300);
    await js(`[...document.querySelectorAll("#account-card button")].find((b) => b.textContent === "Delete account").click()`);
    await js(`document.querySelector(".sidebar").scrollTop = 0`);
    await shoot("22-delete-account");
    await js(`[...document.querySelectorAll("#account-card button")].find((b) => b.textContent === "Cancel").click()`);
    ui.send("gate:status", { state: "plan", offline: false, problem: null } satisfies GateView);
    plan({ state: "EXPIRED", allowed: false, reason: "trial_ended", trialSignupsLeft: 0, trialSignups: 30, periodEnd: null, interval: null });
    await sleep(500);
    await shoot("23-plans", ["light", "dark"]);
    ui.send("gate:status", { state: "open", offline: false, problem: null } satisfies GateView);
    plan({});
    await sleep(500);

    // What's new: the last three versions' notes, taller than the window, so laid out whole in a taller page.
    await ui.debugger.sendCommand("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1380, deviceScaleFactor: 2, mobile: false });
    ui.send("whats-new:show");
    await sleep(800);
    await shoot("24-whats-new", ["light"], 1380);
    await js(`document.getElementById("whats-new").close()`);

    // Report a problem, a note typed, sent with John's account.
    snapshotAnswers!.account = JOHN_DOE.email;
    await js(`document.querySelector(".sidebar").scrollTop = 0; document.getElementById("report-open").click()`);
    await sleep(500);
    await js(`(() => { const n = document.querySelector("[name=report-note]"); n.value = "A sign-up stopped at its code step. Could you take a look?"; n.dispatchEvent(new Event("input")); })()`);
    await sleep(300);
    await shoot("25-report-problem");
    await js(`document.querySelector(".report-dialog .secondary").click()`);

    // The owner's notice across the top: questions answered on Telegram.
    ui.send("notice:changed", TELEGRAM_NOTICE satisfies NoticeView);
    await sleep(500);
    await js(`document.querySelector(".sidebar").scrollTop = 0; document.querySelector(".overview").scrollTop = 0`);
    await shoot("26-notice");

    // YOLO last, as its sites' steps fill Activity. Its start: Everything, 4 sites at once, done ones taken again.
    ui.send("notice:changed", null);
    await sleep(300);
    await js(`document.getElementById("tab-signup").click(); document.getElementById("yolo").click()`);
    while (!(await js<boolean>(`!document.getElementById("yolo-confirm").hidden`))) await sleep(100);
    await js(`(() => { const pick = document.getElementById("yolo-scope-everything"); pick.checked = true; pick.dispatchEvent(new Event("change")); })()`);
    await sleep(300);
    await js(`(() => { const box = document.getElementById("yolo-include-done"); if (!box.closest("[hidden]") && !box.checked) box.click(); const p = document.getElementById("yolo-parallel"); p.value = String(Math.min(4, p.options.length)); p.dispatchEvent(new Event("change")); })()`);
    await sleep(300);
    await js(`document.querySelector(".sidebar").scrollTop = 0; document.getElementById("yolo-confirm").scrollIntoView({ block: "center" })`);
    await shoot("06-yolo-start");
    await js(`document.getElementById("yolo-cancel").click()`);
    const restore = (run: YoloSite[]) => {
      for (const s of run) if (s.state !== "done") ui.send("ledger:update", s.id, records[s.id]);
    };
    const steps = ["Page 2: 7 fields filled", "Page 1: 5 fields filled", "Checking the account was created", "Opening the sign-up page"];
    // A sign-up run going on: its live progress, pace and time left.
    const signups = sites.filter((s) => inSection(s, "signup"));
    const live = yoloGoingOn(signups.map((site) => ({ site })), 1412, now);
    ledgerAsRun(live.sites, now);
    // The sections' finished runs, which the run going on has overtaken, are left unsaid: a run with no sites says nothing.
    const unsaid = (section: SiteSection) => ui.send("yolo:status", { kind: section, test: false, startedAt: at(600), endedAt: at(600), stopping: false, sites: [] } satisfies YoloRun);
    unsaid("simple");
    ui.send("yolo:status", { kind: "signup", test: false, startedAt: live.startedAt, stopping: false, parallel: 4, sites: live.sites } satisfies YoloRun);
    live.sites.filter((s) => s.state === "running").forEach((s, i) => sendStatus(s.id, "running", steps[i]!));
    await sleep(500);
    await top("yolo-card");
    await shoot("07-yolo-live", ["light", "dark"]);
    restore(live.sites);
    // Everything: its simple sign-ups through, the other sign-ups going on, the prequalifications and quotes after them.
    const simple = sites.filter((s) => inSection(s, "simple"));
    const all = yoloGoingOn([
      ...simple.map((site) => ({ site, section: "simple" as const })),
      ...signups.filter((s) => !s.simple).map((site) => ({ site, section: "signup" as const })),
      ...sites.filter((s) => inSection(s, "quote")).map((site) => ({ site, section: "quote" as const })),
      ...sites.filter((s) => inSection(s, "prequal")).map((site) => ({ site, section: "prequal" as const })),
    ], simple.length + 96, now);
    ledgerAsRun(all.sites, now);
    for (const section of SITE_SECTIONS) unsaid(section);
    ui.send("yolo:status", { kind: EVERYTHING, test: false, startedAt: all.startedAt, stopping: false, parallel: 4, sites: all.sites } satisfies YoloRun);
    all.sites.filter((s) => s.state === "running").forEach((s, i) => sendStatus(s.id, "running", steps[i]!));
    await sleep(500);
    await top("yolo-card");
    await shoot("08-yolo-everything", ["light", "dark"]);
  } finally {
    ui.debugger.detach();
  }
  console.log(`SNAPSHOTS ${dir}`);
}

/** The frames a second of the ad video (snapshotVideo), as `--fps` says. */
const VIDEO_FPS = videoFps;

/**
 * The page's text that is on screen: each text node with any of it inside the window and inside
 * every box that clips it, and what the fields on screen show. Scrolled-away rows and closed
 * folds are left out; text under a dialog is kept.
 */
const ON_SCREEN_TEXT = `(() => {
  const seen = (el, r) => {
    let [x1, y1, x2, y2] = [Math.max(r.left, 0), Math.max(r.top, 0), Math.min(r.right, innerWidth), Math.min(r.bottom, innerHeight)];
    for (let at = el; at && x1 < x2 && y1 < y2; at = at.parentElement) {
      const s = getComputedStyle(at);
      if (s.visibility === "hidden" || s.opacity === "0") return false;
      if (s.overflowX !== "visible" || s.overflowY !== "visible") {
        const b = at.getBoundingClientRect();
        [x1, y1, x2, y2] = [Math.max(x1, b.left), Math.max(y1, b.top), Math.min(x2, b.right), Math.min(y2, b.bottom)];
      }
    }
    return x1 < x2 && y1 < y2;
  };
  const out = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const text = node.textContent.trim();
    if (!text || !node.parentElement) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    if ([...range.getClientRects()].some((r) => r.width > 0 && r.height > 0 && seen(node.parentElement, r))) out.push(text);
  }
  for (const field of document.querySelectorAll("input, textarea, select")) {
    if (!seen(field, field.getBoundingClientRect())) continue;
    out.push(field instanceof HTMLSelectElement ? field.selectedOptions[0]?.textContent ?? "" : field.value || field.placeholder);
  }
  return out.join("\\n");
})()`;

/**
 * `--snapshot <dir> --ad-shots --video [--fps <n>] [--scale <x>]`: the frames of a short ad video,
 * `frames/00000.jpg` on, at `--fps` a second (30 by default) and a 1600 x 900 window at `--scale`
 * times (1.2 by default, 1920 x 1080). John Doe's YOLO Everything run is set up with Jane's profile
 * beside his, 4 sites at once each, then goes on, its progress moving, and finishes out of view as
 * the window scrolls through the features: the sites, scheduled runs, profiles, Gmail codes, backup
 * and sync, inbox cleanup, the phone, the plans and Version history. The same made-up data as the
 * ad pictures (fillOverview), the full site list, each state pushed as the main process would;
 * nothing runs and no backend is asked. `thumbnail.png` is the run going on, and `chapters.json`
 * names each feature from the frame it starts on, for the video's captions. No bot check is shown:
 * the sites needing John need an emailed code, and the schedule form's note names a site that
 * needs you alone. The text on screen is checked every few frames, and kept as `text.txt`: the
 * video fails if it shows the SSN, a bank's or card issuer's name (a prequalification's site), or a
 * bot check. Made into the video with
 * `ffmpeg -framerate 30 -i frames/%05d.jpg -c:v libx264 -pix_fmt yuv420p -crf 18 video.mp4`.
 */
async function snapshotVideo(dir: string): Promise<void> {
  const ui = sidebar.webContents;
  const js = <T = unknown>(code: string) => inSnapshotPage<T>(code);
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  if (ui.isLoading()) await new Promise<void>((resolve) => ui.once("did-finish-load", () => resolve()));
  await mkdir(path.join(dir, "frames"), { recursive: true });
  await fillOverview(JOHN_DOE, ["John", "Jane"], [1600, 900], JANE_DOE);
  const { sites, records } = fixture()!;
  const [john, jane] = profilesView().profiles;
  const now = Date.now();
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const words = (list: string[]) => list.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const prequals = sites.filter((s) => s.kind === "prequal");
  const banned = new RegExp(`\\b(${words([...prequals.map((s) => s.name), ...prequals.map((s) => s.domain)])})\\b|\\b(bank|barclay\\w*|capital one|chase|citi\\w*|discover|wells fargo|american express|amex|mastercard|visa|synchrony|credit card|credit union|personal loan)\\b|SSN ending|Ends in \\d|987-?65-?432|\\b4320\\b|bot.?check|robot|captcha`, "i");
  const needing = "Enter the code the site emailed you.";
  // The schedule form's note without its bot check, which is one of the sites that need you.
  const noBotCheck = `(() => {
    for (const el of document.querySelectorAll("#schedule-form li")) el.textContent = el.textContent.replace("A bot check, or a site that needs you, stays as it is.", "A site that needs you stays as it is.");
  })()`;
  const shown: string[] = [];
  const problems: string[] = [];
  const send = (method: string, params?: object) => ui.debugger.sendCommand(method, params);
  let frames = 0;
  let last = Date.now();
  /** Each feature the video shows, from the frame it starts on. */
  const chapters: Array<{ frame: number; title: string }> = [];
  const chapter = (title: string) => chapters.push({ frame: frames, title });
  const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
  /** The boxes scrolling smoothly, a step each frame, from the frame `start` for `count` frames. */
  const glides: Array<{ box: string; from: number; to: number; start: number; count: number }> = [];
  /** Saves the window as the video's next frame, `still` (a name) as a PNG too; every few frames, checks the text on screen. */
  const frame = async (still?: string) => {
    for (const g of [...glides]) {
      const t = Math.min(1, (frames - g.start + 1) / g.count);
      await js(`document.querySelector(${JSON.stringify(g.box)}).scrollTo({ top: ${g.from + (g.to - g.from) * ease(t)}, behavior: "instant" })`);
      if (t === 1) glides.splice(glides.indexOf(g), 1);
    }
    await js(HIDE_SSN);
    await js(noBotCheck);
    await js(`new Promise((resolve) => requestAnimationFrame(() => resolve()))`);
    const { data } = (await send("Page.captureScreenshot", { format: "jpeg", quality: 94 })) as { data: string };
    await writeFile(path.join(dir, "frames", `${String(frames).padStart(5, "0")}.jpg`), Buffer.from(data, "base64"));
    if (still) {
      const { data: png } = (await send("Page.captureScreenshot", { format: "png" })) as { data: string };
      await writeFile(path.join(dir, `${still}.png`), Buffer.from(png, "base64"));
    }
    if (frames % Math.max(1, Math.round(VIDEO_FPS / 6)) === 0) {
      const text = await js<string>(ON_SCREEN_TEXT);
      shown.push(`# frame ${frames}\n${text}`);
      const hit = banned.exec(text);
      if (hit) problems.push(`frame ${frames}: "${hit[0]}"`);
    }
    frames++;
    // CSS transitions and animations kept to the video's time, however long a frame takes to save.
    const took = Date.now() - last;
    last = Date.now();
    await send("Animation.setPlaybackRate", { playbackRate: Math.min(1, 1000 / VIDEO_FPS / took) });
  };
  /** `seconds` of frames, `each` given how far through them each one is (0 to 1) ahead of it. */
  const play = async (seconds: number, each?: (t: number) => unknown) => {
    const count = Math.round(seconds * VIDEO_FPS);
    for (let i = 0; i < count; i++) {
      await each?.(count > 1 ? i / (count - 1) : 1);
      await frame();
    }
  };
  /**
   * Starts `box` scrolling smoothly over the next `seconds` of frames, to the element `to` names
   * the top of (12 px under the box's), or to its "top" or "bottom".
   */
  const glide = async (box: string, to: string, seconds: number) => {
    const [from, target] = await js<[number, number]>(`(() => {
      const box = document.querySelector(${JSON.stringify(box)});
      const to = ${JSON.stringify(to)};
      const el = document.getElementById(to);
      const target = to === "bottom" ? box.scrollHeight : el ? box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top - 12 : 0;
      return [box.scrollTop, Math.max(0, Math.min(target, box.scrollHeight - box.clientHeight))];
    })()`);
    glides.push({ box, from, to: target, start: frames, count: Math.max(1, Math.round(seconds * VIDEO_FPS)) });
  };
  /** Scrolls `box` as glide does, and plays its frames. */
  const scroll = async (box: string, to: string, seconds: number, during?: (t: number) => unknown) => {
    await glide(box, to, seconds);
    await play(seconds, during);
  };
  const sidebarTo = (to: string, seconds = 0.8, during?: (t: number) => unknown) => scroll(".sidebar", to, seconds, during);
  const plan = (view: Partial<PlanView>) => ui.send("plan:status", { state: "ACTIVE", plan: "pro", maxProfiles: null, usage: null, role: null, testerEndsAt: null, businessPriceCents: null, businessEndsAt: null, allowed: true, reason: "subscription_active", trialSignupsLeft: null, trialSignups: null, periodEnd: new Date(now + 19 * 86_400_000).toISOString(), cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, interval: "month", ...view } satisfies PlanView);
  plan({});
  ui.debugger.attach("1.3");
  try {
    await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: videoScale, mobile: false });
    await send("Animation.enable");
    // In Light, the sign-ups listed, not the prequalifications: their sites are banks and card issuers.
    await js(`(() => { const t = document.getElementById("theme"); t.value = "light"; t.dispatchEvent(new Event("change")); })()`);
    await js(`document.getElementById("tab-signup").click()`);
    await sleep(500);
    chapter("Overview: every site and how it went");
    await play(1.5);

    // YOLO Everything set up: every section in one run, done sites taken again, John's and Jane's
    // profiles at the same time, 4 sites at once each.
    await js(`document.getElementById("yolo").click()`);
    while (!(await js<boolean>(`!document.getElementById("yolo-confirm").hidden`))) await sleep(100);
    await js(`(() => { const pick = document.getElementById("yolo-scope-everything"); pick.checked = true; pick.dispatchEvent(new Event("change")); })()`);
    await js(`(() => { const box = document.getElementById("yolo-include-done"); if (!box.closest("[hidden]") && !box.checked) box.click(); const p = document.getElementById("yolo-parallel"); p.value = String(Math.min(4, p.options.length)); p.dispatchEvent(new Event("change")); })()`);
    await sleep(300);
    chapter("YOLO Everything: every section in one run");
    await sidebarTo("yolo-confirm");
    await play(1.4);
    // Jane ticked too, then each profile's share of Sites at once set to 4, as its choices re-render.
    chapter("Several profiles at once, sharing Sites at once");
    await js(`[...document.querySelectorAll("#yolo-profile-list input[type=checkbox]")].find((b) => !b.checked && !b.disabled)?.click()`);
    await play(0.8);
    for (let i = 0; i < 2; i++) {
      await js(`(() => { const s = document.querySelectorAll("#yolo-profile-list select")[${i}]; if (s && [...s.options].some((o) => o.value === "4")) { s.value = "4"; s.dispatchEvent(new Event("change")); } })()`);
      await play(0.5);
    }
    await sidebarTo("yolo-confirm", 0.4);
    await play(1.2);
    await js(`document.getElementById("yolo-cancel").click()`);

    // The run going on, John's and Jane's parts together: his simple sign-ups through, the other
    // sign-ups under way, 4 at once each, a site ended about every third of a second (sped up),
    // each running one of his through its steps.
    const signups = sites.filter((s) => inSection(s, "signup"));
    const simple = sites.filter((s) => inSection(s, "simple"));
    const list = [
      ...simple.map((site) => ({ site, section: "simple" as const })),
      ...signups.filter((s) => !s.simple).map((site) => ({ site, section: "signup" as const })),
      ...sites.filter((s) => inSection(s, "quote")).map((site) => ({ site, section: "quote" as const })),
      ...prequals.map((site) => ({ site, section: "prequal" as const })),
    ];
    for (const section of SITE_SECTIONS) ui.send("yolo:status", { kind: section, test: false, startedAt: at(600), endedAt: at(600), stopping: false, sites: [] } satisfies YoloRun);
    const steps = ["Opening the sign-up page", "Page 1: 5 fields filled", "Page 2: 7 fields filled", "Checking the account was created"];
    const said = new Map<string, string>();
    const first = simple.length + 96;
    // Jane's part is behind John's, so never on the same site at once.
    const behind = 140;
    const group = at(first / 6.2);
    let through = first;
    const parts = (johnRun: YoloRun, janeRun: YoloRun) => ui.send("yolo:group", { parts: [{ profile: john!.id, name: john!.name, run: johnRun }, { profile: jane!.id, name: jane!.name, run: janeRun }] } satisfies YoloGroupView);
    const progress = (advance: number) => {
      through += advance;
      const run = yoloGoingOn(list, through, Date.now(), needing);
      const theirs = yoloGoingOn(list, through - behind, Date.now(), needing);
      const mine: YoloRun = { kind: EVERYTHING, test: false, startedAt: run.startedAt, stopping: false, parallel: 4, group, sites: run.sites };
      ui.send("yolo:status", mine);
      parts(mine, { kind: EVERYTHING, test: false, startedAt: run.startedAt, stopping: false, parallel: 4, group, sites: theirs.sites });
      run.sites.forEach((s, i) => {
        // A running site's step by how far along it is; an ended one says how it went, once.
        const message = s.state === "running" ? steps[Math.min(3, Math.floor((1 - (i - through) / 4) * 4))]! : s.state === "queued" || i < first ? null : s.reason;
        if (message === null || said.get(s.id) === message) return;
        if (said.has(s.id) || s.state === "running") {
          if (s.state === "running") sendStatus(s.id, "running", message);
          else {
            // Parked, not waiting: a site waiting on John would bring its row into view.
            sendStatus(s.id, s.state === "done" ? "submitted" : s.state === "failed" ? "failed" : "parked", message);
            if (s.state === "done") ui.send("ledger:update", s.id, records[s.id]);
            else ledgerAsRun([s], Date.now());
          }
        }
        said.set(s.id, message);
      });
    };
    // The sites it ended needing John or failed so; those it takes again stay done until it does.
    ledgerAsRun(yoloGoingOn(list, through, now, needing).sites.filter((s) => s.state === "needs-user" || s.state === "failed"), now);
    progress(0);
    chapter("Live progress: time left, sites a minute");
    await sidebarTo("yolo-card", 0.8, () => progress(0.1));
    for (let i = 0; i < 7 * VIDEO_FPS; i++) {
      progress(3 / VIDEO_FPS);
      await frame(i === 3 * VIDEO_FPS ? "thumbnail" : undefined);
    }
    // The run then finished, out of view, so the profile menu is John's to use again: its sign-ups
    // ended as the ones before them (the prequalifications and quotes all done), each running site's too.
    const ended = yoloGoingOn(list, list.length, Date.now(), needing);
    for (const [i, s] of ended.sites.entries()) {
      if (i < through || s.section === "prequal" || s.section === "quote") continue;
      if (said.has(s.id)) sendStatus(s.id, s.state === "done" ? "submitted" : s.state === "failed" ? "failed" : "parked", s.reason);
      if (s.state !== "done") ledgerAsRun([s], Date.now());
    }
    const finished = ended.sites.map((s): YoloSite => (s.section === "prequal" || s.section === "quote" ? { ...s, state: "done", reason: "Submitted." } : s));
    const done: YoloRun = { kind: EVERYTHING, test: false, startedAt: ended.startedAt, endedAt: new Date().toISOString(), stopping: false, parallel: 4, group, sites: finished };
    ui.send("yolo:status", done);
    parts(done, { ...done, sites: finished.map((s) => ({ ...s })) });

    // The site list: sign-ups and simple sign-ups, each done for John, with its category chips; the
    // Overview's sections by category beside them.
    chapter("Thousands of sign-ups, by category");
    await glide(".overview", "bottom", 5);
    await sidebarTo("sites-card");
    await play(1.2);
    await js(`document.getElementById("tab-simple").click()`);
    await play(1.4);

    // Scheduled runs, and setting one up.
    chapter("Scheduled runs, every night");
    await sidebarTo("schedule-card");
    await play(1);
    await js(`document.getElementById("schedule-edit").click()`);
    await sidebarTo("schedule-card", 0.3);
    await play(1.6);
    await js(`document.querySelector("#schedule-form .secondary").click()`);

    // Gmail codes: John's Gmail connected, read for the codes and links sites email.
    chapter("Gmail codes, typed in for you");
    await sidebarTo("gmail-card");
    await play(1.8);

    // Profiles: the menu switching between John and Jane, copying one, exporting and importing.
    chapter("Profiles for everyone in your home");
    await glide(".overview", "top", 0.8);
    await sidebarTo("top");
    await js(`document.getElementById("profile-switch").click()`);
    await play(1.8);
    await js(`document.getElementById("profile-switch").click()`);

    // Encrypted cloud backup and sync.
    chapter("Encrypted backup and sync");
    ui.send("backup:status", { state: "on", syncedAt: at(2), syncing: false, problem: null, conflicts: [] } satisfies BackupView);
    await play(0.6);
    await js(`document.querySelector("#profile-backup button").click()`);
    await sidebarTo("profile-card", 0.5);
    await play(1.8);
    await js(`[...document.querySelectorAll("#profile-backup-panel button")].find((b) => b.textContent === "Done").click()`);

    // Inbox cleanup, after the scheduled run: the senders it unsubscribed John from.
    const senders = signups.slice(0, 7);
    const sender = (domain: string, state: SenderUnsubscribe["state"], over: Partial<SenderUnsubscribe> = {}): SenderUnsubscribe => ({ domain, state, at: at(30), attempts: 1, ...over });
    const cleaned: InboxCleanupView["sites"] = senders.map((s, i) => ({ id: s.id, name: s.name, senders: [i === 4 ? sender(`email.${s.domain}`, "needs-you", { why: "It unsubscribes only by email. In Gmail, open one of its emails and click Unsubscribe by its name." }) : sender(`email.${s.domain}`, "unsubscribed", { how: i % 2 ? "page" : "one-click" })] }));
    ui.send("inbox:status", { on: true, withSchedule: true, connected: true, going: null, last: { by: "schedule", startedAt: at(40), endedAt: at(31), checked: 212, sites: 212, unsubscribed: 6, needsYou: 1, failed: 0 }, sites: cleaned } satisfies InboxCleanupView);
    await sleep(300);
    await js(`document.querySelector("#inbox-card .inbox-sites").open = true`);
    chapter("Inbox cleanup: unsubscribes you afterwards");
    await sidebarTo("inbox-card");
    await play(1.8);

    // The phone: paired with its QR code, then told when a YOLO run finishes, and starting one.
    const url = "https://d1szvn61jilevt.cloudfront.net/phone/#pair=K7QM3XRD";
    const phone = (view: Partial<PhoneView>) => ui.send("phone:status", { state: "ready", remote: true, pairs: [], max: 5, pairing: null, connected: true, problem: null, ...view } satisfies PhoneView);
    phone({ pairing: { code: "K7QM-3XRD", url, qr: qrPath(qrCode(url)), expiresAt: new Date(now + 9 * 60_000).toISOString(), phase: "waiting" } });
    await sleep(300);
    chapter("The phone app: watch and start runs");
    await sidebarTo("phone-card");
    await play(1.5);
    phone({ pairs: [{ pairId: "Jd8x2Qm4Vt7Rk1Np5Ls9Wa", label: "iPhone", platform: "ios", pairedAt: at(0.2), online: true, notifications: true }] });
    await play(1.3);

    // The plans: OneProfile Pro, monthly or yearly, and Run.
    chapter("Plans: Pro, yearly, or pay per run");
    ui.send("gate:status", { state: "plan", offline: false, problem: null } satisfies GateView);
    plan({ state: "EXPIRED", allowed: false, reason: "trial_ended", trialSignupsLeft: 0, trialSignups: 30, periodEnd: null, interval: null });
    await sleep(300);
    await play(2.4);
    ui.send("gate:status", { state: "open", offline: false, problem: null } satisfies GateView);
    plan({});
    await sleep(300);

    // Version history: every version's notes, newest first, scrolled through.
    ui.send("whats-new:show", true);
    await sleep(600);
    chapter("Version history: always improving");
    await js(`document.getElementById("whats-new").scrollTop = 0`);
    await play(1);
    await scroll("#whats-new", "bottom", 2.4);
    await play(0.6);
    await js(`document.getElementById("whats-new").close()`);

    // Back to the top, the run finished, in Dark.
    chapter("");
    await sidebarTo("top", 0.6);
    await js(`(() => { const t = document.getElementById("theme"); t.value = "dark"; t.dispatchEvent(new Event("change")); })()`);
    await play(2.4);
  } finally {
    ui.debugger.detach();
  }
  await writeFile(path.join(dir, "text.txt"), shown.join("\n\n"));
  await writeFile(path.join(dir, "chapters.json"), JSON.stringify({ fps: VIDEO_FPS, frames, chapters }, null, 2));
  if (problems.length) throw new Error(`The video shows what it must not: ${problems.slice(0, 10).join("; ")}`);
  console.log(`SNAPSHOTS ${dir} (${frames} frames)`);
}

/**
 * `--snapshot <dir> --fixture-sites <n>`: the sidebar and overview with n made-up sites
 * (fixtureSites) and two profiles, in every state the site list's scale changed, each in the
 * Light and Dark themes at the narrowest window and a wide one; and how long the list takes to
 * filter, switch and scroll, printed as TIMING and saved as timing.json. Nothing is run or saved
 * outside the snapshot's own folder.
 */
async function snapshotScale(dir: string): Promise<void> {
  const ui = sidebar.webContents;
  const js = <T = unknown>(code: string) => inSnapshotPage<T>(code);
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  await new Promise<void>((resolve) => ui.once("did-finish-load", () => resolve()));
  // From the process's start: what the user waits for, the window's page loaded and listing sites.
  const launchToLoadMs = Math.round(process.uptime() * 1000);
  while (!(await js<boolean>(`!!document.querySelector("#sites .site")`))) await sleep(10);
  const launchToRowsMs = Math.round(process.uptime() * 1000);
  await mkdir(dir, { recursive: true });
  // Two profiles whose initials read alike, as the captain's do; the first in use.
  await saveProfile(SAMPLE_PROFILE);
  const sample = profileId();
  renameProfile(sample, "Sam Sample");
  addProfile("Sam Sample Jr", false);
  switchProfile(sample);
  ui.reload();
  await new Promise<void>((resolve) => ui.once("did-finish-load", () => resolve()));
  let firstRows = 0;
  while (!(firstRows = await js<number>(`document.querySelector("#sites .site") ? performance.now() : 0`))) await sleep(10);
  const { sites, records } = fixture()!;
  const signups = sites.filter((s) => s.kind === "signup");

  const timing = await js<Record<string, unknown>>(`(async () => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
    const timed = async (run) => { const t = performance.now(); run(); const ms = performance.now() - t; await frame(); return ms; };
    const stats = (list) => { const sorted = [...list].sort((a, b) => a - b); return { average: +(list.reduce((a, b) => a + b, 0) / list.length).toFixed(2), p95: +sorted[Math.floor(sorted.length * 0.95)].toFixed(2), most: +sorted.at(-1).toFixed(2) }; };
    const filter = document.getElementById("site-filter");
    const type = (value) => timed(() => { filter.value = value; filter.dispatchEvent(new Event("input")); });
    const tab = await timed(() => document.getElementById("tab-signup").click());
    const keys = [];
    for (const text of ["d", "de", "den", "dent", "denta", "dental", "denta", "dent", "den", "de", "d", ""]) keys.push(await type(text));
    const select = document.getElementById("site-category");
    const pick = (value) => timed(() => { select.value = value; select.dispatchEvent(new Event("change")); });
    const category = [await pick("dental"), await pick("group:Retail"), await pick("all")];
    const chips = [];
    for (const chip of ["needs", "done", "not-run", "all"]) chips.push(await timed(() => document.querySelector('#chips [data-chip="' + chip + '"]').click()));
    document.getElementById("sites-card").scrollIntoView({ block: "start" });
    const scroller = document.getElementById("sites-scroll");
    const frames = [];
    let last = performance.now();
    for (let i = 0; i < 150; i++) {
      scroller.scrollTop = i < 75 ? i * 640 : (150 - i) * 640;
      await frame();
      const now = performance.now();
      frames.push(now - last);
      last = now;
    }
    scroller.scrollTop = 0;
    await frame();
    return { sites: document.querySelectorAll("#tab-signup .tab-count")[0].textContent, rowsMade: document.querySelectorAll("#sites > li").length, tabSwitchMs: +tab.toFixed(2), keystrokeMs: stats(keys), categoryMs: stats(category), chipMs: stats(chips), scrollFrameMs: stats(frames) };
  })()`);
  // Every process the app has (main, the sidebar's, the GPU's, the network's), as the OS counts them.
  const memoryMB = Math.round(app.getAppMetrics().reduce((sum, m) => sum + m.memory.workingSetSize, 0) / 1024);
  const report = { fixtureSites: sites.length, launchToLoadMs, launchToRowsMs, firstRowsAfterLoadMs: Math.round(firstRows), memoryMB, ...timing };
  console.log(`TIMING ${JSON.stringify(report)}`);
  await writeFile(path.join(dir, "timing.json"), `${JSON.stringify(report, null, 2)}\n`);

  // What the other cards show at that scale: Gmail connected, a health check of every site, a YOLO run.
  ui.send("gmail:status", { ...NO_GMAIL, clientId: "123456789012-example.apps.googleusercontent.com", connected: true, account: "sam.sample@gmail.com", connecting: false });
  const now = Date.now();
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const outcomes: Array<[HealthOutcome, string]> = [
    ["changed", 'It filled up to its create button, and since the last check, "phone number" was added.'],
    ["bot-check", "The site is asking for a CAPTCHA."],
    ["unreached", "It couldn't find the Create account button."],
    ["sms", "It asks for a code texted to a phone."],
  ];
  const checked = sites.map((s, i): HealthSite => {
    const [outcome, reason] = i % 37 === 3 ? outcomes[i % 4]! : (["passed", "It reached its emailed-code step."] as const);
    return { id: s.id, name: s.name, kind: s.kind, state: "checked", outcome, reason, startedAt: at(200 - i / 10), endedAt: at(199 - i / 10) };
  });
  ui.send("health:status", { check: { startedAt: at(240), endedAt: at(30), stopping: false, full: true, concurrency: 3, sites: checked }, lastFull: at(30), due: false, offered: true } satisfies HealthView);
  const yoloSites = signups.map((s, i): YoloSite => {
    const state: YoloState = i < 400 ? (records[s.id]?.need ? "needs-user" : records[s.id]?.state === "failed" ? "failed" : "done") : i === 400 ? "running" : "queued";
    return { id: s.id, name: s.name, state, reason: state === "done" ? "Sign-up sent." : records[s.id]?.reason ?? "", ...(i <= 400 ? { startedAt: at(400 - i) } : {}), ...(i < 400 ? { endedAt: at(399 - i) } : {}) };
  });
  ui.send("yolo:status", { kind: "signup", test: false, startedAt: at(420), stopping: false, sites: yoloSites } satisfies YoloRun);

  const width = sidebar.getBounds().width;
  const setFilter = (text: string) => js(`(() => { const f = document.getElementById("site-filter"); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event("input")); })()`);
  const choose = (id: string, value: string) => js(`(() => { const s = document.getElementById(${JSON.stringify(id)}); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event("change")); })()`);
  const scrollTo = (selector: string) => js(`(() => { document.querySelector(".sidebar").scrollTop = 0; document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: "start" }); })()`);
  /** The screen as `prepare` leaves it, Light and Dark, at 1000 and 1600 wide. */
  const matrix = async (name: string, prepare: () => Promise<unknown>) => {
    for (const theme of ["light", "dark"]) {
      await js(`(() => { const t = document.getElementById("theme"); t.value = "${theme}"; t.dispatchEvent(new Event("change")); })()`);
      for (const w of [1000, 1600]) {
        sidebar.setSize(w, 900);
        await sleep(150);
        await prepare();
        await sleep(400);
        await writeFile(path.join(dir, `${name}-${theme}-${w}.png`), (await ui.capturePage()).toPNG());
      }
    }
  };
  const foldAll = (open: boolean, except = "") => js(`(() => {
    for (let i = 0; i < 40; i++) {
      const next = [...document.querySelectorAll('.site-group[aria-expanded="${open ? "false" : "true"}"]')].find((g) => !g.textContent.startsWith(${JSON.stringify(except)}) || !${JSON.stringify(except)});
      if (!next) break;
      next.click();
    }
  })()`);
  const other = profilesView().profiles.find((p) => p.id !== sample)!.id;
  await js(`document.getElementById("tab-signup").click()`);
  await matrix("01-overview", () => js(`document.querySelector(".sidebar").scrollTop = 0; document.querySelector(".overview").scrollTop = 0`));
  await matrix("02-overview-categories", () => js(`document.querySelector(".ov-categories").scrollIntoView({ block: "start" })`));
  await matrix("03-signup-list", () => scrollTo("#sites-card"));
  await js(`document.getElementById("tab-simple").click()`);
  await matrix("03b-simple-list", () => scrollTo("#sites-card"));
  await js(`document.getElementById("tab-signup").click()`);
  await choose("site-category", "dental");
  await matrix("04-category-dental", () => scrollTo("#sites-card"));
  await choose("site-category", "all");
  await choose("site-accounts", `has:${other}`);
  await js(`document.querySelector('#chips [data-chip="not-run"]').click()`);
  await matrix("05-other-profile-has-account", () => scrollTo("#sites-card"));
  await choose("site-accounts", "all");
  await js(`document.querySelector('#chips [data-chip="all"]').click()`);
  await setFilter("smile");
  await matrix("06-search", () => scrollTo("#sites-card"));
  await setFilter("");
  await foldAll(false, "Dental");
  await matrix("07-folded", () => scrollTo("#sites-card"));
  await foldAll(true);
  const waiting = signups[5]!;
  ui.send("run:status", { siteId: waiting.id, state: "needs-user", message: "It needs the code the site emailed you, and Gmail isn't connected. Type it in the panel, then click Continue." } satisfies RunStatus);
  setPanel({ siteId: waiting.id, open: true });
  await matrix("08-run-waiting", () => scrollTo("#sites-card"));
  ui.send("run:status", { siteId: waiting.id, state: "stopped", message: "Stopped." } satisfies RunStatus);
  setPanel({ siteId: waiting.id, open: false });
  await matrix("09-yolo-1500", () => js(`document.getElementById("yolo-details").open = true; document.querySelector(".sidebar").scrollTop = 0; document.getElementById("yolo-card").scrollIntoView({ block: "start" })`));
  await js(`document.getElementById("yolo-details").open = false`);
  await matrix("10-needs-you", () => scrollTo("#needs-card"));
  await showHealthCard(js);
  await matrix("11-health-1500", () => scrollTo("#health-card"));
  await js(`document.getElementById("profile-edit").click()`);
  await matrix("12-profile-editor", () => js(`document.querySelector(".sidebar").scrollTop = 0`));
  await js(`document.querySelector(".profile-form .secondary").click(); document.getElementById("tab-prequal").click()`);
  await matrix("13-prequal-list", () => scrollTo("#sites-card"));
  await js(`document.getElementById("tab-signup").click(); document.querySelector("#health-card .health-fix").open = true`);
  await matrix("11b-health-open", () => scrollTo("#health-card"));
  await js(`document.querySelector("#health-card .health-fix").open = false`);
  await snapshotRunner(matrix, signups.map((s) => s.id));
  // Something that went wrong, as Activity says it: a save on a full disk.
  ui.send("app:warning", `${signups[3]!.id}'s outcome couldn't be saved: the disk is full. It shows until the app closes, and is saved with the next outcome that can be.`);
  await matrix("16-activity-warning", () => scrollTo(".log-card"));
  // A saved profile that can't be read: the card and the overview say so, and nothing is lost.
  writeFileSync(path.join(profileDir(), "profile.bin"), "damaged");
  ui.reload();
  await new Promise<void>((resolve) => ui.once("did-finish-load", () => resolve()));
  while (!(await js<boolean>(`!!document.querySelector("#sites .site")`))) await sleep(10);
  await matrix("17-profile-unreadable", () => js(`document.querySelector(".sidebar").scrollTop = 0`));
  sidebar.setSize(width, 900);
  console.log(`SNAPSHOTS ${dir}`);
}

/**
 * The overview's Background runner card, as a spool runner sharing userData would have it: paused
 * while this app is open with two sites finishing, then running three with a day's results.
 * Written to the snapshot's own folder only; the "runner" is this process's parent, which is alive.
 */
async function snapshotRunner(matrix: (name: string, prepare: () => Promise<unknown>) => Promise<void>, ids: string[]): Promise<void> {
  const userData = app.getPath("userData");
  const spoolDir = path.join(userData, "snapshot-spool");
  mkdirSync(path.join(spoolDir, "results"), { recursive: true });
  writeFileSync(path.join(userData, "background-runner.json"), JSON.stringify({ pid: process.ppid, dir: spoolDir, mode: "create-accounts", startedAt: new Date(Date.now() - 3 * 3_600_000).toISOString() }));
  const now = Date.now();
  const states = ["done", "done", "needs-user", "done", "failed", "done", "done", "needs-user"] as const;
  const reasons: Record<string, string> = { done: "Sign-up sent, and the link it emailed you was opened.", "needs-user": "It needs the code the site emailed you, and none came.", failed: "The site didn't answer in time." };
  states.forEach((state, i) => writeFileSync(path.join(spoolDir, "results", `job-${i}.json`), JSON.stringify({ id: `job-${i}`, site: ids[20 + i], profile: i % 2 ? "Sam Sample Jr" : "Sam Sample", state, reason: reasons[state], endedAt: new Date(now - (i + 1) * 7 * 60_000).toISOString() })));
  const state = (over: object) => writeFileSync(path.join(spoolDir, "state.json"), JSON.stringify({ paused: null, draining: false, running: [], queued: 0, waiting: "", updatedAt: new Date().toISOString(), ...over }));
  const show = () => inSnapshotPage(`document.querySelector(".sidebar").scrollTop = 0; document.querySelector(".overview").scrollTop = 0`);
  state({ paused: "captain-app-open.sh says to wait (4242)", running: [{ site: ids[40], profile: "Sam Sample", startedAt: new Date(now - 60_000).toISOString() }, { site: ids[41], profile: "Sam Sample Jr", startedAt: new Date(now - 30_000).toISOString() }], queued: 12, waiting: "paused" });
  // The overview asks every 10 s; a reload asks at once.
  const reload = async () => {
    sidebar.webContents.reload();
    await new Promise<void>((resolve) => sidebar.webContents.once("did-finish-load", () => resolve()));
    while (!(await inSnapshotPage(`!!document.querySelector(".ov-runner")`))) await new Promise((resolve) => setTimeout(resolve, 50));
  };
  await reload();
  await matrix("14-runner-paused", show);
  state({ running: [{ site: ids[42], profile: "Sam Sample", startedAt: new Date(now - 90_000).toISOString() }, { site: ids[43], profile: "Sam Sample Jr", startedAt: new Date(now - 40_000).toISOString() }, { site: ids[44], profile: "Sam Sample", startedAt: new Date(now - 5_000).toISOString() }], queued: 3, waiting: "a Shopify site started moments ago" });
  await reload();
  await matrix("15-runner-running", show);
}

/**
 * The Health check card in its states, as main would push them: due with none run yet (and the
 * overview's reminder), its confirmation, a check going on, and one ended with sites to look at.
 * Nothing is run or saved.
 */
async function snapshotHealth(both: (name: string) => Promise<void>): Promise<void> {
  const ui = sidebar.webContents;
  const js = (code: string) => inSnapshotPage(code);
  const top = () => js(`document.querySelector(".sidebar").scrollTop = 0; document.getElementById("health-card").scrollIntoView({ block: "start" })`);
  // The sample runs and YOLO runs end, so nothing shows as running.
  for (const a of adapters.filter((a) => (a.kind ?? "prequal") === "prequal").slice(1, 3)) sendStatus(a.id, "stopped", "Sample stopped status");
  for (const kind of ["prequal", "signup"] as const) ui.send("yolo:status", { kind, test: false, startedAt: new Date(Date.now() - 3_600_000).toISOString(), endedAt: new Date().toISOString(), stopping: false, sites: [] } satisfies YoloRun);
  ui.send("health:status", { check: null, lastFull: null, due: true, offered: true } satisfies HealthView);
  await showHealthCard(js);
  await top();
  await both("health-due");
  await js(`document.getElementById("health-run").click()`);
  while (!(await js(`!document.getElementById("health-confirm").hidden`))) await new Promise((resolve) => setTimeout(resolve, 100));
  await top();
  await both("health-confirm");
  await js(`document.getElementById("health-cancel").click()`);
  const now = Date.now();
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const sample = adapters.slice(0, 12);
  const outcomes: Array<[HealthOutcome, string]> = [
    ["passed", "It reached its emailed-code step."],
    ["changed", 'It filled up to its create button, and since the last check, "phone number" was added.'],
    ["bot-check", "The site is asking for a CAPTCHA."],
    ["unreached", "It couldn't find the Create account button."],
    ["sms", "It asks for a code texted to a phone."],
    ["skipped", "Shopify won't send the test address another code for now, so it goes first next time."],
  ];
  const sites = sample.map((a, i): HealthCheck["sites"][number] => {
    const [outcome, reason] = i < 6 ? outcomes[i]! : (["passed", "It filled up to its create button."] as const);
    return { id: a.id, name: a.name, kind: a.kind ?? "prequal", state: "checked", outcome, reason, startedAt: at(60 - i * 2), endedAt: at(59 - i * 2) };
  });
  const going: HealthCheck = {
    startedAt: at(60), stopping: false, full: true, concurrency: 3,
    waiting: { until: new Date(now + 2 * 60_000).toISOString(), reason: "2 sites in a row showed a bot check, so the next site waits longer." },
    sites: sites.map((s, i) => (i < 4 ? s : i < 7 ? { ...s, state: "running", outcome: undefined, reason: "", endedAt: undefined } : { ...s, state: "queued", outcome: undefined, reason: "", startedAt: undefined, endedAt: undefined })),
  };
  ui.send("health:status", { check: going, lastFull: null, due: true, offered: true } satisfies HealthView);
  await top();
  await both("health-running");
  ui.send("health:status", { check: { ...going, waiting: undefined, endedAt: at(30), sites }, lastFull: at(30), due: false, offered: true } satisfies HealthView);
  await top();
  await both("health-results");
  ui.send("health:status", { check: { ...going, waiting: undefined, endedAt: at(9 * 24 * 60), startedAt: at(9 * 24 * 60 + 60), sites }, lastFull: at(9 * 24 * 60), due: true, offered: true } satisfies HealthView);
  await top();
  await both("health-overdue");
  // At the narrowest the window goes: the card is the sidebar's width, the overview's reminder narrower.
  const bounds = sidebar.getBounds();
  sidebar.setBounds({ ...bounds, width: sidebar.getMinimumSize()[0]! });
  await top();
  await both("health-narrow-overdue");
  ui.send("health:status", { check: null, lastFull: null, due: true, offered: true } satisfies HealthView);
  await top();
  await both("health-narrow-due");
  sidebar.setBounds(bounds);
}

/**
 * `--test-yolo` and `--yolo`: runs a YOLO run of the named sites through the sidebar, as a user
 * would: opens their section, clicks YOLO, then the confirmation's start button, and waits for the
 * queue to end. A site the ledger has as done is left out, as in any YOLO run, unless
 * `--include-done` ticks the box that includes it. `--resume` clicks the section's last YOLO
 * run's Continue instead of YOLO. `--stop-after <n>` clicks Stop while the n-th site runs. `--shots <dir>` saves sidebar screenshots of the section, the confirmation, the
 * queue running and its summary.
 */
async function yoloUi(ids: string[]): Promise<void> {
  const kinds = new Set(ids.map((id) => findAdapter(id).kind ?? "prequal"));
  if (kinds.size !== 1) throw new Error("A command-line YOLO run takes sites of one kind");
  const [kind] = kinds;
  const stopAfter = Number(option("--stop-after") ?? 0);
  const dir = option("--shots");
  const ui = sidebar.webContents;
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const js = (code: string) => inSnapshotPage(code);
  const click = (selector: string) => js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const shot = async (name: string, selector?: string) => {
    if (!dir) return;
    if (selector) await js(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: "nearest" })`);
    await sleep(400);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, `${name}.png`), (await ui.capturePage()).toPNG());
  };
  await new Promise<void>((resolve) => ui.once("did-finish-load", () => resolve()));
  // The sidebar lists the sites once it has them from main.
  while (!(await js(`!!document.querySelector("#sites .site")`))) await sleep(100);
  await click("#tab-prequal");
  await shot("1-prequal-section");
  await click(`#tab-${kind}`);
  await shot(`1-${kind}-section`);
  await click(process.argv.includes("--resume") ? "#yolo-resume" : "#yolo");
  while (!(await js(`!document.getElementById("yolo-confirm").hidden`))) await sleep(100);
  // `--include-done`: ticks the confirmation's box that runs the done sites again too.
  if (process.argv.includes("--include-done")) await js(`(() => { const box = document.getElementById("yolo-include-done"); if (!box.closest("[hidden]")) { box.checked = true; box.dispatchEvent(new Event("change")); } })()`);
  // `--parallel <n>`: picks how many sites at once in the confirmation's Sites at once.
  if (cliParallel > 1) await js(`(() => { const pick = document.getElementById("yolo-parallel"); pick.value = "${cliParallel}"; pick.dispatchEvent(new Event("change")); })()`);
  console.log(`YOLO CONFIRM ${await js(`document.getElementById("yolo-confirm-message").innerText`)}`);
  await shot("2-confirm");
  await click("#yolo-go");
  for (let waited = 0; !yoloDone; waited += 100) {
    if (waited > 10_000) throw new Error(`The YOLO run didn't start: ${await js(`document.querySelector("#log li:last-child")?.innerText`)}`);
    await sleep(100);
  }
  let shotRunning = false;
  while (yoloGoing()) {
    // Where several run at once, any of them; none while the queue waits after a bot wall.
    const running = (n: number) => yoloOf()!.run.sites[n - 1]?.state === "running";
    // Not without --stop-after (0).
    if (stopAfter > 0 && running(stopAfter) && !yoloOf()!.run.stopping) {
      await click("#yolo-stop");
      await shot("3-stopping", "#yolo-card");
    }
    if (running(2) && !shotRunning) {
      shotRunning = true;
      await shot("3-running", "#yolo-card");
    }
    await sleep(250);
  }
  await yoloDone;
  await shot("4-summary", "#yolo-card");
  console.log(`YOLO SUMMARY ${yoloFile(yoloOf()!.run)}`);
}

/**
 * Shows the Health check card as its user would, by its shortcut (src/renderer/health.ts,
 * HEALTH_SHORTCUT): pressed until the sidebar has it, as the check is offered once main told it so.
 */
async function showHealthCard(js: (code: string) => Promise<unknown>): Promise<void> {
  const mac = process.platform === "darwin";
  const press = `(() => {
    const card = document.getElementById("health-card");
    if (card.hidden) document.dispatchEvent(new KeyboardEvent("keydown", { key: "H", shiftKey: true, metaKey: ${mac}, ctrlKey: ${!mac} }));
    return !card.hidden;
  })()`;
  for (let waited = 0; !(await js(press)); waited += 100) {
    if (waited > 10_000) throw new Error("The Health check card didn't show for its shortcut");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/**
 * `--health-check [<site>,...] [--parallel <n>] [--shots <dir>]`: a health check clicked through the sidebar as a
 * user would: its card shown by its shortcut, Run check, then the confirmation's start button; waits for it to end. Each site's
 * outcome is printed as a HEALTH line as it is checked. `--shots <dir>` saves the card's
 * confirmation, the check going on and its results.
 */
async function healthUi(): Promise<void> {
  const ui = sidebar.webContents;
  const dir = option("--shots");
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const js = (code: string) => ui.executeJavaScript(code);
  const shot = async (name: string) => {
    if (!dir) return;
    await js(`document.getElementById("health-card").scrollIntoView({ block: "start" })`);
    await sleep(400);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, `${name}.png`), (await ui.capturePage()).toPNG());
  };
  await new Promise<void>((resolve) => ui.once("did-finish-load", () => resolve()));
  while (!(await js(`!!document.querySelector("#sites .site")`))) await sleep(100);
  await showHealthCard(js);
  await js(`document.getElementById("health-run").click()`);
  while (!(await js(`!document.getElementById("health-confirm").hidden`))) await sleep(100);
  console.log(`HEALTH CONFIRM ${await js(`document.getElementById("health-confirm-message").innerText`)}`);
  await shot("1-confirm");
  await js(`document.getElementById("health-go").click()`);
  for (let waited = 0; !health; waited += 100) {
    if (waited > 10_000) throw new Error(`The health check didn't start: ${await js(`document.querySelector("#log li:last-child")?.innerText`)}`);
    await sleep(100);
  }
  const { done } = health;
  await sleep(3000);
  await shot("2-running");
  await done;
  await sleep(500);
  await js(`document.querySelector("#health-results details") && (document.querySelector("#health-results details").open = true)`);
  await shot("3-results");
  console.log(`HEALTH SUMMARY ${await js(`document.getElementById("health-summary").innerText`)}`);
}

// Keeping userData's size in check (retention.ts)

/** A browser storage's service workers and their caches past this are cleared: sites' own offline copies, never a sign-in. */
const SERVICE_WORKER_LIMIT = 256 * 1024 * 1024;

/**
 * Prunes the debugging records runs leave in userData (retention.ts), and the service workers
 * sites install in each profile's browser storage, which grew to half a gigabyte a profile:
 * cookies, local storage and so sign-ins stay. The browser storage is left alone while another
 * process (`busy`) may be using it, and signed out, as only the account's profiles are open.
 */
async function tidyUserData(busy: () => boolean): Promise<void> {
  const userData = app.getPath("userData");
  const started = Date.now();
  const pruned = pruneUserData(userData);
  const files = Object.values(pruned).reduce((n, p) => n + p.files, 0);
  const bytes = Object.values(pruned).reduce((n, p) => n + p.bytes, 0);
  if (files) console.log(`TIDY removed ${files} old records (${(bytes / 1e6).toFixed(1)} MB) in ${Date.now() - started} ms: page shapes past each site's last ${KEEP.pageShapeRuns} runs or ${KEEP.maxAgeMs / 86_400_000} days, YOLO summaries past ${KEEP.yoloRunsPerKind} a section`);
  if (!profilesAccount()) return;
  for (const { id } of profilesView().profiles) {
    if (busy()) return;
    const { partition } = profileStore(id);
    const workers = path.join(userData, "Partitions", partition.replace(/^persist:/, ""), "Service Worker");
    const size = await sizeOfAsync(workers);
    if (size <= SERVICE_WORKER_LIMIT || busy()) continue;
    await session.fromPartition(partition).clearStorageData({ storages: ["serviceworkers", "cachestorage"] }).catch((err) => console.error("Could not clear a profile's service workers", err));
    console.log(`TIDY cleared ${(size / 1e6).toFixed(0)} MB of sites' service workers from a profile's browser storage`);
  }
}

/** What tidyUserData does in a long-running process: half a minute in, once started, then every few hours. */
function tidyNowAndThen(busy: () => boolean): void {
  const tidy = () => void tidyUserData(busy).catch((err) => console.error("Could not tidy userData", err));
  setTimeout(tidy, 30_000).unref();
  setInterval(tidy, 6 * 60 * 60_000).unref();
}

// A customer build's sites (buildMode.ts)

/**
 * Whether this build's sites come from the backend's signed catalog (api/sitesService.ts): a
 * customer build's, which has none of its own. An internal build runs its own and never asks.
 */
const catalogBuild = BUILD === "customer";

/** No sites: a customer build's, while it has no catalog it may use. */
const NO_SITES: SiteRegistry = { siteFiles: [], siteFamilies: {} };

/** Where the site list comes from, for the sidebar: never a catalog's code. */
function sitesView(): SitesView {
  if (!catalogBuild) return { source: "bundled", state: "ready", message: null };
  const { state } = backend().sites.current();
  return { source: "catalog", state: state.state, message: state.state === "unavailable" ? state.message : state.state === "loading" ? msg("Loading the sites...") : null };
}

/**
 * A customer build's sites from now on: the catalog's while it may be used, none otherwise, the
 * sidebar told each time they change. Resolves once the backend answered (or couldn't be reached).
 */
function watchCatalog(): Promise<SitesView> {
  const sites = backend().sites;
  let running: SiteRegistry | null = null;
  let told = "";
  let said = "";
  sites.onChange((state, registry) => {
    const replaced = registry !== running;
    if (replaced) {
      running = registry;
      useSites(registry ?? NO_SITES);
    }
    const view = sitesView();
    const line = state.state === "ready" ? `${state.sites} sites, catalog ${state.version}${state.offline ? `, offline until ${state.usableUntil}` : ""}` : `${state.state}${view.message ? `: ${view.message}` : ""}`;
    if (line !== said) console.log(`SITES ${(said = line)}`);
    // A new catalog changes the list whether or not its state reads the same.
    if (!replaced && JSON.stringify(view) === told) return;
    told = JSON.stringify(view);
    toSidebar("sites:changed", view);
  });
  return sites.start().then(() => sitesView());
}

/** The account the sites were last asked for, by its email and terms: "" signed out, null before the first. */
let accountSeen: string | null = null;

/**
 * Someone signed in or out, or accepted the terms: the gate asks the backend about the account
 * (followGate opens or shuts the app on its answer), and a customer build asks for the catalog
 * again, or has none once they sign out.
 */
function accountChanged(view: AuthView): void {
  // Terms the app didn't know yet become known after the start's own check: only their acceptance asks again.
  const key = view.email ? `${view.email} ${view.terms === "required" ? "terms required" : ""}` : "";
  const first = accountSeen === null;
  if (key === accountSeen) return;
  accountSeen = key;
  // The first view is the one the app started with, which the start's own check already asks for.
  if (first) return;
  if (!snapshotGate) backend().gate.authChanged();
  if (!catalogBuild) return;
  if (view.email) void backend().sites.refresh();
  else backend().sites.signedOut();
}

// The gate the app opens through (api/accessGate.ts)

/** The gate now: the backend's (an account signed in, let in within the last day), or a snapshot's. */
function gateNow(): GateView {
  return snapshotGate ?? backend().gate.view();
}

/** For --snapshot: a save's claim refused, as the backend would refuse another person at the limit (profile-save-refused). */
let snapshotSaveRefused: { max: number; tester: boolean } | null = null;

/** How often the profile menu may ask the backend again for the limit on profiles (profiles:limit-refresh), and when it last did. */
const LIMIT_ASK_MS = 60_000;
let limitAsked = 0;

/** For --snapshot: the limit on profiles its screens show, in place of the backend's. */
let snapshotLimit: ProfileLimit | null = null;
/** The limit the sidebar was told last, as JSON. */
let limitTold = "";

/** How many profiles the account's plan covers, as last known (AccessGate.profileLimit), or a snapshot's. */
function profileLimit(): ProfileLimit {
  return snapshotLimit ?? (snapshotGate ? NO_PROFILE_LIMIT : backend().gate.profileLimit());
}

/** Tells the sidebar the limit on profiles, where it changed: Add profile waits at it. */
function sendProfileLimit(): void {
  const limit = profileLimit();
  const told = JSON.stringify(limit);
  if (told === limitTold) return;
  limitTold = told;
  toSidebar("profiles:limit", limit);
}

/** Whether the app is open: the account's profiles, sites, runs, Activity and Gmail may be shown and answered. */
function appOpen(): boolean {
  return openFor !== null;
}

/** The gate now, followed: what the window is told and allowed is never more than it says. */
function syncGate(): GateView {
  const view = gateNow();
  followGate(view);
  return view;
}

/**
 * The app's side of the gate, at each change: opened, the signed-in account's profiles are the
 * ones in use (profiles.ts useAccount), its active one or --profile's, and the panel is made again
 * in its browser storage; shut (signed out, the account not let in, the offline day over), shutApp
 * forgets the account's data and the sidebar's page loads again, holding none of it. The sidebar
 * is told either way.
 */
function followGate(view: GateView): void {
  const owner = view.state !== "open" ? null : snapshotGate ? "snapshot" : backend().auth.userId();
  const was = openFor;
  if (owner !== was) {
    if (was) shutApp();
    if (owner) {
      try {
        useAccount(owner, profileName);
      } catch (err) {
        // --profile names none of this account's: its active one.
        warnUser(err instanceof Error ? err.message : String(err));
        useAccount(owner);
      }
      openFor = owner;
      ledger.forget();
      if (site) profileChanged();
      editorOpen = false;
      if (!commandLine && !snapshotGate) backup().open(owner);
    }
    console.log(`GATE ${owner ? "open" : `shut (${view.state})`}`);
  }
  const told = JSON.stringify(view);
  if (told !== gateTold) {
    gateTold = told;
    toSidebar("gate:status", view);
  }
  // Its page loads again, so nothing of the account stays in the window's memory either.
  if (was && owner !== was && sidebar && !sidebar.isDestroyed()) sidebar.webContents.reload();
  // The paired phones follow the account: listened for while it is open here.
  remote?.follow();
}

/**
 * Shuts the app: every run, YOLO run and health check stops, the panel is made again empty in a
 * browser storage of its own, and what this process held of the account (its profile in use, its
 * ledger and Gmail tokens read, the Activity's warnings) is forgotten. Its files stay on disk, as
 * they are, for its next sign-in.
 */
function shutApp(): void {
  openFor = null;
  stopScheduled();
  stopYolo();
  stopHealth();
  inboxCleanup.stop("Stopped: signed out of OneProfile.");
  welcomeOffers.stop();
  for (const run of [...sideRuns, ...(activeRun ? [activeRun] : [])]) run.controller.abort(new Error(msg("Stopped: signed out of OneProfile")));
  if (site?.webContents && !site.webContents.isDestroyed()) site.webContents.stop();
  useAccount(null);
  ledger.forget();
  forgetGmail();
  forgetMoveFile();
  backupSync?.close();
  warnings.length = 0;
  if (site) profileChanged();
}

/** Why a command-line run or a spool job reads no profile: the gate shut, in words. */
function shutReason(view: GateView): string {
  if (view.state === "signed-out") return "No OneProfile account is signed in on this computer, so no profile is read. Sign in in the app, then run this again.";
  if (view.state === "checking") return view.problem ?? UNREACHABLE;
  if (view.state === "terms") return "The OneProfile account signed in here has terms to accept, so no profile is read. Open the app to accept them, then run this again.";
  return "The OneProfile account signed in here can't use OneProfile now (its trial or plan has ended), so no profile is read. Open the app to see why.";
}

/**
 * Throws why a profile may not be read now, for a spool job, once an ask under way has its answer:
 * and follows a sign-in of another account meanwhile.
 */
async function spoolAccount(): Promise<void> {
  let view = backend().gate.view();
  if (view.state === "checking" && !view.problem) view = await backend().gate.check();
  if (view.state !== "open") throw new Error(shutReason(view));
  const owner = backend().auth.userId();
  if (owner && owner !== profilesAccount()) {
    useAccount(owner);
    openFor = owner;
  }
}

/** This computer's standing with the account the sites were last asked for. */
let deviceSeen: DevicesView["state"] | null = null;

/**
 * A customer build without its sites asks for the catalog again as this computer's standing with
 * the account changes: once it is an active device.
 */
function devicesChanged(view: DevicesView): void {
  // The paired phones too: the backend lists a computer's only once it is one of the account's.
  if (view.state === "active") remote?.refresh();
  // The backup waits for this computer to be one of the account's.
  if (view.state === "active" && view.state !== deviceSeen && backupSync?.current().state !== "on") void backupSync?.refresh();
  if (!catalogBuild || view.state === deviceSeen) return;
  deviceSeen = view.state;
  if (view.state === "active" && backend().sites.current().state.state !== "ready") void backend().sites.refresh();
}

// Spool runners (spool.ts)

/** The spool runner going on, if any. */
let spool: Spool | null = null;

/** A job's site: from the checkout its job names (siteBundles.ts), or this app's own. */
function spoolAdapter(job: SpoolJob): Adapter {
  return job.sites ? siteFrom(job.sites, job.site) : findAdapter(job.site);
}

/**
 * Whether `--spool-guard`'s command says to wait: it exits 0, printing why (the captain's app's
 * pid). A command that can't be run waits too, as nothing then says it's safe to go on.
 */
function spoolGuard(): Promise<string | null> {
  const command = option("--spool-guard");
  if (!command) return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile(command, { timeout: 15_000 }, (err, stdout) => {
      if (!err) resolve(`${path.basename(command)} says to wait${stdout.trim() ? ` (${stdout.trim().split("\n")[0]})` : ""}`);
      else if (typeof (err as { code?: unknown }).code === "number") resolve(null);
      else resolve(`${path.basename(command)} couldn't be run (${err.message})`);
    });
  });
}

/**
 * `--yolo-spool`: runs the spool in <dir> until SIGTERM. Each job's site runs as a YOLO run's does
 * ("park": a hand-off sets it aside, and it stops at its time limit), in a hidden window in the
 * browser storage of the profile its job names, with that profile's values, Gmail and ledger.
 */
async function runSpool(dir: string): Promise<void> {
  const [width, height] = site.getBounds().width > 0 ? [site.getBounds().width, site.getBounds().height] : [1280, 900];
  spool = new Spool({
    dir,
    mode: trial ? "test" : "create-accounts",
    rules: { ...PACE, parallel: spoolParallel },
    resolve: async (job): Promise<SpoolEntry> => {
      // Only for the account signed in here, let in by the backend within the day: refused otherwise, saying why.
      await spoolAccount();
      const adapter = spoolAdapter(job);
      const { email } = await withProfile(job.profile, profileForRun);
      return { job, platform: sitePlatform(adapter), senders: sendersOf(adapter), email };
    },
    quota: (platform, email, pending, pendingHere) => quotas.state(platform, email, Date.now(), pending, pendingHere),
    run: async (entry, say, files) => {
      const evidence: string[] = [];
      await spoolAccount();
      return spoolJob.run({ say, evidence, screenshot: files.screenshot }, () => withProfile(entry.job.profile, async () => {
        const adapter = spoolAdapter(entry.job);
        const profile = await profileForRun();
        // A job is a site run alone, of its profile's person (claimed, or refused past the plan's
        // people): on OneProfile Run, charged unless a pass of the last day, or its own run, covers it.
        const charge = await chargedForRun(await claimed(profile), adapter.id);
        // The lane tells the request filter which site it is open on, as a --yolo queue's lanes
        // do: a --first-party-only test runner's loads then keep to that site's own domains.
        let lane: Lane & { close(): void };
        try {
          lane = hiddenLane({ partition: profilePartition(), parent: sidebar, width, height, allowed: isAllowedUrl, opened: (contents, site) => requests.open(contents, site) });
        } catch (err) {
          void charge.failed(err);
          throw err;
        }
        await charge.begin().catch((err: unknown) => {
          lane.close();
          throw err;
        });
        // Ended by the watchdog: a run that doesn't stop within 15 s loses its window, so a page
        // stuck in a load or a script can't keep it.
        files.stop.addEventListener("abort", () => setTimeout(() => lane.close(), 15_000), { once: true });
        try {
          return { ...(await runSite(adapter, profile, "park", undefined, lane, files.stop)), evidence };
        } finally {
          lane.close();
        }
      }));
    },
    paused: spoolGuard,
    log: (line) => console.log(line),
  });
  // The app the captain opens in this userData shows what the runner does (runnerPresence.ts).
  const unannounce = announceRunner(app.getPath("userData"), dir, trial ? "test" : "create-accounts");
  process.on("exit", unannounce);
  // Its browser storage only while no site runs, and the captain's app, which shares it, is closed.
  tidyNowAndThen(() => !spool || spool.busy);
  try {
    await spool.loop();
  } finally {
    unannounce();
  }
}

/** Started for a command-line run rather than to be used: what goes wrong is printed, not shown in a dialog. */
const commandLine = cliYoloIds !== undefined || healthIds !== undefined || testRun || spoolDir !== undefined || ["--snapshot", "--count-emails", "--unsubscribe", "--explore", "--dump-site", "--skip-site", "--unskip-site", "--export-ledger"].some((flag) => process.argv.includes(flag));

/**
 * The user's own launches run one copy of the app at a time (background.ts, userLaunch): another,
 * from the Start menu, the Dock or the login item while the app is open, brings the open copy's
 * window to the front and ends: two would work the same profiles, sign-in and session at once.
 * Command-line runs and scripts' launches take no lock: they run many copies at once, as before.
 */
if (!commandLine && userLaunch(process.argv, process.env) && !app.requestSingleInstanceLock()) {
  console.log(`${PRODUCT_NAME} is open already: its window is brought to the front`);
  app.exit(0);
}
app.on("second-instance", () => {
  if (focusKeychainScreen() || !sidebar || sidebar.isDestroyed()) return;
  if (sidebar.isMinimized()) sidebar.restore();
  sidebar.show();
  if (process.platform === "darwin") app.focus({ steal: true });
  sidebar.focus();
});

/**
 * `--export-ledger`: prints the site ledgers of every profile of the account signed in, decrypted,
 * as one line of JSON after "LEDGER ", for the owner's tools, which can't read the sealed files:
 * each profile's id and name, and its real and test ledgers as saved (null for none), each as
 * `{ salt, profiles: { <email key>: { <site id>: SiteRecord } } }`.
 */
function exportLedgers(): void {
  const profiles = profilesHere().map(({ id, name }) => {
    const { dir } = profileStore(id);
    return { id, name, ledger: savedLedger(dir, false), testLedger: savedLedger(dir, true) };
  });
  console.log(`LEDGER ${JSON.stringify({ profiles })}`);
}

/**
 * A command-line run's account: the one signed in to the app on this computer, as its session lease
 * is (the sign-in and the backend's last answer are the installation's, in the real userData), its
 * profiles then in use (--profile's, or its active one). No account signed in, or one the backend
 * didn't let in within the day (asked again past it), the run reads no profile and ends, saying why.
 */
async function openAccount(): Promise<boolean> {
  const view = await backend().gate.check(true);
  const owner = backend().auth.userId();
  if (view.state === "open" && owner) {
    try {
      useAccount(owner, profileName);
      openFor = owner;
      return true;
    } catch (err) {
      console.error(`${PRODUCT_NAME} couldn't open the saved profiles: ${err instanceof Error ? err.message : String(err)}`);
    }
  } else console.error(`${PRODUCT_NAME}: ${shutReason(view)}`);
  app.exit(1);
  return false;
}

/**
 * Opens the saved profiles (profiles.ts), migrating an older version's one, and seals the results
 * an older version kept in plaintext (sealing.ts), or ends the app saying why it can't.
 */
function openSavedProfiles(): boolean {
  try {
    // No account's profiles yet: the gate's (followGate, openAccount).
    const notice = openProfiles(app.getPath("userData"), vault, null);
    if (notice) warnUser(notice);
    for (const sealed of sealUserData(app.getPath("userData"), vault, BUILD === "customer")) warnUser(sealed);
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`${PRODUCT_NAME} couldn't open the saved profiles: ${message}`);
    if (!commandLine && !background) dialog.showErrorBox(t("{app} couldn't open your profiles", { app: PRODUCT_NAME }), localize(message));
    app.exit(1);
    return false;
  }
}

app.whenReady().then(async () => {
  // Before anything of the saved data is read: the site catalog's copy is sealed too.
  if (!(await openKeychain())) return;
  if (catalogBuild) {
    const ready = watchCatalog();
    // A command-line run takes the sites there are once the backend answered; the app lists them as they come.
    if ((commandLine && !process.argv.includes("--snapshot")) || process.argv.includes("--list-sites")) await ready;
  }
  takeYoloSection();
  if (process.argv.includes("--list-sites")) {
    // For scripts/test-sites.mjs: every site, what a test run of it does outside the app, the
    // platform it runs on (scripts/platforms.mjs counts them), and whether it is a simple sign-up.
    console.log(`SITES ${JSON.stringify(adapters.map((a) => ({ id: a.id, name: a.name, kind: a.kind ?? "prequal", testRunSideEffect: a.testRunSideEffect, platform: sitePlatform(a).name, simple: isSimpleSignup(a) })))}`);
    app.quit();
    return;
  }
  if (!openSavedProfiles()) return;
  // What the app writes of the profiles is backed up (backupSync.ts); a command-line run's is backed up by the app.
  if (!commandLine) onProfilesWritten(() => backupSync?.changed());
  const snapshotting = process.argv.includes("--snapshot");
  if (commandLine && !snapshotting) {
    if (!(await openAccount())) return;
    if (process.argv.includes("--export-ledger")) {
      try {
        exportLedgers();
        app.quit();
      } catch (err) {
        console.error(`${PRODUCT_NAME} couldn't read the site ledgers: ${err instanceof Error ? err.message : String(err)}`);
        app.exit(1);
      }
      return;
    }
  } else if (snapshotting) {
    followGate(snapshotGate!);
  } else {
    // The app: open where the backend let the account in within the day, and asked again now.
    backend().gate.onChange(followGate);
    backend().gate.onChange(sendProfileLimit);
    // A new privacy policy accepted may let Welcome offers be turned on.
    backend().gate.onChange(() => appOpen() && void welcomeOffers.publish());
    backend().subscription.onAnswer(sendProfileLimit);
    // The health check is offered to the owner and testers: told again as the account, or its role, changes.
    backend().gate.onChange(sendHealth);
    backend().subscription.onChange(sendHealth);
    followGate(backend().gate.view());
    void backend().gate.check();
    // Whether the backend still serves this version, before any sign-in: GET /health's minimum.
    void backend().status.check();
  }
  registerIpc();
  loadTheme();
  startLanguage();
  setMenu();
  createWindow();
  closeKeychainScreen?.();
  const snapshotIndex = process.argv.indexOf("--snapshot");
  if (snapshotIndex !== -1) {
    const dir = process.argv[snapshotIndex + 1] ?? path.join(app.getPath("temp"), "prequal-snapshots");
    await (overviewShot ? snapshotOverview(dir) : adShots ? (adVideo ? snapshotVideo(dir) : snapshotAds(dir)) : fixtureCount !== null ? snapshotScale(dir) : snapshotUi(dir));
    app.quit();
    return;
  }
  if (healthIds) {
    try {
      await healthUi();
    } catch (err) {
      console.error(err);
      app.exit(1);
      return;
    }
    app.quit();
    return;
  }
  if (spoolDir) {
    await runSpool(spoolDir);
    app.quit();
    return;
  }
  if (cliYoloIds) {
    try {
      await yoloUi(cliYoloIds);
    } catch (err) {
      console.error(err);
      app.exit(1);
      return;
    }
    app.quit();
    return;
  }
  if (testRun) {
    // `--test-run <site>[,<site>...]`: runs each site with the saved profile, never submitting.
    const ids = (process.argv[process.argv.indexOf("--test-run") + 1] ?? "").split(",").filter(Boolean);
    await new Promise<void>((resolve) => sidebar.webContents.once("did-finish-load", () => resolve()));
    for (const id of ids.length ? ids : adapters.map((a) => a.id)) {
      let profile: Profile | null = null;
      try {
        profile = await profileForRun();
        await runSite(findAdapter(id), profile, "single");
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.log(`TEST ${id} failed: ${profile ? redactReason(profile, message) : message}`);
      }
    }
    app.quit();
    return;
  }
  if (process.argv.includes("--count-emails")) {
    await countEmails(option("--count-emails") ?? "");
    app.quit();
    return;
  }
  if (process.argv.includes("--unsubscribe")) {
    try {
      if (await unsubscribe(option("--unsubscribe") ?? "", option("--since") ?? "")) app.quit();
      else app.exit(1);
    } catch (err) {
      console.error(err instanceof Error ? err.message : err);
      app.exit(1);
    }
    return;
  }
  if (process.argv.includes("--skip-site") || process.argv.includes("--unskip-site")) {
    try {
      await skipSite(option("--skip-site") ?? option("--unskip-site") ?? "", process.argv.includes("--skip-site") ? option("--reason") ?? "" : null);
      app.quit();
    } catch (err) {
      console.error(err instanceof Error ? err.message : err);
      app.exit(1);
    }
    return;
  }
  if (process.argv.includes("--explore")) {
    if (await exploreSite(option("--explore") ?? "")) app.quit();
    else app.exit(1);
    return;
  }
  const dumpIndex = process.argv.indexOf("--dump-site");
  if (dumpIndex !== -1) {
    try {
      await dumpSite(process.argv[dumpIndex + 1] ?? "");
    } catch (err) {
      console.error(err);
    }
    app.quit();
    return;
  }
  started();
  // A spool runner using the same browser storage keeps it as it is.
  tidyNowAndThen(runGoingOn);
  startUpdates();
  startNotices();
  startSchedules();
  startPhones();
  // From here on an error nothing caught is logged and shown, and the app goes on: a dialog
  // would sit over a run in progress, and quitting would cut it short.
  process.on("uncaughtException", (err) => caughtLate("uncaught exception", err));
  process.on("unhandledRejection", (err) => caughtLate("unhandled rejection", err));
});

/** Whether a run goes on: one in the app, or a spool runner sharing its userData. */
function runGoingOn(): boolean {
  return !!activeRun || !!sideRuns.size || yoloGoing() || !!health || !!liveRunner(app.getPath("userData"));
}

/** The app's updates (updates.ts): null while this launch takes none. */
let updates: Updates | null = null;

/** Checks for updates from here on, as this launch takes them (updateMode). */
function startUpdates(): void {
  const built = builtBackend();
  const configured = built.state === "configured" ? built : null;
  const mode = updateMode({
    packaged: app.isPackaged,
    platform: process.platform,
    argv: process.argv,
    env: process.env,
    scripted: commandLine || background,
    downloadsUrl: configured?.downloadsUrl,
    // The installer's copy: its uninstaller beside it, and the update config the release build wrote.
    installed: process.platform === "win32" && app.isPackaged && existsSync(path.join(path.dirname(process.execPath), `Uninstall ${PRODUCT_NAME}.exe`)) && existsSync(path.join(process.resourcesPath, "app-update.yml")),
    swapBlocked: process.platform !== "darwin" ? null : !app.isPackaged ? "It can't install itself: this is the checkout's build, not an installed app." : !configured?.catalogPublicKey ? "It can't install itself: this build has no key to check an update with." : swapBlocker(bundleOf(process.execPath)),
  });
  if (mode.mode === "off") {
    console.log(`UPDATES off: ${mode.reason}`);
    return;
  }
  const feed = { provider: "generic", url: mode.feedUrl } as const;
  const checker = process.platform === "darwin" ? new MacUpdater(feed) : new NsisUpdater(feed);
  // Its errors come as a line, not a stack: being offline is no surprise.
  checker.logger = { info: logUpdate, warn: logUpdate, error: (message: unknown) => logUpdate(String(message).split("\n")[0] ?? "") };
  // PQ_UPDATES=1 from the checkout: electron-updater checks only an installed build otherwise.
  checker.forceDevUpdateConfig = !app.isPackaged;
  // The installer is the whole app, never a web installer fetching it.
  checker.disableWebInstaller = true;
  // A Mac's copy that can replace itself downloads, checks and installs its updates itself (macUpdates.ts).
  const updater: Updater =
    process.platform === "darwin" && mode.mode === "install" && configured?.catalogPublicKey
      ? new MacSwapUpdater({
          checker,
          feedUrl: mode.feedUrl,
          execPath: process.execPath,
          environment: configured.environment,
          publicKey: configured.catalogPublicKey,
          requirement: APP_REQUIREMENT,
          // The environment's own (the data folder's name), so another environment's copy keeps its download.
          workDir: path.join(app.getPath("temp"), `${path.basename(app.getPath("userData"))} update`),
          log: logUpdate,
          startSwap: (swap) => startSwap(swap, path.join(app.getPath("userData"), "logs", "updates.log")),
          quit: () => app.quit(),
          onQuit: (listener) => app.once("quit", listener),
          // In electron-updater's own session, as its check is: no cookie of the app's.
          fetch: (url) => session.fromPartition("electron-updater").fetch(url, { cache: "no-store" }),
        })
      : checker;
  updates = new Updates({
    mode: mode.mode,
    feedUrl: mode.feedUrl,
    ...(mode.reason ? { reason: mode.reason } : {}),
    updater,
    busy: runGoingOn,
    changed: (view) => {
      toSidebar("update:changed", view);
      if (backendApi?.updates.current()) toSidebar("update:required", updateRequiredView());
    },
    log: logUpdate,
  });
  updates.start();
  logUpdate(`Updates on (${mode.mode}${mode.reason ? `: ${mode.reason}` : ""}), from ${mode.feedUrl}, at version ${app.getVersion()}`);
}

/** This start's What's new (whatsNew.ts), made as the sidebar first asks: null in a command-line or --isolated run, which neither shows nor records it. */
let whatsNew: WhatsNew | null = null;

function whatsNewOf(): WhatsNew | null {
  if (commandLine || process.argv.includes("--isolated")) return null;
  return (whatsNew ??= new WhatsNew(accountUserData, app.getVersion(), usedBeforeStart, logError));
}

/** The owner's notice (notice.ts): null while this launch shows none. */
let notices: Notices | null = null;

/** Reads the notice from here on, in the app itself: never in a command-line, --isolated or spool run. */
function startNotices(): void {
  const built = builtBackend();
  if (commandLine || background || built.state !== "configured" || !built.downloadsUrl) return;
  notices = new Notices({ downloadsUrl: built.downloadsUrl, changed: (view) => toSidebar("notice:changed", view), log: logNotice });
  notices.start();
}

/** An error nothing caught, once the app has started: logged with its stack, and told to the user in a line. */
function caughtLate(kind: string, err: unknown): void {
  console.error(`${PRODUCT_NAME}: ${kind}`, err);
  logError(`${kind.toUpperCase()} ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  warnUser(msg("Something went wrong in the app: {problem}. It goes on; the details are in logs/errors.log.", { problem: err instanceof Error ? err.message : String(err) }));
}

app.on("window-all-closed", () => app.quit());

/**
 * Quitting while a run goes on (SIGTERM or SIGINT, as a supervisor sends to end a run that has
 * stopped moving, or the app's own Quit): the run is stopped first, as the sidebar's Stop stops it,
 * so its site ends as stopped, a YOLO run's summary is saved and a command-line run prints it, and
 * the app then quits. A run that doesn't settle within 15 s is left as it is.
 */
let quitWhenSettled = false;
app.on("before-quit", (event) => {
  // A spool runner's first: no new job starts, and those running end as they would (runSpool then quits).
  if (spool && !spool.isDraining) {
    event.preventDefault();
    spool.drain();
    return;
  }
  if (quitWhenSettled || (!yoloGoing() && !activeRun && !sideRuns.size)) {
    settleBackend(event);
    return;
  }
  event.preventDefault();
  quitWhenSettled = true;
  console.log("Quitting: stopping the run going on first");
  stopYolo();
  for (const run of [...sideRuns, ...(activeRun ? [activeRun] : [])]) run.controller.abort(new Error(msg("Stopped: the app is quitting")));
  if (site.webContents && !site.webContents.isDestroyed()) site.webContents.stop();
  const settled = (yoloDone ?? Promise.resolve()).catch(() => undefined);
  // A second on, so a command-line run, which polls, prints its summary first.
  void Promise.race([settled, new Promise((resolve) => setTimeout(resolve, 15_000))]).then(() => setTimeout(() => app.quit(), 1000));
});
/**
 * As the app quits, the account's session is given up, so another computer can take it at once,
 * and the site outcomes waiting are sent (tellOutcome): a few seconds at most, then the app quits
 * whatever came of them. The session is kept while a spool runner of this userData goes on, as it
 * is the installation's, which it shares (it lapses by itself otherwise, 5 minutes after its last
 * renewal).
 */
let backendSettled = false;
function settleBackend(event: { preventDefault(): void }): void {
  if (backendSettled || !backendApi) return;
  const session = backendApi.session.holds() && !liveRunner(app.getPath("userData"));
  const outcomes = backendApi.outcomes.pending() > 0;
  if (!session && !outcomes) return;
  backendSettled = true;
  event.preventDefault();
  const settling = Promise.allSettled([session ? backendApi.session.end() : null, outcomes ? backendApi.outcomes.flush() : null]);
  void Promise.race([settling, new Promise((resolve) => setTimeout(resolve, 5000))]).finally(() => app.quit());
}

// A Keychain helper still waiting on macOS's question (keychain.ts) ends with the app.
app.on("will-quit", stopAsking);

// Node's own handling of these ends the process at once; they quit the app instead, as above.
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => app.quit());
