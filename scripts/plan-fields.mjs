// Runs the filler's question planner over the fields of an --explore dump, with the test profile
// (test/profile.ts), and lists page by page which fields a run would answer and which it would
// not: the build-time signal that stands in for a live fill. Nothing is opened or typed.
//
//   node scripts/plan-fields.mjs <explore dump.json> [--signup]
//
// A dump of a sign-up site (or with --signup) is planned as a sign-up: its terms boxes are ticked
// and sign-in forms left alone. Password boxes are planned as if a password were saved. A site's
// own StepRules.questions aren't in the dump, so fields only those answer show as unanswered.
import { readFileSync } from "node:fs";
import { loadTs } from "./sites.mjs";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
if (!file) {
  console.error("Usage: node scripts/plan-fields.mjs <explore dump.json> [--signup]");
  process.exit(1);
}
const dump = JSON.parse(readFileSync(file, "utf8"));
if (!Array.isArray(dump.pages)) {
  console.error(`${file} isn't an --explore dump (no "pages")`);
  process.exit(1);
}
const signUp = args.includes("--signup") || dump.site?.kind === "signup";
const { plan, testProfile } = await loadTs(
  `export { plan } from "./src/main/adapters/questions"; export { testProfile } from "./test/profile";`,
  "plan-fields-entry.ts",
);
const PASSWORD = "Placeholder-Password-1";
const profile = { ...testProfile, accountPassword: testProfile.accountPassword || PASSWORD };

/** The filler's answer: the profile's, except that a sign-up agrees to the site's terms (stepFiller's planFor). */
function planFor(field) {
  const planned = plan(field, profile);
  return signUp && planned.question === "termsAgreement" ? { question: planned.question, answer: { kind: "check" } } : planned;
}

/** What the run would do with a field whose answer is `answer`, or null if no option fits it. */
function describe(field, members, answer) {
  switch (answer.kind) {
    case "check":
      return field.control === "checkbox" ? "tick it" : null;
    case "text": {
      const typed = answer.text === profile.accountPassword ? "<saved password>" : JSON.stringify(answer.text);
      if (field.control === "select") return field.custom || field.options?.some((o) => o.toLowerCase() === answer.text.toLowerCase()) ? `choose ${typed}` : null;
      return field.control === "text" ? `type ${typed}${field.combobox ? " and pick a suggestion" : ""}` : null;
    }
    case "choice": {
      if (field.control === "select" && field.custom) return "choose the option that fits (its options show only once opened)";
      const options = field.control === "select" ? (field.options ?? []) : members.map((m) => m.label.trim());
      const fits = options.find((o) => answer.option.test(o));
      return fits === undefined ? null : `choose ${JSON.stringify(fits)}`;
    }
  }
  return null;
}

const totals = { answered: 0, "to you": 0, left: 0, skipped: 0 };
for (const [i, page] of dump.pages.entries()) {
  console.log(`\nPage ${i + 1} (${page.step}): ${page.url}${page.error ? ` [step failed: ${page.error}]` : ""}`);
  const seen = new Set();
  for (const field of page.fields) {
    if (field.group && seen.has(field.group)) continue;
    if (field.group) seen.add(field.group);
    const members = field.group ? page.fields.filter((f) => f.group === field.group) : [field];
    const name = (field.control === "radio" ? field.question || members.map((m) => m.label).join(" / ") : field.label) || field.name || "(no label)";
    const shown = `${field.control} "${name.slice(0, 90)}"${field.required ? " [required]" : ""}`;
    let verdict;
    let detail;
    if (signUp && field.signIn) [verdict, detail] = ["skipped", "a sign-in form's"];
    else {
      const { question, answer } = planFor(field);
      if (answer?.kind === "leave") [verdict, detail] = ["left", `${question}, left as the site has it`];
      else if (answer) {
        const does = describe(field, members, answer);
        [verdict, detail] = does ? ["answered", `${question}: ${does}`] : ["to you", `${question}, but no option fits the profile`];
      } else if (question) [verdict, detail] = field.required ? ["to you", `${question}, which the profile has no answer for`] : ["left", `${question}, no profile answer, optional`];
      else [verdict, detail] = field.required ? ["to you", "not recognised"] : ["left", "not recognised, optional"];
    }
    totals[verdict]++;
    console.log(`  ${verdict.padEnd(9)} ${shown}: ${detail}`);
  }
  if (!page.fields.length) console.log("  (no fields)");
}
console.log(`\n${totals.answered} answered, ${totals["to you"]} to you, ${totals.left} left as they are, ${totals.skipped} skipped${signUp ? " (planned as a sign-up)" : ""}`);
