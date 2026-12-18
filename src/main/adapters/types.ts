import type { Category } from "../../shared/categories";
import type { PasswordVariant, PrequalOutcome, Profile, SiteQuestionEntry } from "../../shared/types";
import type { Cdp } from "../cdp";
import type { SiteReply } from "../siteReplies";
import type { SavedPassword } from "./passwords";
import type { AskedQuestion } from "./siteAnswers";
import type { SubmitDecision } from "./softPull";
import type { FillOutcome, PageShape } from "./stepFiller";

export interface AdapterContext {
  cdp: Cdp;
  profile: Profile;
  log(message: string): void;
  /** Pauses the run until the user finishes something in the site panel and clicks Continue. */
  handOff(reason: string): Promise<void>;
  /**
   * Called between page steps, before the next page is filled: throws to end the run there, where
   * it must stop (another computer took the account's session), so a form is never left half done.
   */
  checkpoint?(): void;
  /** Saves a page's structure (never its values) for building test fixtures. */
  recordPage?(shape: PageShape): void;
  /**
   * Sign-ups and quotes only: whether the run may click the button that creates the account or
   * shows the quote. Off in test runs, which stop on that button instead. Prequalifications have
   * prequalSubmit; a hard-pull application is never submitted (hardPull).
   */
  allowSubmit?: boolean;
  /**
   * A test run (or a health check): nothing is sent. Besides the final button it stops on, it never
   * clicks a step's button where that step may send the form whatever the button says (fillSteps'
   * testRunStopsAt): a step with the SSN, a prequalification's or quote's with a credit,
   * consumer-report or insurance-score disclosure or consent (testStop.ts), a quote's whose button
   * shows the quote, a sign-up's with its terms box.
   */
  testRun?: boolean;
  /**
   * A hard-pull credit application (HardPullAdapter): nothing that may send it is ever clicked, in
   * any mode (fillSteps' application guard, testStop.ts applicationStopReason). A real run fills it
   * up to the step that may send it and stops there for the user to review and submit; a test run
   * stops before filling that step. StepRules.hardPull, which kit/application.ts sets, says the same
   * from the site's own code.
   */
  hardPull?: boolean;
  /**
   * Prequalifications in a YOLO run only, never a test run: their final step is submitted where
   * its page says the check is a soft pull (submitDecision, with the site's softPullPhrases as
   * `phrases`), and `report` hears what was decided and how it came out. Unset, the run stops on
   * the final step for the user to review and submit.
   */
  prequalSubmit?: { phrases: readonly string[]; report(report: SubmitReport): void };
  /**
   * A review-only rate check (PrequalAdapter.reviewOnly) only, in any run: `report` hears the
   * lender's own soft-inquiry sentence on the step the run stopped on, found among `phrases` (the
   * site's softPullPhrases) and the shared wording, or "" where the step shows none. For the run's
   * message; it decides nothing, as such a check is never submitted by the app.
   */
  rateCheckSaid?: { phrases: readonly string[]; report(said: string): void };
  /** Saves the user's answer to a multiple-choice question the profile has no field for. */
  saveAnswer?(question: string, answer: string): Promise<void>;
  /**
   * This site's site questions (Profile.siteQuestions): their saved answers fill what the profile
   * can't, or where none of a choice's options fits the profile's answer.
   */
  siteQuestions?: readonly SiteQuestionEntry[];
  /**
   * Adds required questions the profile can't answer, and saved answers the site turned down, to
   * the site questions, so the user can answer them under Profile > Site questions for next time.
   */
  recordQuestions?(asked: AskedQuestion[]): Promise<void>;
  /** From the adapter's `captchaAtSubmit`: a CAPTCHA on the page is the user's, done with the submit. */
  captchaAtSubmit?: boolean;
  /**
   * Reads what the site emails (SignupAdapter.emailed, PrequalAdapter.emailed) from the user's
   * Gmail. Set for a site that declares it, outside test runs, whether or not Gmail is connected:
   * an emailed-code step then asks it before handing the code to the user.
   */
  email?: EmailReader;
  /**
   * Which saved password `profile.accountPassword` is, once one was picked from `savedPasswords`
   * (withPasswordRule, or a retry after the site turned one down); "main" when unset.
   */
  passwordVariant?: PasswordVariant;
  /** The profile's saved passwords, once `profile.accountPassword` was picked from them. */
  savedPasswords?: readonly SavedPassword[];
  /** The site's declared password rule, in words (withPasswordRule): no other password is tried when it turns one down. */
  passwordRule?: string;
  /**
   * Called each time a saved password goes into a password box, with which one (never its value),
   * and with null where the box keeps one the user typed during a hand-off.
   */
  passwordTyped?(variant: PasswordVariant | null): void;
  /**
   * The replies to the site's own requests since `at` (ms) that sent something or failed
   * (SiteReply): what a create or Next button got back when the page stayed put.
   */
  replies?(at: number): Promise<SiteReply[]>;
  /** Whether a request of the site's that could answer a form is still on its way (see `replies`). */
  sending?(): boolean;
  /**
   * Called as a real run clicks a sign-up's create button (fillSteps), made or not: a platform
   * that makes one address only so many new accounts (BigCommerce's) counts each click.
   */
  createClicked?(): void;
  /**
   * A real sign-up on a platform that limits new accounts (codeQuota.ts KNOWN_LIMITS, BigCommerce's,
   * Koala's): called by the site's code where the site answered its create button with its
   * platform's limit (Koala's "Too many attempts"), so the platform is left at once rather than
   * after a second refusal, and a YOLO run sets its sites aside until it makes accounts again. Set
   * where the app does that; a site's code that finds it unset (an older app) keeps its own
   * count of the platform's refusals (kit/accountLimit.ts).
   */
  platformRefused?(): void;
  /**
   * In a YOLO run: the site whose CleanTalk listed this profile's address as a spam sender, by
   * name, or null where none has (antiSpam.ts). A CleanTalk page's form is then left unsent.
   */
  cleantalkListed?(): string | null;
}

/** What a run with AdapterContext.prequalSubmit did on the final step: submitted it, or left it for review and why. */
export type SubmitReport = { sent: true; wording: string; outcome: PrequalOutcome } | { sent: false; decision: Extract<SubmitDecision, { submit: false }> };

/** The run's side of SignupAdapter.emailed: see AdapterContext.email. */
export interface EmailReader {
  /** What the site emails: a code to type (EmailedCode) or a link to open (EmailedLink). */
  kind: "code" | "link";
  /**
   * Waits up to 45 seconds (WAIT_MS) for the site's email to reach Gmail, newest first, and gives its
   * code or link, never read twice in one run. Otherwise says why there is none ("Gmail isn't
   * connected"), as a sentence for the hand-off. `stop` ends the wait early, with nothing to say
   * (""); the run's own end rejects it.
   */
  read(stop?: AbortSignal): Promise<{ found: string; from?: "email" | "phone" } | { missing: string }>;
  /** From the site's declaration: the button that sends a typed code in. */
  confirm?: RegExp;
  /** When a code from the email was last typed: one the site turns down goes to the user. */
  typedAt?: number;
  /** Where that code came from: the user's email, or their paired phone (src/main/phone/remote.ts), which waited on them for it. */
  typedFrom?: "email" | "phone";
}

/**
 * A code a sign-up emails, read from the user's Gmail once they have connected it
 * (docs/gmail-codes.md) and typed into the code box. Only messages from `from` received during
 * the run are searched, and nothing read is kept.
 */
export interface EmailedCode {
  /** Who sends it: addresses ("no-reply@example.com") or domains ("example.com", subdomains included). */
  from: string[];
  /**
   * The code, as its first group or its whole match, where the default doesn't find it: 4 to 8
   * digits near a word like "code" or "verification".
   */
  code?: RegExp;
  /**
   * The button that sends the code in once typed ("Verify code"), where the run would not click it
   * itself: neither the site's `next` nor its `submit`, nor a box that sends itself once full.
   */
  confirm?: RegExp;
}

/**
 * A link a sign-up emails to finish the account, read from the user's Gmail like EmailedCode and
 * opened in the panel once the create button has been clicked.
 */
export interface EmailedLink {
  from: string[];
  /** The domain the link is on, one of allowedDomains; a link anywhere else is never opened. */
  link: string;
  /** The link's address, where the default (words like "verify", "confirm", "activate") doesn't find it. */
  linkPattern?: RegExp;
  /**
   * The page the link opens asks for the account's password (TASCAM's "Set Password", a
   * WooCommerce store's "Enter a new password"): it is filled with the saved password and sent with
   * this button.
   */
  setPassword?: RegExp;
}

interface BaseAdapter {
  id: string;
  name: string;
  startUrl: string;
  /** Registrable domains the site panel may navigate within, e.g. "capitalone.com". */
  allowedDomains: string[];
  /**
   * What even a test run of this site does outside the app, e.g. "texts a code to your phone".
   * Sweeps of every site (npm run test:sites) skip it unless asked to include it.
   */
  testRunSideEffect?: string;
  /**
   * The platform the site runs on (src/main/platforms.ts), where its family import doesn't say:
   * "sfcc" for a Salesforce Commerce Cloud store, or a shared sign-in service's id. Unset, a
   * site that imports a family file is on that family's platform, and any other is its own.
   */
  platform?: string;
  /**
   * What kind of business the site is (src/shared/categories.ts), where its name and domain don't
   * say: "retail-beauty" for "Glossier". Unset, it is derived (src/main/siteCategories.ts).
   */
  category?: Category;
}

/**
 * A soft-pull prequalification: filled up to its final step, which the user submits, or a YOLO run
 * does where that page says the check is a soft pull (AdapterContext.prequalSubmit).
 */
export interface PrequalAdapter extends BaseAdapter {
  kind?: "prequal";
  /**
   * Phrases the site must show before anything is filled, proving the check is a soft pull.
   * Matching is case-insensitive; any one phrase is enough. On the final step they count, beside
   * the global wording (submitDecision), as the page saying so for a YOLO run to submit it.
   */
  softPullPhrases: string[];
  /**
   * The site's CAPTCHA is a checkbox beside its final button, which stays greyed out until it is
   * ticked (Continental Finance's reCAPTCHA): the user ticks it with the submit, so the run fills
   * the form rather than handing the page over first.
   */
  captchaAtSubmit?: boolean;
  /**
   * A lender's own soft-pull rate check whose pages also say a hard inquiry follows once an offer
   * is accepted (Upgrade's "When your loan is funded, we perform a hard inquiry"), so no run could
   * ever submit it on its page's wording: filled for the user to review and submit, and never
   * submitted by the app, in any mode. Its file fills with fillRateCheck (kit/rateCheck.ts), which
   * sets StepRules.reviewOnly, where the engine enforces it whatever the run says. Only where the
   * rate check itself is a soft inquiry by the lender's own words; a check that is a hard inquiry,
   * or an application, is no prequalification at all.
   */
  reviewOnly?: true;
  /**
   * A code the site emails to sign in to the account its prequalification needs (Carvana's "We've
   * sent a code to your email"), for Gmail to type as for a sign-up (EmailedCode). Never in a test run.
   */
  emailed?: EmailedCode;
  /** Fills the form and stops on the final review step. Only fillSteps submits it, given prequalSubmit. */
  fill(ctx: AdapterContext): Promise<FillOutcome>;
}

/**
 * A site account sign-up: filled from the profile, with the saved account password, and
 * submitted once every question the site requires is answered (see StepRules.signUp).
 */
export interface SignupAdapter extends BaseAdapter {
  kind: "signup";
  /**
   * The create form carries a CAPTCHA checkbox to tick with the create button (Kohl's
   * reCAPTCHA, or an "I'm not a robot" box drawn on the page, as Carhartt's SAP Customer Data
   * Cloud form has): the run fills the form rather than handing the page over first, then has
   * the user tick it before it clicks create. A test run stops there, ready to submit.
   */
  captchaAtSubmit?: boolean;
  /** The code or link the site emails to finish the account, for Gmail to read (EmailedCode). */
  emailed?: EmailedCode | EmailedLink;
  /**
   * What the sign-up asks for that nothing else here says, as real runs found it: a code or link
   * it emails to finish the account where no sender is known to declare `emailed` with, or an
   * SSN, driver's license or other government ID. Any of them keeps the site out of the simple
   * sign-ups (src/main/simpleSignups.ts).
   */
  asks?: SiteAsk[];
  fill(ctx: AdapterContext): Promise<FillOutcome>;
}

/**
 * Something a sign-up needs beyond its form: a code or a link it emails to finish the account,
 * or a government ID (an SSN, a driver's license or passport number).
 */
export type SiteAsk = "emailed-code" | "emailed-link" | "government-id";

/**
 * An insurance or plan quote (auto, home, pet, life, dental, travel): filled from the profile, its
 * Driver, Vehicle, Pet, Home and Health fields among them, up to the button that shows the price,
 * which a real run clicks and a test run stops on. Never a button that buys, binds, enrolls or
 * applies: `submit` matches only the one that shows the quote. Counted apart from sign-ups, as done
 * once the price shows, unless asking for it also makes an account (`account`).
 */
export interface QuoteAdapter extends BaseAdapter {
  kind: "quote";
  /** Asking for the quote also makes an account on the site (Lemonade's): counted as one then. */
  account?: boolean;
  /** As SignupAdapter.captchaAtSubmit, for a CAPTCHA beside the quote button. */
  captchaAtSubmit?: boolean;
  /** A code or link the site emails to show or save the quote, for Gmail to read. */
  emailed?: EmailedCode | EmailedLink;
  fill(ctx: AdapterContext): Promise<FillOutcome>;
}

/**
 * A hard-pull credit application (a bank's credit card, a store card through the retailer's
 * issuer, a personal loan): filled from the profile up to the step that may send it (its final
 * step, a credit authorization or e-signature consent, a button that submits or agrees to it),
 * where the run stops for the user to review it and submit it themselves. The app never clicks
 * anything there, in any mode, whatever the site's rules say (AdapterContext.hardPull); a test run
 * stops before filling that step. Its file fills with fillApplication (kit/application.ts), never
 * fillSteps itself, and its id ends in "-apply" (scripts/check-sites.mjs).
 */
export interface HardPullAdapter extends BaseAdapter {
  kind: "hardpull";
  /** As PrequalAdapter.captchaAtSubmit: a CAPTCHA beside the final button, which the user ticks with their own submit. */
  captchaAtSubmit?: boolean;
  /** A code the site emails on the way to the application (to sign in or confirm the email), for Gmail to type as for a sign-up (EmailedCode). Never in a test run. */
  emailed?: EmailedCode;
  /** Fills the application and stops on the step that may send it. Never submits it. */
  fill(ctx: AdapterContext): Promise<FillOutcome>;
}

export type Adapter = PrequalAdapter | HardPullAdapter | SignupAdapter | QuoteAdapter;
