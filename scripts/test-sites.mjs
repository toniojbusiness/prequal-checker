// Runs every site's --test-run at once (a few at a time, each in its own fresh browser storage
// with a copy of the saved profile) and writes one report: how far each got and why it stopped.
// Nothing is submitted. Sites whose test runs reach outside the app (a texted or emailed code,
// a new account) are skipped unless named or --include-side-effects is given.
//
//   npm run test:sites                       every site
//   npm run test:sites -- chase target-signup   just these
//   npm run test:sites -- --kind signup      one kind
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const concurrency = Number(option("--parallel") ?? 4);
const kind = option("--kind");
const named = args.filter((a, i) => !a.startsWith("--") && !["--parallel", "--kind"].includes(args[i - 1]));
// The app itself, not its launcher (node_modules/.bin/electron): killing a launcher leaves the
// app running, and the app ends itself only once the process that started it is gone.
const electron = createRequire(import.meta.url)("electron");
// A backstop: each run stops itself at its --time-limit (540 s by default) and reports why.
const RUN_LIMIT_MS = 10 * 60_000;

execFileSync("node", ["build.mjs"], { stdio: "inherit" });
const listing = execFileSync(electron, [".", "--list-sites"], { encoding: "utf8" });
const all = JSON.parse(listing.match(/^SITES (.*)$/m)[1]);
const sites = all.filter((s) =>
  named.length ? named.includes(s.id) : (!kind || s.kind === kind) && (!s.testRunSideEffect || flag("--include-side-effects")));
const skipped = named.length ? [] : all.filter((s) => s.testRunSideEffect && !flag("--include-side-effects") && (!kind || s.kind === kind));

/** One site's test run: its outcome line, last fill count, and what the site said. */
function run(site) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(electron, [".", "--isolated", "--test-run", site.id], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", () => {});
    const timer = setTimeout(() => child.kill("SIGKILL"), RUN_LIMIT_MS);
    child.on("close", () => {
      clearTimeout(timer);
      const lines = out.split("\n").filter((l) => l.startsWith(`TEST ${site.id} `)).map((l) => l.slice(`TEST ${site.id} `.length));
      const final = [...lines].reverse().find((l) => !l.startsWith("running:") && !l.startsWith("SITE SAYS")) ?? "timed out or crashed";
      const filled = lines.filter((l) => /^running: Page \d+: filled/.test(l)).map((l) => l.replace(/^running: /, "")).at(-1) ?? "";
      const problems = lines.filter((l) => /^running: .*(Couldn't|couldn't|none of|no option|kept changing|didn't take)/.test(l)).map((l) => l.replace(/^running: /, ""));
      const says = lines.find((l) => l.startsWith("SITE SAYS"))?.slice("SITE SAYS ".length) ?? "";
      const state = final.split(":")[0];
      const shapes = out.match(/^ISOLATED (.*)$/m)?.[1];
      resolve({ site, state, final: final.slice(state.length + 1).trim(), filled, problems, says, seconds: Math.round((Date.now() - started) / 1000), shapes });
    });
  });
}

const results = [];
let next = 0;
async function worker() {
  while (next < sites.length) {
    const site = sites[next++];
    const result = await run(site);
    results.push(result);
    console.log(`${String(results.length).padStart(3)}/${sites.length} ${site.id}: ${result.state} ${result.filled ? `(${result.filled})` : ""}`);
  }
}
await Promise.all(Array.from({ length: Math.min(concurrency, sites.length) }, worker));

const order = ["ready-to-submit", "results", "needs-user", "stopped", "failed", "timed out or crashed"];
results.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || a.site.id.localeCompare(b.site.id));
const cell = (s) => String(s).replace(/\|/g, "\\|").replace(/\n/g, " ");
const report = [
  `# Site test run, ${new Date().toISOString()}`,
  "",
  ...order.map((state) => `- ${state}: ${results.filter((r) => r.state === state).length}`).filter((l) => !l.endsWith(": 0")),
  skipped.length ? `- skipped (a test run reaches outside the app): ${skipped.map((s) => `${s.id} (${s.testRunSideEffect})`).join(", ")}` : "",
  "",
  "| Site | Kind | Outcome | Last page | Why it stopped | Fill problems | Site says | Secs |",
  "|---|---|---|---|---|---|---|---|",
  ...results.map((r) => `| ${cell(r.site.name)} (${r.site.id}) | ${r.site.kind} | ${r.state} | ${cell(r.filled)} | ${cell(r.final)} | ${cell(r.problems.join("; "))} | ${cell(r.says)} | ${r.seconds} |`),
  "",
  "Page shapes per site (labels only, values redacted):",
  ...results.map((r) => `- ${r.site.id}: ${r.shapes ?? "none"}`),
].join("\n");
mkdirSync("test-results", { recursive: true });
const file = path.join("test-results", `sites-${new Date().toISOString().replace(/[:.]/g, "-")}.md`);
writeFileSync(file, report);
console.log(`\nREPORT ${file}`);
