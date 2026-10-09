import type { Profile } from "../../shared/types";
import type { Cdp } from "../cdp";
import type { FillOutcome, PageShape } from "./stepFiller";

export interface AdapterContext {
  cdp: Cdp;
  profile: Profile;
  log(message: string): void;
  /** Pauses the run until the user finishes something in the site panel and clicks Continue. */
  handOff(reason: string): Promise<void>;
  /** Saves a page's structure (never its values) for building test fixtures. */
  recordPage?(shape: PageShape): void;
  /**
   * Sign-up sites only: whether the run may click the button that creates the account. Off in
   * test runs, which stop on that button instead. Prequalification runs never submit.
   */
  allowSubmit?: boolean;
  /** Saves the user's answer to a multiple-choice question the profile has no field for. */
  saveAnswer?(question: string, answer: string): Promise<void>;
  /** From the adapter's `captchaAtSubmit`: a CAPTCHA on the page is the user's, done with the submit. */
  captchaAtSubmit?: boolean;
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
}

/** A soft-pull prequalification: filled up to its final step, which the user submits. */
export interface PrequalAdapter extends BaseAdapter {
  kind?: "prequal";
  /**
   * Phrases the site must show before anything is filled, proving the check is a soft pull.
   * Matching is case-insensitive; any one phrase is enough.
   */
  softPullPhrases: string[];
  /**
   * The site's CAPTCHA is a checkbox beside its final button, which stays greyed out until it is
   * ticked (Continental Finance's reCAPTCHA): the user ticks it with the submit, so the run fills
   * the form rather than handing the page over first.
   */
  captchaAtSubmit?: boolean;
  /** Fills the form and stops on the final review step. Must never submit. */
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
  fill(ctx: AdapterContext): Promise<FillOutcome>;
}

export type Adapter = PrequalAdapter | SignupAdapter;
