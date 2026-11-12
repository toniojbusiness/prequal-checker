import { EVERYTHING, SITE_SECTIONS, type SiteSection, type YoloScope } from "./types";

/**
 * What the computer and its paired phone say to each other (docs/aws-architecture.md, "The phone
 * companion, as built"), each message sealed end to end (phoneCrypto.ts) and relayed by the backend,
 * which can read none of it. The computer tells the phone what it runs and what a run waits on; the
 * phone asks it to start, stop and answer. What the computer says holds no profile value: the
 * profiles' names, the sites', how runs went and what they wait on, each worded as the sidebar
 * words it, with the profile's values redacted as the site ledger keeps them. The phone's commands
 * are checked here (commandOf) before the computer acts on any: a command is a request, which the
 * computer meets with every rule a start from its own sidebar meets.
 */

/** A YOLO run's section, or every section, as the phone may ask for one. */
export function isPhoneScope(scope: unknown): scope is YoloScope {
  return scope === EVERYTHING || SITE_SECTIONS.includes(scope as SiteSection);
}

/** A site on the computer's list of what a run waits on: what it waits for, and what the phone can answer with. */
export interface PromptView {
  /** The prompt's own id, which an answer names. */
  id: string;
  /** The site's name. */
  site: string;
  /**
   * What it waits on: an emailed code, which the phone can type (`code`); questions the profile has
   * no answer for (`question`), which it can answer; or a step only the computer's panel can take
   * (`step`: a bot check, a page to look at), for which it says to go to the computer.
   */
  kind: "code" | "question" | "step";
  /** The run's words for it, the profile's values redacted. */
  reason: string;
  /** Until when it waits, ISO, where it gives up by itself (a code's wait): the phone counts down. */
  until?: string;
  /** For `question`: what the site asks, with its options for a choice. */
  questions?: QuestionAsked[];
  /** Whether the phone may set the site aside (Skip): a run that waits on the user, not a code's own wait. */
  canSkip: boolean;
}

/** A question a site asked that the profile has no answer for. */
export interface QuestionAsked {
  question: string;
  control: "text" | "choice";
  options: string[];
}

/** A site question listed for the profile in use, unanswered, which the phone can answer for next time. */
export interface QuestionView extends QuestionAsked {
  /** The site's id and name. */
  site: string;
  siteName: string;
}

/** The last YOLO run that ended, of the profile in use: what it ran and did ("Quotes: 5 done, 2 failed of 7."), and when it ended. */
export interface LastRunView {
  summary: string;
  endedAt: string;
}

/** A recent outcome of the profile in use's runs: an account made, a prequalification's result, a quote asked. */
export interface ResultView {
  site: string;
  kind: "prequal" | "hardpull" | "signup" | "quote";
  /** As the site list says it: "Account created", "Approved", "Offers shown", "Quote asked for". */
  outcome: string;
  /** A prequalification's own words for it (redacted), where it said any. */
  said?: string;
  tone: "good" | "bad" | "neutral";
  at: string;
}

/** What the computer is running, as its sidebar shows it. */
export interface RunningView {
  /** A YOLO run (of a section, or Everything), a pass over Needs you, a scheduled run's, a site run alone, or a health check. */
  kind: "yolo" | "pass" | "site" | "health";
  /** Its title: "YOLO · Sign-ups", "Everything", a site's name. */
  title: string;
  /** The profile it runs, where there are several. */
  profile?: string;
  /** Of a scheduled run, its place: "Scheduled · 2 of 4". */
  scheduled?: string;
  startedAt?: string;
  total: number;
  ended: number;
  done: number;
  needs: number;
  failed: number;
  /** Its pace and time left, as the YOLO card says them ("2.4 sites a minute", "about 35 min left"). */
  pace?: string;
  left?: string;
  /** An Everything run's section now ("Sign-ups, 2 of 4"). */
  section?: string;
  /** What each site running now is doing. */
  now: Array<{ site: string; step: string; needsYou: boolean }>;
  /** Stop was asked: it ends after the sites running. */
  stopping: boolean;
  /** The queue waits before its next site: until when, and why. */
  waiting?: { until: string; reason: string };
}

/** A section the phone can start, or Everything, with how many of its sites a run takes now. */
export interface StartChoice {
  scope: YoloScope;
  title: string;
}

/** A YOLO run's plan for the phone's confirmation: as the sidebar's (YoloPlan), for a profile. */
export interface YoloPlanView {
  scope: YoloScope;
  profileId: string;
  count: number;
  done: number;
  test: boolean;
  /** An Everything run's sections, by title. */
  sections?: Array<{ title: string; count: number; done: number }>;
  /** On the free trial, an Everything run takes the sign-ups alone. */
  trialOnly?: boolean;
  /** Of its sites, those whose platform won't send the address another code yet. */
  waiting?: Array<{ platform: string; count: number; until: string }>;
  /** What the run does that its confirmation says first, as a message: a Hard pull run's, that the app fills each application and the user submits each one. */
  note?: string;
}

/** The computer's state, as the phone shows it: sent as the phone connects, and again as anything in it changes. */
export interface StateMessage {
  t: "state";
  computer: { label: string; platform: string };
  /** Remote control is on: the phone may start, stop and answer. Off, it is told only that. */
  remote: boolean;
  /** Why no run may start now (signed out, the app shut, an update required, the session on another computer), or null. */
  blocked: string | null;
  /** The account's profiles on this computer, and the one in use. */
  profiles: Array<{ id: string; name: string }>;
  profile: string | null;
  /** What it can start: each section with sites, and Everything. */
  choices: StartChoice[];
  /** How many sites a YOLO run may take at once. */
  maxParallel: number;
  /**
   * The computer starts a YOLO run of several profiles at once, sharing maxParallel between them
   * (a start's `profiles`): an older version's doesn't, and starts the first profile's alone.
   */
  together?: boolean;
  running: RunningView | null;
  prompts: PromptView[];
  /** The scheduled run: what it runs and when it next starts. */
  schedule: { what: string; next: string | null } | null;
  lastRun: LastRunView | null;
  results: ResultView[];
  questions: QuestionView[];
  /** This phone's notifications: on (a subscription kept), and the pair's own key a subscription is made with (VAPID, base64url). */
  push: { on: boolean; key: string };
}

/** The computer's answer to a command, by the command's id (`re`): done, or why not, in the user's words. */
export interface DoneMessage {
  t: "done";
  re: string;
  ok: boolean;
  error?: string;
}

/** The computer's answer to a plan's request. */
export interface PlanMessage {
  t: "plan";
  re: string;
  plan: YoloPlanView | null;
  error?: string;
}

/** What the computer sends. */
export type ComputerMessage = StateMessage | DoneMessage | PlanMessage;

/** A push subscription, as the phone's browser makes one (PushSubscription.toJSON()). */
export interface PushSubscriptionJson {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** What the phone asks. */
export type PhoneCommand =
  | { t: "hello" }
  | { t: "plan"; profileId: string; scope: YoloScope }
  | { t: "start"; profileId: string; scope: YoloScope; count: number; parallel: number; profiles?: PhoneShare[] }
  | { t: "scheduleNow" }
  | { t: "stop" }
  | { t: "answer"; prompt: string; code?: string; answers?: Array<{ question: string; answer: string }> }
  | { t: "skip"; prompt: string }
  | { t: "question"; site: string; question: string; answer: string }
  | { t: "push"; subscription: PushSubscriptionJson | null };

/**
 * One profile's part of a YOLO run of several at once started from the phone: its sites, as its
 * plan counted them, and how many at once. A start's `profileId`, `count` and `parallel` are its
 * first's, for a computer that starts one profile's alone (StateMessage.together).
 */
export interface PhoneShare {
  profileId: string;
  count: number;
  parallel: number;
}

/** A plain string of at most `max` characters, no control characters, or null. */
function text(value: unknown, max: number): string | null {
  if (typeof value !== "string" || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) return null;
  return value;
}

/** A base64url string of the length a push subscription's key has. */
const KEY = (min: number, max: number) => new RegExp(`^[A-Za-z0-9_-]{${min},${max}}={0,2}$`);

/** A push subscription, checked: an https endpoint, and its keys (p256dh a P-256 point, auth 16 bytes), base64url. */
export function subscriptionOf(value: unknown): PushSubscriptionJson | null {
  const s = value as Partial<PushSubscriptionJson> | null;
  const endpoint = text(s?.endpoint, 2048);
  if (!endpoint || !/^https:\/\/[^/\s]+\/\S+$/.test(endpoint)) return null;
  const p256dh = text(s?.keys?.p256dh, 100);
  const auth = text(s?.keys?.auth, 30);
  if (!p256dh || !KEY(86, 88).test(p256dh) || !auth || !KEY(22, 24).test(auth)) return null;
  return { endpoint, keys: { p256dh, auth } };
}

/** A message from the phone, opened, as the command it is, checked; null for anything that isn't one. */
export function commandOf(message: Record<string, unknown>): PhoneCommand | null {
  const id = (value: unknown) => text(value, 64);
  switch (message.t) {
    case "hello":
    case "scheduleNow":
    case "stop":
      return { t: message.t };
    case "plan": {
      const profileId = id(message.profileId);
      return profileId && isPhoneScope(message.scope) ? { t: "plan", profileId, scope: message.scope } : null;
    }
    case "start": {
      const profileId = id(message.profileId);
      const { scope, count, parallel } = message;
      const whole = (n: unknown, min: number) => Number.isInteger(n) && (n as number) >= min && (n as number) <= 1_000_000;
      if (!profileId || !isPhoneScope(scope) || !whole(count, 0) || !whole(parallel, 1) || (parallel as number) > 20) return null;
      const start: PhoneCommand = { t: "start", profileId, scope, count: count as number, parallel: parallel as number };
      if (message.profiles === undefined) return start;
      if (!Array.isArray(message.profiles) || !message.profiles.length || message.profiles.length > 20) return null;
      const profiles: PhoneShare[] = [];
      for (const share of message.profiles as Array<Record<string, unknown> | null>) {
        const shareId = id(share?.profileId);
        if (!shareId || !whole(share?.count, 0) || !whole(share?.parallel, 1) || (share!.parallel as number) > 20 || profiles.some((p) => p.profileId === shareId)) return null;
        profiles.push({ profileId: shareId, count: share!.count as number, parallel: share!.parallel as number });
      }
      return { ...start, profiles };
    }
    case "answer": {
      const prompt = id(message.prompt);
      if (!prompt) return null;
      if (message.code !== undefined) {
        const code = text(message.code, 16)?.trim();
        return code && /^[A-Za-z0-9-]{3,12}$/.test(code) ? { t: "answer", prompt, code } : null;
      }
      if (!Array.isArray(message.answers) || !message.answers.length || message.answers.length > 20) return null;
      const answers: Array<{ question: string; answer: string }> = [];
      for (const a of message.answers as Array<Record<string, unknown>>) {
        const question = text(a?.question, 300);
        const answer = text(a?.answer, 300)?.trim();
        if (!question || !answer) return null;
        answers.push({ question, answer });
      }
      return { t: "answer", prompt, answers };
    }
    case "skip": {
      const prompt = id(message.prompt);
      return prompt ? { t: "skip", prompt } : null;
    }
    case "question": {
      const site = id(message.site);
      const question = text(message.question, 300);
      const answer = text(message.answer, 300)?.trim();
      return site && question && answer ? { t: "question", site, question, answer } : null;
    }
    case "push": {
      if (message.subscription === null) return { t: "push", subscription: null };
      const subscription = subscriptionOf(message.subscription);
      return subscription ? { t: "push", subscription } : null;
    }
    default:
      return null;
  }
}
