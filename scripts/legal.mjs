import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";
import { backendFor } from "./backend.mjs";
import { stackOutputs } from "./release.mjs";

/**
 * Publishes the terms of service and privacy policy (docs/deployment.md, "Publishing the terms"):
 * renders legal/<name>.md to standalone HTML pages and uploads them to PQ_ENV's downloads bucket
 * (dev by default), which its CloudFront distribution serves at the URLs the app links to:
 *
 *   <downloadsUrl>/legal/terms-of-service.html, <downloadsUrl>/legal/privacy-policy.html
 *
 * and each version's copy at legal/<version>/<name>.html, the record of what that version said.
 *
 *   PQ_ENV=dev npm run legal [-- --dry-run]
 *
 * --dry-run  Renders the pages into release/legal/ and lists what it would upload, touching no AWS.
 *
 * The pages load nothing: no script, font, image or stylesheet from anywhere, the CSS inlined and
 * pinned by the page's Content-Security-Policy. A document's front matter gives its title,
 * version (both documents share one: they are accepted together), effective date and status; a
 * draft may hold bracketed placeholders ([CONTACT EMAIL]), shown highlighted, and only final
 * documents with none may go to prod. The AWS CLI uploads with the credentials at hand
 * (AWS_PROFILE, or CI's).
 */

const root = fileURLToPath(new URL("..", import.meta.url));

/** The documents, by the name of their source (legal/<name>.md) and page (<name>.html). */
export const DOCUMENTS = ["terms-of-service", "privacy-policy"];

/** Where the pages go in the bucket, and under the downloads URL. */
export const LEGAL = "legal";

/** Short, so a corrected page is out within minutes (CloudFront's default behavior keeps it no longer than this says). */
export const CACHE_CONTROL = "public, max-age=300";

/** A fact only the owner knows, written [IN CAPITALS] with an optional ": note" (not a link). */
const PLACEHOLDER = /^\[([A-Z][A-Z0-9]*(?:[ /&'-][A-Z0-9]+)*)(?::[^\]\n]*)?\](?!\()/;

const escape = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** An id for a heading: its words, without its number, so ids outlast renumbering. */
const slug = (text) => text.replace(/^\d+\.\s*/, "").toLowerCase().replace(/&[a-z]+;|<[^>]+>/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** A document's front matter (`key: value` lines between `---`) and its Markdown. */
export function parse(source) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(source.replace(/\r\n/g, "\n"));
  if (!match) throw new Error("The document has no front matter");
  const meta = Object.fromEntries(match[1].split("\n").filter((line) => line.trim()).map((line) => {
    const at = line.indexOf(":");
    if (at === -1) throw new Error(`Front matter line "${line}" isn't key: value`);
    return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
  }));
  for (const key of ["title", "version", "effective", "status"]) if (!meta[key]) throw new Error(`The front matter has no ${key}`);
  if (!/^\d{4}-\d{2}$/.test(meta.version)) throw new Error(`version is a year and month such as 2026-10, not "${meta.version}"`);
  if (!["draft", "final"].includes(meta.status)) throw new Error(`status is draft or final, not "${meta.status}"`);
  return { meta, body: source.replace(/\r\n/g, "\n").slice(match[0].length) };
}

/** Text with its placeholders highlighted, each name added to `found`. */
function markPlaceholders(text, found) {
  return escape(text).replace(/\[([A-Z][A-Z0-9 /&'-]*?)(?::[^\]]*)?\]/g, (whole, name) => {
    found.add(name);
    return `<mark class="placeholder">${whole}</mark>`;
  });
}

/** `name`'s page: its HTML, front matter, and the placeholders still in it. */
export function render(name, source = readFileSync(path.join(root, LEGAL, `${name}.md`), "utf8")) {
  const { meta, body } = parse(source);
  const placeholders = new Set();
  const contents = [];
  const ids = new Set();
  const marked = new Marked({
    gfm: true,
    renderer: {
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        let id = slug(inner);
        for (let n = 2; ids.has(id); n++) id = `${slug(inner)}-${n}`;
        ids.add(id);
        if (depth === 2) contents.push({ id, inner });
        return `<h${depth} id="${id}">${inner}</h${depth}>\n`;
      },
    },
    extensions: [{
      name: "placeholder",
      level: "inline",
      start: (src) => src.indexOf("["),
      tokenizer(src) {
        const match = PLACEHOLDER.exec(src);
        return match ? { type: "placeholder", raw: match[0], name: match[1] } : undefined;
      },
      renderer(token) {
        placeholders.add(token.name);
        return `<mark class="placeholder">${escape(token.raw)}</mark>`;
      },
    }],
  });
  // A wide table scrolls by itself on a phone, and by keyboard.
  const article = marked.parse(body).replace(/<table>/g, '<div class="table" role="region" aria-label="Table" tabindex="0"><table>').replace(/<\/table>/g, "</table></div>");
  const effective = markPlaceholders(meta.effective, placeholders);
  if (meta.status === "final" && placeholders.size) throw new Error(`${name} is final but still has placeholders: ${[...placeholders].join(", ")}`);

  const css = readFileSync(path.join(root, LEGAL, "page.css"), "utf8");
  const style = `\n${css}`;
  const hash = createHash("sha256").update(style).digest("base64");
  const other = DOCUMENTS.filter((d) => d !== name).map((d) => `<a href="${d}.html">${escape(parse(readFileSync(path.join(root, LEGAL, `${d}.md`), "utf8")).meta.title)}</a>`).join(" ");
  const draft = meta.status === "draft";
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light dark">
<title>${escape(meta.title)}${draft ? " (draft)" : ""} - OneProfile</title>
<style>${style}</style>
</head>
<body>
<main>
<header>
<p class="product">OneProfile</p>
<h1>${escape(meta.title)}</h1>
<p class="meta">Version ${escape(meta.version)}. Effective ${effective}.</p>
${draft ? `<div class="draft" role="note"><strong>Draft for review</strong>This version is not in effect yet. Highlighted text in <mark class="placeholder">[BRACKETS]</mark> marks facts still to be filled in.</div>\n` : ""}<nav aria-labelledby="contents"><h2 id="contents">Contents</h2><ol>
${contents.map(({ id, inner }) => `<li><a href="#${id}">${inner}</a></li>`).join("\n")}
</ol></nav>
</header>
${article}</main>
<footer><p>${escape(meta.title)}, version ${escape(meta.version)}. See also: ${other}.</p></footer>
</body>
</html>
`;
  return { name, meta, html, placeholders: [...placeholders] };
}

/** Both documents, checked to be one version, as they are accepted together. */
export function renderAll() {
  const docs = DOCUMENTS.map((name) => render(name));
  const versions = new Set(docs.map((d) => d.meta.version));
  if (versions.size !== 1) throw new Error(`The documents must share one version, not ${[...versions].join(" and ")}`);
  return docs;
}

/** Whether `docs` may go to `env`: anything to dev and staging, for review; only final documents to prod. */
export function checkPublishable(env, docs) {
  if (env !== "prod") return;
  const drafts = docs.filter((d) => d.meta.status !== "final");
  if (drafts.length) throw new Error(`prod takes final documents only: ${drafts.map((d) => d.name).join(", ")} ${drafts.length === 1 ? "is a draft" : "are drafts"} (set status: final once every placeholder is filled in)`);
}

/** The keys a version's pages go to: its own copies first, then the stable names the app links to. */
export function uploadKeys(version) {
  return [...DOCUMENTS.map((name) => ({ name, key: `${LEGAL}/${version}/${name}.html` })), ...DOCUMENTS.map((name) => ({ name, key: `${LEGAL}/${name}.html` }))];
}

async function main() {
  const env = process.env.PQ_ENV || "dev";
  const argv = process.argv.slice(2);
  for (const arg of argv) if (arg !== "--dry-run") throw new Error(`Unknown option ${arg}`);
  const dryRun = argv.includes("--dry-run");
  const { endpoints } = backendFor(env, path.join(root, "config/backend.json"));
  const downloadsUrl = endpoints?.downloadsUrl;
  if (!downloadsUrl) throw new Error(`config/backend.json's ${env} entry has no downloadsUrl: deploy ${env} first (docs/deployment.md)`);

  const docs = renderAll();
  checkPublishable(env, docs);
  const out = path.join(root, "release", LEGAL);
  mkdirSync(out, { recursive: true });
  for (const doc of docs) {
    writeFileSync(path.join(out, `${doc.name}.html`), doc.html);
    console.log(`${doc.name}: version ${doc.meta.version}, ${doc.meta.status}${doc.placeholders.length ? `, placeholders: ${doc.placeholders.join(", ")}` : ""}`);
  }
  const { version } = docs[0].meta;
  console.log(`Rendered to ${path.relative(root, out)}/`);

  const bucket = dryRun ? null : stackOutputs(env);
  if (bucket && bucket.url !== downloadsUrl) throw new Error(`PrequalChecker-${env}'s DownloadsUrl is ${bucket.url}, but config/backend.json says ${downloadsUrl}: run npm run app-config -- ${env} in infra/ and commit it`);
  for (const { name, key } of uploadKeys(version)) {
    console.log(`${dryRun ? "would upload" : "uploading"} ${key} (${CACHE_CONTROL})`);
    if (!dryRun) execFileSync("aws", ["s3", "cp", path.join(out, `${name}.html`), `s3://${bucket.bucket}/${key}`, "--cache-control", CACHE_CONTROL, "--content-type", "text/html; charset=utf-8", "--only-show-errors"], { stdio: "inherit" });
  }
  if (dryRun) return;

  // What the app's links and a browser get, through CloudFront.
  for (const { key } of uploadKeys(version)) {
    const response = await fetch(`${downloadsUrl}/${key}`);
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !type.startsWith("text/html")) throw new Error(`${downloadsUrl}/${key} answers ${response.status} ${type}`);
  }
  console.log(`Published version ${version} to ${env} (a page replaced shows within ${CACHE_CONTROL.match(/\d+/)[0] / 60} minutes, as CloudFront caches it that long):`);
  for (const name of DOCUMENTS) console.log(`  ${downloadsUrl}/${LEGAL}/${name}.html`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`legal: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
