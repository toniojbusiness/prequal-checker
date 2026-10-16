/**
 * Whether this version of the app may still be used (docs/api-contract.md, "Update required"): the
 * backend serves no app older than its environment's minimum version, which GET /health says, and
 * which every other route enforces with 426 update_required. Either tells the gate; while it says
 * an update is required, the window shows Update required alone (src/renderer/updateRequired.ts)
 * and GET /health is asked again now and then, so a minimum taken back lets the app go on.
 *
 * Only the backend's word sets it: offline, or with no backend, the app goes on as it is, and it
 * learns of a minimum at its next answer.
 */

/** A version as package.json's: major.minor.patch, and maybe a prerelease after a hyphen. */
const VERSION = /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/;

/**
 * Whether `version` is older than `minimum`, as the backend compares them
 * (backend/src/lib/appVersion.ts): a prerelease of a version is older than it, and one that isn't a
 * version is older than any.
 */
export function olderThan(version: string, minimum: string): boolean {
  const [a, b] = [VERSION.exec(version), VERSION.exec(minimum)];
  if (!b) return false;
  if (!a) return true;
  for (let i = 1; i <= 3; i++) if (Number(a[i]) !== Number(b[i])) return Number(a[i]) < Number(b[i]);
  return !!a[4] && !b[4];
}

/** An update is required, to `minimumVersion` or later (null where the refusal didn't say which). */
export interface UpdateRequired {
  minimumVersion: string | null;
}

export interface UpdateGateOptions {
  /** This app's version. */
  appVersion: string;
  /** Asks GET /health again, which tells the gate its minimum (statusService.ts). */
  recheck: () => Promise<unknown>;
  /** How often it is asked while an update is required. */
  everyMs?: number;
}

/** While an update is required, GET /health is asked this often: a minimum taken back lets the app go on within it. */
const RECHECK_MS = 60_000;

export class UpdateGate {
  private required: UpdateRequired | null = null;
  private timer: NodeJS.Timeout | null = null;
  private readonly listeners = new Set<(required: UpdateRequired | null) => void>();

  constructor(private readonly options: UpdateGateOptions) {}

  /** Null while this version may be used. */
  current(): UpdateRequired | null {
    return this.required;
  }

  onChange(listener: (required: UpdateRequired | null) => void): void {
    this.listeners.add(listener);
  }

  /** GET /health said the environment's minimum: null for none. */
  told(minimum: string | null): void {
    this.set(minimum && olderThan(this.options.appVersion, minimum) ? { minimumVersion: minimum } : null);
  }

  /** A request was refused 426 update_required, with the minimum it named (if it is a version). */
  refused(minimum: unknown): void {
    this.set({ minimumVersion: typeof minimum === "string" && VERSION.test(minimum) ? minimum : null });
  }

  private set(required: UpdateRequired | null): void {
    if (JSON.stringify(required) === JSON.stringify(this.required)) return;
    this.required = required;
    if (required && !this.timer) {
      this.timer = setInterval(() => void this.options.recheck().catch(() => undefined), this.options.everyMs ?? RECHECK_MS);
      this.timer.unref();
    } else if (!required && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    for (const listener of this.listeners) listener(required);
  }
}
