import { msg } from "../../../shared/i18n";
import type { AdapterContext } from "../types";

/** "3:10 PM", as the app's other waits say a time. */
function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/**
 * A platform that makes one computer only so many new accounts across its sites (Koala's, CampusHub's):
 * what its sites' code does with the platform's refusals, given to fillSteps as StepRules.createRefused.
 *
 * An app that sets the platform's sites aside while it refuses them (AdapterContext.platformRefused
 * set, codeQuota.ts KNOWN_LIMITS) does the counting itself: here the site's words that say the
 * refusal is the platform's limit (`says`) are only passed on to it. An older app (1.3.9) has no
 * such pacing, so its YOLO run would click create on every one of the platform's sites while it
 * refuses them, each refusal another the platform counts, and leave them all under Needs you. For
 * it the refusals are counted here, for every profile's runs in this app at once, as the
 * platform's limit is the computer's: once `refusals` in a row (or one saying `says`), the run ends
 * failed, saying so, and the platform's sites aren't tried for `restMs`, each run of one ending
 * failed at once, before its form is filled. A failed site runs once more at the end of a YOLO
 * run (yoloQueue.ts toRetry), and in the next.
 */
export class AccountLimit {
  /** The platform's refusals in a row, here. */
  private inRow = 0;
  /** Until when its sites aren't tried, and since when, ms. */
  private restUntil = 0;
  private refusedAt = 0;

  constructor(
    private readonly platform: string,
    private readonly rules: { refusals: number; restMs: number; says?: RegExp },
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Before the site's form is filled: on an older app's real run, ends it failed while the
   * platform rests, so no create is sent that it would refuse.
   */
  before(ctx: AdapterContext): void {
    if (ctx.platformRefused || !ctx.allowSubmit || this.now() >= this.restUntil) return;
    throw new Error(msg("This site wasn't tried, because {platform} stopped making new accounts at {time}. Its sites are tried again from about {until}.", { platform: this.platform, time: clock(this.refusedAt), until: clock(this.restUntil) }));
  }

  /** The site turned its create button down, saying `said` (StepRules.createRefused). */
  refused(ctx: AdapterContext, said: string): void {
    const limit = !!this.rules.says?.test(said);
    if (ctx.platformRefused) {
      if (limit) ctx.platformRefused();
      return;
    }
    this.inRow = limit ? Math.max(this.inRow + 1, this.rules.refusals) : this.inRow + 1;
    if (this.inRow < this.rules.refusals) return;
    this.refusedAt = this.now();
    this.restUntil = this.refusedAt + this.rules.restMs;
    throw new Error(msg("{platform} didn't make the account, because it limits how many new accounts it makes. Its sites are tried again from about {time}.", { platform: this.platform, time: clock(this.restUntil) }));
  }

  /** The site made the account: the refusals in a row start over. */
  made(): void {
    this.inRow = 0;
  }
}
