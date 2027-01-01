// The preload of the site list's e2e test (siteList.e2e.ts): the sidebar's api, answered from
// fixtureSites rather than the main process, for two profiles. `window.testHooks` lets the test
// send what main would (a run's status) and see what the sidebar asked for (the sites it ran).
import { contextBridge } from "electron";
import { fixtureSites } from "../src/main/fixtureSites";
import { NO_GMAIL } from "../src/shared/gmailClient";
import type { Api, AuthView, OfferedAnswer, PhoneView, ProfileInput, ProfileView, ScheduleView, WelcomeOffersView } from "../src/shared/types";

const count = Number(process.argv.find((a) => a.startsWith("--fixture-sites="))?.split("=")[1] ?? 1500);
const { sites, records, other } = fixtureSites(count);
const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
const on = (channel: string) => (callback: (...args: never[]) => void) => {
  listeners.set(channel, [...(listeners.get(channel) ?? []), callback as (...args: unknown[]) => void]);
};
const ran: string[] = [];
/** The sections whose YOLO run the sidebar planned for the profile in use, in order (the other profiles' plans, for a run of several, aren't counted). */
const planned: string[] = [];
/** What the update banner asked for: "install", "download". */
const updateActions: string[] = [];
/** What the Report a problem dialog asked for: the notes it prepared, the reports it sent, and each time it opened or closed. */
const reports = { prepared: [] as string[], sent: [] as string[], shown: [] as boolean[] };
/** Other profiles' answers the editor is offered (testHooks.offer), and the profiles it saved. */
let offers: OfferedAnswer[] = [];
const savedProfiles: ProfileInput[] = [];
/** The sites each YOLO plan runs and leaves out as done (testHooks.yoloPlan): none, unless a check sets them. */
let yoloPlan = { count: 0, done: 0 };

const profile = {
  firstName: "Sam", middleName: "", lastName: "Sample", nameSuffix: "", dateOfBirth: "1990-01-01", email: "sam@example.com", username: "",
  phone: "5555550100", phoneType: "mobile", addressLine1: "1 Example Street", addressLine2: "", city: "Springfield", state: "IL", zip: "00000",
  annualIncome: 50000, netAnnualIncome: null, incomePeriod: "annual", netIncomePeriod: "annual", benefitIncome: "no", monthlyHousingPayment: 1000,
  housingStatus: "rent", employmentStatus: "employed", occupation: "Teacher", employmentLength: "", education: "", bankAccounts: "checking",
  cashAdvance: "no", usCitizen: "yes", otherCitizenship: "no", preferredLanguage: "english", namePrefix: "", gender: "", monthlyExpenses: null,
  jobCategory: "", employerName: "", employerPhone: "", student: "", creditRepair: "", cardPreference: "", balanceTransfer: "", loanAmount: null,
  loanPurpose: "", vehicle: "", politicallyExposed: "", securityQuestion: "", agreeToTerms: "yes", contactConsent: "",
  driversLicenseState: "", driversLicenseIssued: "", driversLicenseExpires: "", maritalStatus: "", currentlyInsured: "",
  vehicleYear: null, vehicleMake: "", vehicleModel: "", vehicleVin: "", vehicleAnnualMiles: null, vehicleUse: "",
  petName: "", petSpecies: "", petBreed: "", petAge: null, petSex: "", homeType: "", homeYearBuilt: null, homeSquareFeet: null,
  heightFeet: null, heightInches: null, weightPounds: null, tobaccoUse: "",
  petNeutered: "", petSize: "", petConditions: "", healthConditions: "",
  savedAnswers: [], siteQuestions: [],
  ssnLast4: "0000", hasAccountPassword: true, hasAccountPasswordNoSpecial: false, hasAccountPasswordLong: false, hasAccountPasswordLongSpecial: false, hasSecurityAnswer: false, hasDriversLicenseNumber: false,
} as unknown as ProfileView;

const profiles = { active: "a", profiles: [{ id: "a", name: "Sam Sample" }, { id: "b", name: "Sam Sample Jr" }], saved: ["a", "b"] };
const none = () => {};
/** No phone paired: the Phone card's view in a build with a backend, signed in. */
const noPhone: PhoneView = { state: "ready", remote: true, pairs: [], max: 5, pairing: null, connected: false, problem: null };
/** Welcome offers never turned on, Gmail not connected. */
const noWelcome: WelcomeOffersView = { agreed: true, on: false, connected: false, elsewhere: null, checking: null, last: null, offers: [] };
const noSchedule: ScheduleView = { schedule: null, next: null, last: null, openAtLogin: false, loginItems: false };
const noAccount: AuthView = { available: false, email: null, step: null, terms: null, lastEmail: null, notice: null, emailChange: null };
const noBackend = async (): Promise<AuthView> => {
  throw new Error("This build of the app has no account service to sign in to.");
};

const api: Api = {
  getProfiles: async () => profiles,
  switchProfile: async () => profiles,
  addProfile: async () => profiles,
  renameProfile: async () => profiles,
  deleteProfile: async () => profiles,
  profileLimit: async () => ({ max: null, tester: false }),
  refreshProfileLimit: async () => undefined,
  setLimits: async () => ({ maxProfiles: null, maxDevices: null, set: { maxProfiles: "plan", maxDevices: "plan" }, defaults: { maxProfiles: null, maxDevices: null }, profiles: 0, computers: 0 }),
  onProfileLimit: on("profileLimit"),
  exportProfiles: async () => null,
  chooseMoveFile: async () => null,
  unlockMoveFile: async () => {
    throw new Error("No move file in this test");
  },
  importMoveFile: async () => ({ ...profiles, added: [], replaced: [] }),
  cancelMoveFile: async () => undefined,
  backupStatus: async () => ({ state: "off" }),
  onBackup: on("backup"),
  turnOnBackup: async () => ({ state: "off" }),
  unlockBackup: async () => {
    throw new Error("No backup in this test");
  },
  restoreBackup: async () => ({ ...profiles, added: [], replaced: [] }),
  backUpNow: async () => ({ state: "off" }),
  backupVersions: async () => [],
  openBackupVersion: async () => {
    throw new Error("No backup in this test");
  },
  restoreBackupVersion: async () => ({ ...profiles, added: [], replaced: [] }),
  cancelBackupRestore: async () => undefined,
  stopBackup: async () => ({ state: "off" }),
  deleteBackup: async () => ({ state: "off" }),
  resolveBackupConflict: async () => profiles,
  onProfilesSynced: on("profilesSynced"),
  backupEditing: () => undefined,
  onBackupNotice: on("backupNotice"),
  getProfile: async () => profile,
  saveProfile: async (input) => {
    savedProfiles.push(input);
    return profile;
  },
  otherSiteAnswers: async () => offers,
  checkProfile: async () => null,
  revealSecret: async () => "",
  onProfile: on("profile"),
  listSites: async () => sites,
  sitesStatus: async () => ({ source: "bundled", state: "ready", message: null }),
  onSites: on("sites"),
  runSite: async (id) => {
    ran.push(id);
  },
  testSite: async (id) => {
    ran.push(`test:${id}`);
  },
  currentRun: async () => null,
  resume: none,
  skip: none,
  reload: none,
  cancel: none,
  onStatus: on("status"),
  maxParallel: async () => 8,
  planYolo: async (section, profile) => {
    if (profile == null) planned.push(section);
    return { kind: section, ...yoloPlan, test: true };
  },
  startYolo: async () => {},
  resumeYolo: async () => {},
  resumePlans: async () => [],
  planPass: async (section) => ({ kind: section, count: 0, done: 0, test: true }),
  startPass: async () => {},
  stopYolo: none,
  endYoloWait: none,
  lastYoloRuns: async () => [],
  onYolo: on("yolo"),
  yoloGroup: async () => null,
  onYoloGroup: on("yolo-group"),
  siteLedger: async () => records,
  onLedger: on("ledger"),
  onOthersLedger: on("ledger-others"),
  openOfferSite: none,
  markDone: async () => [],
  profileProgress: async () => [
    { id: "a", name: "Sam Sample", accounts: Object.keys(records).filter((id) => records[id]!.account), done: [], skipped: [] },
    { id: "b", name: "Sam Sample Jr", ...other },
  ],
  getGmail: async () => NO_GMAIL,
  saveGmailClient: async () => NO_GMAIL,
  connectGmail: async () => NO_GMAIL,
  cancelGmailConnect: none,
  disconnectGmail: async () => NO_GMAIL,
  gmailForwards: async () => NO_GMAIL,
  openGmailGuideLink: () => undefined,
  onGmail: on("gmail"),
  inboxCleanup: async () => ({ on: false, withSchedule: false, connected: false, going: null, last: null, sites: [] }),
  setInboxCleanup: async (on, withSchedule) => ({ on, withSchedule, connected: false, going: null, last: null, sites: [] }),
  cleanInbox: async () => ({ on: true, withSchedule: false, connected: false, going: null, last: null, sites: [] }),
  stopInboxCleanup: none,
  onInboxCleanup: on("inbox"),
  welcomeOffers: async () => noWelcome,
  setWelcomeOffers: async (on) => ({ ...noWelcome, on }),
  checkWelcomeOffers: async () => noWelcome,
  markWelcomeOffer: async () => noWelcome,
  copyWelcomeCode: none,
  openWelcomeStore: none,
  onWelcomeOffers: on("welcome"),
  panel: async () => ({ siteId: null, open: false }),
  onPanel: on("panel"),
  openPanel: none,
  closePanel: none,
  setPanelTop: none,
  onFind: on("find"),
  getHealth: async () => ({ offered: false, check: null, lastFull: null, due: false }),
  planHealth: async () => ({ count: 0, concurrency: 3, minutes: 0, address: null }),
  startHealth: async () => {},
  stopHealth: none,
  onHealth: on("health"),
  getSchedule: async () => noSchedule,
  saveSchedule: async () => noSchedule,
  removeSchedule: async () => noSchedule,
  setOpenAtLogin: async () => noSchedule,
  stopScheduled: none,
  onSchedule: on("schedule"),
  getPhone: async () => noPhone,
  pairPhone: async () => noPhone,
  cancelPhonePairing: async () => noPhone,
  unpairPhone: async () => noPhone,
  setRemoteControl: async () => noPhone,
  onPhone: on("phone"),
  onProfilesSwitched: on("profilesSwitched"),
  setEditing: none,
  getTheme: async () => "light",
  setTheme: async () => {},
  language: "en",
  setLanguage: async () => {},
  getImproveSites: async () => ({ offered: false, on: true }),
  setImproveSites: async (on) => ({ offered: false, on }),
  warnings: async () => [],
  onWarning: on("warning"),
  background: async () => null,
  backendStatus: async () => ({ environment: null, state: "unconfigured", detail: "this build names no backend" }),
  getNotice: async () => null,
  onNotice: on("notice"),
  openNotice: () => undefined,
  getWhatsNew: async () => ({ version: "1.0.0", recent: [], history: [], unseen: false }),
  whatsNewSeen: () => undefined,
  coverWhatsNew: () => undefined,
  onShowWhatsNew: on("whatsNew"),
  getUpdate: async () => ({ state: "none" }),
  onUpdate: on("update"),
  installUpdate: async () => {
    updateActions.push("install");
    return true;
  },
  downloadUpdate: () => updateActions.push("download"),
  getUpdateRequired: async () => ({ required: false }),
  onUpdateRequired: on("updateRequired"),
  updateNow: async () => void updateActions.push("update now"),
  openInstaller: () => updateActions.push("installer"),
  // No backend, so no account: the Account card stays hidden.
  getAuth: async () => noAccount,
  getPlan: async () => ({ state: "unknown", plan: null, maxProfiles: null, usage: null, role: null, testerEndsAt: null, businessPriceCents: null, businessEndsAt: null, allowed: false, reason: null, trialSignupsLeft: null, trialSignups: null, periodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, interval: null }),
  getUpgrade: async () => ({ open: true, message: null }),
  startUpgrade: async () => ({ open: true, message: null }),
  signUp: noBackend,
  resendCode: noBackend,
  signIn: noBackend,
  setNewPassword: noBackend,
  submitMfaCode: noBackend,
  forgotPassword: noBackend,
  resetPassword: noBackend,
  acceptTerms: noBackend,
  signOut: async () => noAccount,
  cancelAuth: async () => noAccount,
  startEmailChange: async () => noAccount,
  resendEmailCode: async () => noAccount,
  confirmEmailChange: async () => noAccount,
  cancelEmailChange: async () => noAccount,
  openAccountDocument: none,
  onAuth: on("auth"),
  onPlan: on("plan"),
  getDevices: async () => ({ state: "unknown", devices: [], limits: null, problem: null, notice: null }),
  removeDevice: async () => {
    throw new Error("This build of the app has no account service.");
  },
  downloadAccountData: async () => {
    throw new Error("This build of the app has no account service.");
  },
  deleteAccount: async () => {
    throw new Error("This build of the app has no account service.");
  },
  onDevices: on("devices"),
  onProfileClaim: on("profileClaim"),
  replacePerson: async () => ({ profile: "Sam Sample", included: true, used: 2, max: 2, change: "swapped" as const, swapsLeft: 1, swapsPer30Days: 2 }),
  getRunPayment: async () => null,
  onRunPayment: on("runPayment"),
  getTesters: async () => ({ state: "unknown", testers: [], problem: null, notice: null, issued: null }),
  dismissTesterPassword: async () => ({ state: "unknown", testers: [], problem: null, notice: null, issued: null }),
  copyTesterPassword: async () => false,
  inviteTester: async () => {
    throw new Error("This build of the app has no account service.");
  },
  cancelTester: async () => {
    throw new Error("This build of the app has no account service.");
  },
  onTesters: on("testers"),
  getBusiness: async () => ({ state: "unknown", accounts: [], problem: null, notice: null, issued: null }),
  dismissBusinessPassword: async () => ({ state: "unknown", accounts: [], problem: null, notice: null, issued: null }),
  copyBusinessPassword: async () => false,
  inviteBusiness: async () => {
    throw new Error("This build of the app has no account service.");
  },
  changeBusinessPrice: async () => {
    throw new Error("This build of the app has no account service.");
  },
  endBusiness: async () => {
    throw new Error("This build of the app has no account service.");
  },
  onBusiness: on("business"),
  getAdminOverview: async () => ({ state: "unknown", data: null, problem: null }),
  getAdminRuns: async () => ({ state: "unknown", data: null, problem: null }),
  getSiteProblems: async () => ({ state: "unknown", data: null, problem: null }),
  openSiteFile: () => undefined,
  getCustomers: async () => ({ state: "unknown", data: null, problem: null }),
  getSiteRequests: async () => ({ state: "unknown", data: null, problem: null }),
  setSiteRequestStatus: async () => {
    throw new Error("This build of the app has no account service.");
  },
  suggestSite: async () => {
    throw new Error("This build of the app has no account service.");
  },
  getReports: async () => ({ state: "unknown", data: null, problem: null }),
  getReport: async () => {
    throw new Error("This build of the app has no account service.");
  },
  saveReport: async () => null,
  // A report as main would prepare it, its note scrubbed as main's is (a made-up profile's name and an email taken out).
  prepareReport: async (note) => {
    const sent = note.trim().replace(/Sam Sample/g, "[profile]").replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[email]");
    reports.prepared.push(note);
    const text = "2026-10-17T21:45:46.412Z Checking for update\n2026-10-17T21:45:46.801Z Update for version 1.2.9 is not available\n";
    return { id: `p${reports.prepared.length}`, note: sent || null, app: { version: "1.2.9", environment: "dev", build: "internal", platform: "darwin", arch: "arm64", os: "macOS 15.6" }, account: null, logs: [{ name: "updates.log", text, truncated: false, bytes: text.length }], bytes: 400 };
  },
  sendReport: async (id) => {
    reports.sent.push(id);
    return "Thanks. Your report was sent: its reference is 3F2A9C1B. We'll look into it.";
  },
  reportShown: (open) => void reports.shown.push(open),
  getSwitchQuote: async () => null,
  getRewards: async () => ({ state: "unknown", referral: null, referredBy: null, canEnterCode: false, promotion: null, canRedeem: false, notice: null }),
  enterReferralCode: async () => ({ state: "unknown", referral: null, referredBy: null, canEnterCode: false, promotion: null, canRedeem: false, notice: null }),
  redeemPromotion: async () => ({ state: "unknown", referral: null, referredBy: null, canEnterCode: false, promotion: null, canRedeem: false, notice: null }),
  copyReferralLink: async () => false,
  onRewards: on("rewards"),
  getPromotions: async () => ({ state: "unknown", promotions: [], problem: null, notice: null }),
  createPromotion: async () => ({ state: "unknown", promotions: [], problem: null, notice: null }),
  endPromotion: async () => ({ state: "unknown", promotions: [], problem: null, notice: null }),
  onPromotions: on("promotions"),
  getSession: async () => ({ state: "unknown", heldBy: null, screen: false, problem: null, notice: null }),
  takeOverSession: async () => {
    throw new Error("This build of the app has no account service.");
  },
  dismissSession: async () => ({ state: "unknown", heldBy: null, screen: false, problem: null, notice: null }),
  showSession: async () => ({ state: "unknown", heldBy: null, screen: false, problem: null, notice: null }),
  onSession: on("session"),
  // Signed in, as the app is once it opens: the sidebar shows the sites.
  getGate: async () => ({ state: "open", offline: false, problem: null }),
  onGate: on("gate"),
  checkGate: async () => ({ state: "open", offline: false, problem: null }),
  continueGate: async () => ({ state: "open", offline: false, problem: null }),
};

contextBridge.exposeInMainWorld("api", api);
contextBridge.exposeInMainWorld("testHooks", {
  emit: (channel: string, ...args: unknown[]) => listeners.get(channel)?.forEach((callback) => callback(...args)),
  ran: () => [...ran],
  planned: () => [...planned],
  updateActions: () => [...updateActions],
  reports: () => structuredClone(reports),
  offer: (list: OfferedAnswer[]) => {
    offers = list;
  },
  savedProfiles: () => structuredClone(savedProfiles),
  yoloPlan: (count: number, done: number) => {
    yoloPlan = { count, done };
  },
});
