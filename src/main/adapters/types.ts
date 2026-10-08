import type { Profile } from "../../shared/types";
import type { Cdp } from "../cdp";

export interface AdapterContext {
  cdp: Cdp;
  profile: Profile;
  log(message: string): void;
  /** Pauses the run until the user finishes something in the site panel and clicks Continue. */
  handOff(reason: string): Promise<void>;
}

export interface Adapter {
  id: string;
  name: string;
  startUrl: string;
  /** Registrable domains the site panel may navigate within, e.g. "capitalone.com". */
  allowedDomains: string[];
  /**
   * Phrases the site must show before anything is filled, proving the check is a soft pull.
   * Matching is case-insensitive; any one phrase is enough.
   */
  softPullPhrases: string[];
  /** Fills the form and stops on the final review step. Must never submit. */
  fill(ctx: AdapterContext): Promise<void>;
}
