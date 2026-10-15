import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DATA_RESOURCES } from "../lib/backendStack.ts";
import { ENVIRONMENTS } from "../lib/environments.ts";

/**
 * GitHub Actions' deploy (.github/workflows/deploy.yml), after `cdk deploy --no-execute` has made
 * the stack's change set: `check` lists its changes (in the job's summary too) and refuses one
 * that replaces or removes the environment's data (DATA_RESOURCES), which is deployed from a
 * laptop instead, its diff read first (docs/deployment.md, section 5); `execute` runs it, waits for
 * the stack, and writes its outputs to cdk-outputs/<env>.json as `cdk deploy` does. A change set
 * that was never made (the stack had no changes) is nothing to check or run. The AWS CLI runs with
 * the credentials at hand: the environment's deployer role.
 *
 *   node scripts/changeSet.ts check|execute <dev|staging|prod> <change set name>
 */

/** A change set's change, as `describe-change-set` gives it. */
export interface ResourceChange {
  Action: string;
  LogicalResourceId: string;
  ResourceType: string;
  Replacement?: string;
}

/** Why `changes` can't be deployed from GitHub Actions: one line a data resource it replaces (or may) or removes. */
export function refusals(changes: ResourceChange[]): string[] {
  return changes
    .filter((change) => (DATA_RESOURCES as readonly string[]).includes(change.LogicalResourceId))
    .filter((change) => change.Action === "Remove" || (change.Action === "Modify" && change.Replacement !== undefined && change.Replacement !== "False"))
    .map((change) => `${change.LogicalResourceId} (${change.ResourceType}): ${change.Action === "Remove" ? "removed" : change.Replacement === "True" ? "replaced" : "may be replaced"}`);
}

/** The change set as a Markdown table, for the job's summary. */
export function summary(stack: string, changes: ResourceChange[]): string {
  if (!changes.length) return `### ${stack}\n\nNo changes.\n`;
  const rows = changes.map((change) => `| ${change.Action} | ${change.LogicalResourceId} | ${change.ResourceType} | ${change.Replacement ?? ""} |`);
  return [`### ${stack}`, "", "| Action | Resource | Type | Replacement |", "| --- | --- | --- | --- |", ...rows, ""].join("\n");
}

const aws = (...args: string[]): string => execFileSync("aws", [...args, "--output", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** The change set's changes, or null when there is none (`cdk deploy` makes none for a stack without changes). */
function changesOf(stack: string, name: string): ResourceChange[] | null {
  const changes: ResourceChange[] = [];
  let token: string | undefined;
  do {
    let page: { Status: string; StatusReason?: string; Changes?: { ResourceChange: ResourceChange }[]; NextToken?: string };
    try {
      page = JSON.parse(aws("cloudformation", "describe-change-set", "--stack-name", stack, "--change-set-name", name, ...(token ? ["--next-token", token] : [])));
    } catch (err) {
      if (/ChangeSetNotFound|does not exist/.test(String((err as { stderr?: string }).stderr))) return null;
      throw err;
    }
    if (page.Status === "FAILED" && /didn't contain changes|No updates/.test(page.StatusReason ?? "")) return null;
    if (page.Status !== "CREATE_COMPLETE") throw new Error(`${stack}'s change set ${name} is ${page.Status}: ${page.StatusReason ?? ""}`);
    changes.push(...(page.Changes ?? []).map((change) => change.ResourceChange));
    token = page.NextToken;
  } while (token);
  return changes;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, env = "", name = ""] = process.argv.slice(2);
  if (!(ENVIRONMENTS as readonly string[]).includes(env) || !name || (command !== "check" && command !== "execute")) {
    throw new Error("node scripts/changeSet.ts check|execute <dev|staging|prod> <change set name>");
  }
  const stack = `PrequalChecker-${env}`;
  const changes = changesOf(stack, name);
  if (command === "check") {
    const text = summary(stack, changes ?? []);
    console.log(text);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
    const refused = refusals(changes ?? []);
    if (refused.length) {
      console.error(`${stack}'s change set would replace or remove its data, which a deploy from GitHub Actions never does:\n  ${refused.join("\n  ")}\nRead the diff and deploy it from a laptop if it is meant (docs/deployment.md, section 5).`);
      process.exit(1);
    }
  } else {
    if (changes) {
      aws("cloudformation", "execute-change-set", "--stack-name", stack, "--change-set-name", name);
      execFileSync("aws", ["cloudformation", "wait", "stack-update-complete", "--stack-name", stack], { stdio: "inherit" });
      console.log(`${stack}: updated`);
    } else {
      console.log(`${stack}: no changes`);
    }
    const stacks = JSON.parse(aws("cloudformation", "describe-stacks", "--stack-name", stack)) as { Stacks: { Outputs?: { OutputKey: string; OutputValue: string }[] }[] };
    const outputs = Object.fromEntries((stacks.Stacks[0]?.Outputs ?? []).map((output) => [output.OutputKey, output.OutputValue]));
    mkdirSync("cdk-outputs", { recursive: true });
    writeFileSync(`cdk-outputs/${env}.json`, `${JSON.stringify({ [stack]: outputs }, null, 2)}\n`);
  }
}
