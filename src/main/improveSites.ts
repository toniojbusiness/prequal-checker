import { existsSync, readFileSync } from "node:fs";
import { writeAtomic } from "./files";

/**
 * Help improve sites, the Account card's switch (privacy policy, "Site outcomes"): whether this
 * computer's app tells the backend how its runs' sites ended, once its account accepted the policy
 * that says so. On unless turned off here, kept in improve-sites.json beside the account's sign-in
 * (`{"on": false}`), as the theme is kept: a choice, not a result, so not sealed.
 */
export class ImproveSites {
  private on: boolean;

  constructor(private readonly file: string) {
    this.on = read(file);
  }

  enabled(): boolean {
    return this.on;
  }

  set(on: boolean): void {
    if (on === this.on) return;
    writeAtomic(this.file, JSON.stringify({ on }), 0o644);
    this.on = on;
  }
}

/** The saved choice: on for none saved; off for one that can't be read, as it may have been a "no". */
function read(file: string): boolean {
  if (!existsSync(file)) return true;
  try {
    return (JSON.parse(readFileSync(file, "utf8")) as { on?: unknown }).on !== false;
  } catch (err) {
    console.warn("Couldn't read Help improve sites' choice, so it is off:", err);
    return false;
  }
}
