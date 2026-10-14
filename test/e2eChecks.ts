// The checks of an e2e suite inside Electron, run one after another: each says PASS or FAIL as it
// ends, and one that runs past its time limit ends the run at once, by its name, rather than leave
// the run waiting with nothing said, or its body, which can't be stopped, driving later checks' pages.
import { app } from "electron";

/** How long one check may take unless its suite says otherwise. */
const CHECK_LIMIT_MS = 90_000;

const results: Array<[name: string, error: string | null]> = [];
/** PQ_CHECK=<text>: runs only the checks whose name holds it, to try a few on their own. */
const only = process.env.PQ_CHECK;
/** The check running now, for saying which one a run cut short was in. */
let running = "";
/** Whether the run is ending before its checks are done: nothing more runs or reports. */
let stopping = false;

/**
 * Runs `body` as the check `name`, unless PQ_CHECK leaves it out, and says how it went. One still
 * running after `limitMs` fails, and the run ends there, with exit code 1.
 */
export async function check(name: string, body: () => Promise<void>, limitMs = CHECK_LIMIT_MS): Promise<void> {
  if (stopping) return never();
  if (only && !name.includes(only)) return;
  running = name;
  const started = Date.now();
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<"timed out">((resolve) => (timer = setTimeout(() => resolve("timed out"), limitMs)));
  let error: string | null = null;
  try {
    if ((await Promise.race([body(), limit])) === "timed out") {
      report(name, `didn't finish in ${limitMs / 1000} s, so the run stops here`);
      end(1);
      return never();
    }
  } catch (err) {
    error = err instanceof Error ? err.stack ?? err.message : String(err);
  } finally {
    clearTimeout(timer);
  }
  // A check that failed as its run ended (its windows closed under it) isn't one to report.
  if (stopping) return never();
  running = "";
  report(name, error, Date.now() - started);
}

function report(name: string, error: string | null, tookMs?: number): void {
  results.push([name, error]);
  const took = tookMs === undefined ? "" : ` (${(tookMs / 1000).toFixed(1)} s)`;
  console.log(`${error ? "FAIL" : "PASS"} ${name}${took}${error ? `\n  ${error}` : ""}`);
}

/** Ends the run once every check has reported: exit code 1 if any failed. */
export function finish(): void {
  end(results.some(([, error]) => error) ? 1 : 0);
}

/** Lists the failures again under the run, with the count, and exits with `code`. */
function end(code: number): void {
  stopping = true;
  const failed = results.filter(([, error]) => error);
  for (const [name, error] of failed) console.log(`FAIL ${name}\n  ${error}`);
  console.log(`${results.length - failed.length} passed, ${failed.length} failed`);
  app.exit(code);
}

/** What the rest of a run that is ending waits on, as app.exit ends the process. */
const never = () => new Promise<void>(() => {});

// A run cut short, by its last window closing or a signal (which Electron takes as quitting), would
// otherwise end as if it passed, or fail each check left as its windows close, and say nothing of
// where it was. app.exit, as end calls it, skips this.
app.on("before-quit", (event) => {
  event.preventDefault();
  if (stopping) return;
  stopping = true;
  console.log(`FAIL the run ended before every check reported, ${results.length} checks in${running ? `, during "${running}"` : ""}`);
  app.exit(1);
});
