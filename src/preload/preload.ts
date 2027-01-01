import { contextBridge, ipcRenderer } from "electron";
import type { Api, AuthView, BackupView, NoticeView, BusinessPanelView, PromotionsPanelView, RewardsView, GateView, DevicesView, GmailStatus, InboxCleanupView, PlanView, HealthView, PanelStatus, ProfileClaimView, ProfileLimit, ProfilesView, ProfileView, RunPaymentView, RunStatus, PhoneView, ScheduleView, SessionView, SiteRecord, SitesView, TestersView, UpdateRequiredView, UpdateView, WelcomeOffersView, YoloGroupView, YoloRun, YoloStart } from "../shared/types";

const api: Api = {
  getProfiles: () => ipcRenderer.invoke("profiles:get"),
  switchProfile: (id) => ipcRenderer.invoke("profiles:switch", id),
  addProfile: (name, copy) => ipcRenderer.invoke("profiles:add", name, copy),
  renameProfile: (id, name) => ipcRenderer.invoke("profiles:rename", id, name),
  deleteProfile: (id) => ipcRenderer.invoke("profiles:delete", id),
  profileLimit: () => ipcRenderer.invoke("profiles:limit"),
  refreshProfileLimit: () => ipcRenderer.invoke("profiles:limit-refresh"),
  onProfileLimit: (callback) => {
    ipcRenderer.on("profiles:limit", (_event, limit: ProfileLimit) => callback(limit));
  },
  exportProfiles: (passphrase, again) => ipcRenderer.invoke("move:export", passphrase, again),
  chooseMoveFile: () => ipcRenderer.invoke("move:choose"),
  unlockMoveFile: (passphrase) => ipcRenderer.invoke("move:unlock", passphrase),
  importMoveFile: (choices) => ipcRenderer.invoke("move:import", choices),
  cancelMoveFile: () => ipcRenderer.invoke("move:cancel"),
  backupStatus: () => ipcRenderer.invoke("backup:get"),
  onBackup: (callback) => {
    ipcRenderer.on("backup:status", (_event, view: BackupView) => callback(view));
  },
  turnOnBackup: (passphrase, again) => ipcRenderer.invoke("backup:turn-on", passphrase, again),
  unlockBackup: (passphrase) => ipcRenderer.invoke("backup:unlock", passphrase),
  restoreBackup: (choices) => ipcRenderer.invoke("backup:restore", choices),
  backUpNow: () => ipcRenderer.invoke("backup:now"),
  backupVersions: () => ipcRenderer.invoke("backup:versions"),
  openBackupVersion: (versionId) => ipcRenderer.invoke("backup:open-version", versionId),
  restoreBackupVersion: (choices) => ipcRenderer.invoke("backup:restore-version", choices),
  cancelBackupRestore: () => ipcRenderer.invoke("backup:cancel"),
  stopBackup: () => ipcRenderer.invoke("backup:stop"),
  deleteBackup: () => ipcRenderer.invoke("backup:delete"),
  resolveBackupConflict: (copyId, choice) => ipcRenderer.invoke("backup:resolve", copyId, choice),
  onProfilesSynced: (callback) => {
    ipcRenderer.on("profiles:synced", (_event, view: ProfilesView, reload: boolean) => callback(view, reload));
  },
  backupEditing: (editing) => ipcRenderer.send("backup:editing", editing),
  onBackupNotice: (callback) => {
    ipcRenderer.on("backup:notice", (_event, message: string, failed: boolean) => callback(message, failed));
  },
  getProfile: () => ipcRenderer.invoke("profile:get"),
  saveProfile: (input) => ipcRenderer.invoke("profile:save", input),
  otherSiteAnswers: () => ipcRenderer.invoke("profile:otherAnswers"),
  checkProfile: (ask) => ipcRenderer.invoke("profile:check", ask),
  revealSecret: (field) => ipcRenderer.invoke("profile:reveal", field),
  onProfile: (callback) => {
    ipcRenderer.on("profile:update", (_event, profile: ProfileView) => callback(profile));
  },
  listSites: () => ipcRenderer.invoke("sites:list"),
  sitesStatus: () => ipcRenderer.invoke("sites:status"),
  onSites: (callback) => {
    ipcRenderer.on("sites:changed", (_event, view: SitesView) => callback(view));
  },
  runSite: (siteId) => ipcRenderer.invoke("sites:run", siteId),
  testSite: (siteId) => ipcRenderer.invoke("sites:test", siteId),
  currentRun: () => ipcRenderer.invoke("run:current"),
  resume: () => ipcRenderer.send("run:resume"),
  skip: () => ipcRenderer.send("run:skip"),
  reload: () => ipcRenderer.send("run:reload"),
  cancel: () => ipcRenderer.send("run:cancel"),
  onStatus: (callback) => {
    ipcRenderer.on("run:status", (_event, status: RunStatus) => callback(status));
  },
  planYolo: (scope, profile = null) => ipcRenderer.invoke("yolo:plan", scope, profile),
  maxParallel: () => ipcRenderer.invoke("yolo:max-parallel"),
  startYolo: (scope, count, includeDone, parallel = 1, profiles, hardPull) => ipcRenderer.invoke("yolo:start", { scope, count, includeDone, parallel, ...(profiles ? { profiles } : {}), ...(hardPull ? { hardPull } : {}) } satisfies YoloStart),
  resumeYolo: (scope, shares) => ipcRenderer.invoke("yolo:resume", scope, shares),
  resumePlans: (scope) => ipcRenderer.invoke("yolo:resume-plan", scope),
  planPass: (section, need) => ipcRenderer.invoke("yolo:plan-pass", section, need),
  startPass: (section, need, count) => ipcRenderer.invoke("yolo:pass", section, need, count),
  stopYolo: () => ipcRenderer.send("yolo:stop"),
  endYoloWait: () => ipcRenderer.send("yolo:end-wait"),
  lastYoloRuns: () => ipcRenderer.invoke("yolo:last"),
  onYolo: (callback) => {
    ipcRenderer.on("yolo:status", (_event, run: YoloRun) => callback(run));
  },
  yoloGroup: (kind = null) => ipcRenderer.invoke("yolo:group", kind),
  onYoloGroup: (callback) => {
    ipcRenderer.on("yolo:group", (_event, group: YoloGroupView | null) => callback(group));
  },
  siteLedger: () => ipcRenderer.invoke("ledger:get"),
  onLedger: (callback) => {
    ipcRenderer.on("ledger:update", (_event, siteId: string, record: SiteRecord) => callback(siteId, record));
  },
  onOthersLedger: (callback) => {
    ipcRenderer.on("ledger:others", () => callback());
  },
  openOfferSite: (siteId) => ipcRenderer.send("offers:open", siteId),
  markDone: (profile, ids, done) => ipcRenderer.invoke("ledger:mark-done", profile, ids, done),
  profileProgress: () => ipcRenderer.invoke("ledger:profiles"),
  getGmail: () => ipcRenderer.invoke("gmail:get"),
  saveGmailClient: (clientId, clientSecret) => ipcRenderer.invoke("gmail:save-client", clientId, clientSecret),
  connectGmail: (profile) => ipcRenderer.invoke("gmail:connect", profile),
  cancelGmailConnect: () => ipcRenderer.send("gmail:cancel-connect"),
  disconnectGmail: () => ipcRenderer.invoke("gmail:disconnect"),
  gmailForwards: () => ipcRenderer.invoke("gmail:forwards"),
  openGmailGuideLink: (name) => ipcRenderer.send("gmail:open-guide-link", name),
  onGmail: (callback) => {
    ipcRenderer.on("gmail:status", (_event, status: GmailStatus) => callback(status));
  },
  inboxCleanup: () => ipcRenderer.invoke("inbox:get"),
  setInboxCleanup: (on, withSchedule) => ipcRenderer.invoke("inbox:set", on, withSchedule),
  cleanInbox: () => ipcRenderer.invoke("inbox:clean"),
  stopInboxCleanup: () => ipcRenderer.send("inbox:stop"),
  onInboxCleanup: (callback) => {
    ipcRenderer.on("inbox:status", (_event, view: InboxCleanupView) => callback(view));
  },
  welcomeOffers: () => ipcRenderer.invoke("welcome:get"),
  setWelcomeOffers: (on) => ipcRenderer.invoke("welcome:set", on),
  checkWelcomeOffers: (asked) => ipcRenderer.invoke("welcome:check", asked),
  markWelcomeOffer: (siteId, id, mark) => ipcRenderer.invoke("welcome:mark", siteId, id, mark),
  copyWelcomeCode: (code) => ipcRenderer.send("welcome:copy", code),
  openWelcomeStore: (siteId) => ipcRenderer.send("welcome:open", siteId),
  onWelcomeOffers: (callback) => {
    ipcRenderer.on("welcome:status", (_event, view: WelcomeOffersView) => callback(view));
  },
  panel: () => ipcRenderer.invoke("panel:get"),
  onPanel: (callback) => {
    ipcRenderer.on("panel:status", (_event, panel: PanelStatus) => callback(panel));
  },
  openPanel: () => ipcRenderer.send("panel:open"),
  closePanel: () => ipcRenderer.send("panel:close"),
  setPanelTop: (top) => ipcRenderer.send("panel:top", top),
  onFind: (callback) => {
    ipcRenderer.on("keys:find", () => callback());
  },
  getHealth: () => ipcRenderer.invoke("health:get"),
  planHealth: () => ipcRenderer.invoke("health:plan"),
  startHealth: (count) => ipcRenderer.invoke("health:start", count),
  stopHealth: () => ipcRenderer.send("health:stop"),
  onHealth: (callback) => {
    ipcRenderer.on("health:status", (_event, view: HealthView) => callback(view));
  },
  getSchedule: () => ipcRenderer.invoke("schedule:get"),
  saveSchedule: (schedule) => ipcRenderer.invoke("schedule:save", schedule),
  removeSchedule: () => ipcRenderer.invoke("schedule:remove"),
  setOpenAtLogin: (open) => ipcRenderer.invoke("schedule:login", open),
  stopScheduled: () => ipcRenderer.send("schedule:stop"),
  onSchedule: (callback) => {
    ipcRenderer.on("schedule:status", (_event, view: ScheduleView) => callback(view));
  },
  getPhone: () => ipcRenderer.invoke("phone:get"),
  pairPhone: () => ipcRenderer.invoke("phone:pair"),
  cancelPhonePairing: () => ipcRenderer.invoke("phone:cancel"),
  unpairPhone: (pairId) => ipcRenderer.invoke("phone:unpair", pairId),
  setRemoteControl: (on) => ipcRenderer.invoke("phone:remote", on),
  onPhone: (callback) => {
    ipcRenderer.on("phone:status", (_event, view: PhoneView) => callback(view));
  },
  onProfilesSwitched: (callback) => {
    ipcRenderer.on("profiles:switched", (_event, view: ProfilesView) => callback(view));
  },
  setEditing: (editing) => ipcRenderer.send("profile:editing", editing),
  getTheme: () => ipcRenderer.invoke("theme:get"),
  setTheme: (theme) => ipcRenderer.invoke("theme:set", theme),
  // Asked once, as the sidebar loads, before anything of it is drawn in it.
  language: ipcRenderer.sendSync("language:get"),
  setLanguage: (language) => ipcRenderer.invoke("language:set", language),
  getImproveSites: () => ipcRenderer.invoke("improve-sites:get"),
  setImproveSites: (on) => ipcRenderer.invoke("improve-sites:set", on),
  warnings: () => ipcRenderer.invoke("app:warnings"),
  background: () => ipcRenderer.invoke("background:get"),
  backendStatus: () => ipcRenderer.invoke("backend:status"),
  getAuth: () => ipcRenderer.invoke("auth:get"),
  getPlan: () => ipcRenderer.invoke("plan:get"),
  onPlan: (callback) => {
    ipcRenderer.on("plan:status", (_event, view: PlanView) => callback(view));
  },
  getUpgrade: () => ipcRenderer.invoke("upgrade:get"),
  startUpgrade: (action, plan, interval) => ipcRenderer.invoke("upgrade:start", action, plan, interval),
  getSwitchQuote: () => ipcRenderer.invoke("upgrade:quote"),
  signUp: (email, password, agreed, referralCode) => ipcRenderer.invoke("auth:sign-up", email, password, agreed, referralCode ?? ""),
  resendCode: () => ipcRenderer.invoke("auth:resend"),
  signIn: (email, password) => ipcRenderer.invoke("auth:sign-in", email, password),
  setNewPassword: (password) => ipcRenderer.invoke("auth:new-password", password),
  submitMfaCode: (code) => ipcRenderer.invoke("auth:mfa", code),
  forgotPassword: (email) => ipcRenderer.invoke("auth:forgot", email),
  resetPassword: (code, password) => ipcRenderer.invoke("auth:reset", code, password),
  acceptTerms: () => ipcRenderer.invoke("auth:accept-terms"),
  signOut: () => ipcRenderer.invoke("auth:sign-out"),
  cancelAuth: () => ipcRenderer.invoke("auth:cancel"),
  startEmailChange: (email, password, code) => ipcRenderer.invoke("auth:email-start", email, password, code),
  resendEmailCode: () => ipcRenderer.invoke("auth:email-resend"),
  confirmEmailChange: (code) => ipcRenderer.invoke("auth:email-confirm", code),
  cancelEmailChange: () => ipcRenderer.invoke("auth:email-cancel"),
  openAccountDocument: (document) => ipcRenderer.send("auth:open", document),
  onAuth: (callback) => {
    ipcRenderer.on("auth:status", (_event, view: AuthView) => callback(view));
  },
  getGate: () => ipcRenderer.invoke("gate:get"),
  onGate: (callback) => {
    ipcRenderer.on("gate:status", (_event, view: GateView) => callback(view));
  },
  checkGate: () => ipcRenderer.invoke("gate:check"),
  continueGate: () => ipcRenderer.invoke("gate:continue"),
  getSession: () => ipcRenderer.invoke("session:get"),
  takeOverSession: () => ipcRenderer.invoke("session:take-over"),
  dismissSession: () => ipcRenderer.invoke("session:dismiss"),
  showSession: () => ipcRenderer.invoke("session:show"),
  onSession: (callback) => {
    ipcRenderer.on("session:status", (_event, view: SessionView) => callback(view));
  },
  getDevices: () => ipcRenderer.invoke("devices:get"),
  removeDevice: (installationId) => ipcRenderer.invoke("devices:remove", installationId),
  downloadAccountData: () => ipcRenderer.invoke("account:download-data"),
  deleteAccount: (password, code, removeProfiles) => ipcRenderer.invoke("account:delete", password, code, removeProfiles),
  onDevices: (callback) => {
    ipcRenderer.on("devices:status", (_event, view: DevicesView) => callback(view));
  },
  onProfileClaim: (callback) => {
    ipcRenderer.on("profiles:claim", (_event, view: ProfileClaimView) => callback(view));
  },
  replacePerson: (profileId) => ipcRenderer.invoke("profiles:replace-person", profileId),
  getRunPayment: () => ipcRenderer.invoke("runs:payment"),
  onRunPayment: (callback) => {
    ipcRenderer.on("runs:payment", (_event, view: RunPaymentView | null) => callback(view));
  },
  getTesters: () => ipcRenderer.invoke("testers:get"),
  inviteTester: (email, endsAt, limits) => ipcRenderer.invoke("testers:invite", email, endsAt, limits),
  cancelTester: (userId) => ipcRenderer.invoke("testers:cancel", userId),
  dismissTesterPassword: () => ipcRenderer.invoke("testers:dismiss-password"),
  copyTesterPassword: () => ipcRenderer.invoke("testers:copy-password"),
  onTesters: (callback) => {
    ipcRenderer.on("testers:status", (_event, view: TestersView) => callback(view));
  },
  getBusiness: () => ipcRenderer.invoke("business:get"),
  inviteBusiness: (email, priceCents, note, limits) => ipcRenderer.invoke("business:invite", email, priceCents, note, limits),
  changeBusinessPrice: (userId, priceCents) => ipcRenderer.invoke("business:price", userId, priceCents),
  endBusiness: (userId, when) => ipcRenderer.invoke("business:end", userId, when),
  dismissBusinessPassword: () => ipcRenderer.invoke("business:dismiss-password"),
  copyBusinessPassword: () => ipcRenderer.invoke("business:copy-password"),
  onBusiness: (callback) => {
    ipcRenderer.on("business:status", (_event, view: BusinessPanelView) => callback(view));
  },
  getAdminOverview: () => ipcRenderer.invoke("admin:overview"),
  getAdminRuns: () => ipcRenderer.invoke("admin:runs"),
  getSiteProblems: (test) => ipcRenderer.invoke("admin:site-problems", test === true),
  openSiteFile: (siteId) => ipcRenderer.send("admin:site-file", String(siteId)),
  getCustomers: () => ipcRenderer.invoke("admin:customers"),
  setLimits: (userId, limits) => ipcRenderer.invoke("admin:limits", userId, limits),
  getSiteRequests: () => ipcRenderer.invoke("admin:site-requests"),
  setSiteRequestStatus: (domain, status) => ipcRenderer.invoke("admin:site-request-status", domain, status),
  suggestSite: (name, url, note) => ipcRenderer.invoke("sites:suggest", name, url, note),
  getReports: () => ipcRenderer.invoke("admin:reports"),
  getReport: (reportId) => ipcRenderer.invoke("admin:report", reportId),
  saveReport: (reportId) => ipcRenderer.invoke("admin:report-save", reportId),
  prepareReport: (note) => ipcRenderer.invoke("report:prepare", note),
  sendReport: (id) => ipcRenderer.invoke("report:send", id),
  reportShown: (open) => ipcRenderer.send("report:shown", open),
  getRewards: () => ipcRenderer.invoke("rewards:get"),
  enterReferralCode: (code) => ipcRenderer.invoke("rewards:referral", code),
  redeemPromotion: (code) => ipcRenderer.invoke("rewards:promotion", code),
  copyReferralLink: () => ipcRenderer.invoke("rewards:copy-link"),
  onRewards: (callback) => {
    ipcRenderer.on("rewards:status", (_event, view: RewardsView) => callback(view));
  },
  getPromotions: () => ipcRenderer.invoke("promotions:get"),
  createPromotion: (request) => ipcRenderer.invoke("promotions:create", request),
  endPromotion: (id) => ipcRenderer.invoke("promotions:end", id),
  onPromotions: (callback) => {
    ipcRenderer.on("promotions:status", (_event, view: PromotionsPanelView) => callback(view));
  },
  onWarning: (callback) => {
    ipcRenderer.on("app:warning", (_event, message: string) => callback(message));
  },
  getNotice: () => ipcRenderer.invoke("notice:get"),
  onNotice: (callback) => {
    ipcRenderer.on("notice:changed", (_event, view: NoticeView) => callback(view));
  },
  openNotice: () => ipcRenderer.send("notice:open"),
  getWhatsNew: () => ipcRenderer.invoke("whats-new:get"),
  whatsNewSeen: () => ipcRenderer.send("whats-new:seen"),
  coverWhatsNew: (open) => ipcRenderer.send("whats-new:cover", open),
  onShowWhatsNew: (callback) => {
    ipcRenderer.on("whats-new:show", (_event, history: unknown) => callback(history === true));
  },
  getUpdate: () => ipcRenderer.invoke("update:get"),
  onUpdate: (callback) => {
    ipcRenderer.on("update:changed", (_event, view: UpdateView) => callback(view));
  },
  installUpdate: () => ipcRenderer.invoke("update:install"),
  downloadUpdate: () => ipcRenderer.send("update:download"),
  getUpdateRequired: () => ipcRenderer.invoke("update:required"),
  onUpdateRequired: (callback: (view: UpdateRequiredView) => void) => {
    ipcRenderer.on("update:required", (_event, view: UpdateRequiredView) => callback(view));
  },
  updateNow: () => ipcRenderer.invoke("update:now"),
  openInstaller: () => ipcRenderer.send("update:installer"),
};

contextBridge.exposeInMainWorld("api", api);
