import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { backendFor, ENVIRONMENTS } from "./backend.mjs";
import { stackOutputs } from "./release.mjs";

/**
 * Publishes and clears the owner's notice (docs/deployment.md, "The notice"): the line of text, and
 * its link, that every copy of the app built for the environment shows across the top of its window
 * (src/main/notice.ts). It is one file in the environment's downloads bucket, which CloudFront
 * serves at <downloadsUrl>/notice.json, so a change needs no release and no deploy:
 *
 *   npm run notice -- <env>                                         shows the one published
 *   npm run notice -- <env> "<text>" [--url https://...] [--dry-run]  publishes one
 *   npm run notice -- <env> --telegram [--dry-run]                    publishes the Telegram contact
 *   npm run notice -- <env> --clear [--dry-run]                       removes it
 *
 * The text is plain text, one line of at most 300 characters (the app shows HTML as it is written);
 * the link is https:// only, opened in the browser when the notice is clicked. The AWS CLI uploads
 * with the credentials at hand (AWS_PROFILE, or CI's: .github/workflows/notice.yml runs it from the
 * Actions tab, as the environment's deployer).
 */

const root = fileURLToPath(new URL("..", import.meta.url));

/** Where the notice goes in the bucket, and under the downloads URL (src/main/notice.ts' NOTICE_FILE). */
export const NOTICE_KEY = "notice.json";

/** Short, so a changed or cleared notice is out within a minute. */
export const CACHE_CONTROL = "public, max-age=60";

/** The longest text the app shows (src/main/notice.ts' NOTICE_MAX_TEXT). */
const MAX_TEXT = 300;

/** The file for `text` and `url`, refusing what the app would show as no notice. */
export function noticeFile(text, url) {
  const line = String(text ?? "").trim();
  if (!line) throw new Error("The notice needs its text");
  if (/[\p{Cc}\p{Zl}\p{Zp}‪-‮⁦-⁩]/u.test(line)) throw new Error("The notice is one line of plain text: no line breaks, tabs or control characters");
  if (line.length > MAX_TEXT) throw new Error(`The notice is at most ${MAX_TEXT} characters, not ${line.length}`);
  const file = { text: line };
  if (url !== undefined) {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error(`--url is a full https:// address, not "${url}"`);
    }
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error(`--url is an https:// address, not "${url}": the app opens no other`);
    file.url = parsed.href;
  }
  return `${JSON.stringify(file)}\n`;
}

/** The notice that says where to reach the developer: src/shared/contact.ts' TELEGRAM_NOTICE, from config/contact.json as it is. */
export function telegramNotice() {
  const { telegram } = JSON.parse(readFileSync(path.join(root, "config/contact.json"), "utf8"));
  return { text: `Questions or problems? Message me on Telegram: @${telegram}`, url: `https://t.me/${telegram}` };
}

/** The command line: the environment, then the text, --telegram or --clear, --url and --dry-run. */
export function parseArgs(argv) {
  const [env, ...rest] = argv;
  if (!ENVIRONMENTS.includes(env)) throw new Error(`The first argument is the environment, one of ${ENVIRONMENTS.join(", ")}, not "${env ?? ""}"`);
  const args = { env, text: undefined, url: undefined, clear: false, dryRun: false };
  let telegram = false;
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === "--clear") args.clear = true;
    else if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--telegram") telegram = true;
    else if (arg === "--url") {
      if (rest[i + 1] === undefined) throw new Error("--url needs the address");
      args.url = rest[++i];
    } else if (arg.startsWith("--")) throw new Error(`Unknown option ${arg}`);
    else if (args.text !== undefined) throw new Error("The text is one argument: put it in quotes");
    else args.text = arg;
  }
  if (args.clear && (args.text !== undefined || args.url !== undefined)) throw new Error("--clear takes no text or --url");
  if (telegram && (args.clear || args.text !== undefined || args.url !== undefined)) throw new Error("--telegram takes no text, --url or --clear: it is the Telegram contact's own");
  if (args.url !== undefined && args.text === undefined) throw new Error("--url goes with the notice's text");
  if (telegram) Object.assign(args, telegramNotice());
  return args;
}

/** What CloudFront serves at `url`: the file's text, or null where there is none. */
async function published(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (response.status === 403 || response.status === 404) return null;
  if (!response.ok) throw new Error(`${url} answers ${response.status}`);
  return response.text();
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { endpoints } = backendFor(args.env, path.join(root, "config/backend.json"));
  const downloadsUrl = endpoints?.downloadsUrl;
  if (!downloadsUrl) throw new Error(`config/backend.json's ${args.env} entry has no downloadsUrl: deploy ${args.env} first (docs/deployment.md)`);
  const url = `${downloadsUrl}/${NOTICE_KEY}`;

  if (!args.clear && args.text === undefined) {
    const body = await published(url);
    console.log(body === null ? `${args.env} has no notice (${url})` : `${url}:\n${body.trim()}`);
    return;
  }
  const body = args.clear ? null : noticeFile(args.text, args.url);
  if (args.dryRun) {
    console.log(body === null ? `would remove s3://<DownloadsBucketName>/${NOTICE_KEY}` : `would upload ${NOTICE_KEY} (${CACHE_CONTROL}):\n${body.trim()}`);
    return;
  }

  const bucket = stackOutputs(args.env);
  if (bucket.url !== downloadsUrl) throw new Error(`PrequalChecker-${args.env}'s DownloadsUrl is ${bucket.url}, but config/backend.json says ${downloadsUrl}: run npm run app-config -- ${args.env} in infra/ and commit it`);
  if (body === null) {
    execFileSync("aws", ["s3", "rm", `s3://${bucket.bucket}/${NOTICE_KEY}`, "--only-show-errors"], { stdio: "inherit" });
    console.log(`Cleared ${args.env}'s notice: the apps stop showing it within a minute or so, at their next read (hourly, and at each start).`);
    return;
  }
  const dir = mkdtempSync(path.join(tmpdir(), "notice-"));
  try {
    const file = path.join(dir, NOTICE_KEY);
    writeFileSync(file, body);
    execFileSync("aws", ["s3", "cp", file, `s3://${bucket.bucket}/${NOTICE_KEY}`, "--cache-control", CACHE_CONTROL, "--content-type", "application/json; charset=utf-8", "--only-show-errors"], { stdio: "inherit" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  // What the apps get, through CloudFront: this one, or the one before until its minute is up.
  const served = await published(url);
  if (served === null) throw new Error(`${url} answers no file after the upload`);
  console.log(`Published ${args.env}'s notice at ${url}${served === body ? "" : " (CloudFront still serves the one before for up to a minute)"}:\n${body.trim()}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`notice: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
