import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

/** A workflow of .github/workflows/, as its text. */
const workflow = (name: string) => readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), "utf8");

/** The events that start it: the keys under `on:`. */
const triggers = (text: string) => [...(/^on:\n((?: {2}.*\n)+)/m.exec(text)?.[1] ?? "").matchAll(/^ {2}(\w+):/gm)].map((match) => match[1]);

test("dev deploys on each push to master; staging, prod and releases only when run by hand", () => {
  assert.deepEqual(triggers(workflow("deploy-dev.yml")), ["push", "workflow_dispatch"]);
  assert.match(workflow("deploy-dev.yml"), /push:\n {4}branches: \[master\]\n/);
  for (const name of ["deploy-staging.yml", "deploy-prod.yml", "release.yml"]) assert.deepEqual(triggers(workflow(name)), ["workflow_dispatch"], name);
  assert.deepEqual(triggers(workflow("deploy.yml")), ["workflow_call"]);
});

test("a deploy or a release runs from master alone, in the GitHub environment it names, with its name typed to confirm", () => {
  for (const name of ["deploy.yml", "release.yml"]) {
    const text = workflow(name);
    assert.match(text, /if \[ "\$REF" != "refs\/heads\/master" \]; then echo "::error::\w+ come from master/, name);
    assert.match(text, /if \[ "\$CONFIRM" != "\$PQ_ENV" \]; then/, name);
    assert.match(text, /environment: \$\{\{ inputs\.environment \}\}\n/, name);
    assert.match(text, /PQ_ENV: \$\{\{ inputs\.environment \}\}\n/, name);
    // The roles are the environment's own, which trust that GitHub environment's jobs from master alone; no AWS key.
    const roles = [...text.matchAll(/role-to-assume: arn:aws:iam::\$\{\{ vars\.AWS_ACCOUNT_ID \}\}:role\/prequal-checker-\$\{\{ inputs\.environment \}\}-([\w-]+)\n/g)].map((role) => role[1]);
    assert.equal(roles.length, [...text.matchAll(/role-to-assume:/g)].length, `${name}: a role of the environment's own`);
    // A release holds the releaser alone, which may write releases/ and nothing else: never the deployer.
    assert.deepEqual(roles, name === "release.yml" ? ["releaser"] : ["deployer", "catalog-publisher"], name);
    assert.doesNotMatch(text, /secrets\.|AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY/, name);
  }
  assert.match(workflow("deploy-dev.yml"), /environment: dev\n {6}confirm: dev\n/);
  for (const env of ["staging", "prod"]) assert.match(workflow(`deploy-${env}.yml`), new RegExp(`environment: ${env}\\n {6}confirm: \\$\\{\\{ inputs\\.confirm \\}\\}\\n`), env);
});

test("a deploy reads its change set, refusing one that replaces the environment's data, before it runs it", () => {
  const steps = workflow("deploy.yml");
  const order = ["--no-execute --change-set-name", "changeSet.ts check", "changeSet.ts execute", "appConfig.ts", "npm run legal", "npm run billing-pages", "npm run catalog"].map((step) => steps.indexOf(step));
  assert.ok(order.every((at) => at > 0), "every step is there");
  assert.deepEqual([...order].sort((a, b) => a - b), order, "in this order");
  assert.ok(steps.indexOf("npm --prefix infra test") < order[0]!, "the tests first");
});

test("every action a workflow uses is pinned to a commit, and checkout leaves no token behind", () => {
  for (const name of readdirSync(new URL("../../.github/workflows/", import.meta.url)).filter((file) => file.endsWith(".yml"))) {
    const text = workflow(name);
    for (const [, action] of text.matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)) {
      // A workflow of this repository's own, or another's at a full commit SHA: never a tag or a branch, which can be moved.
      if (action!.startsWith("./")) continue;
      assert.match(action!, /^[\w.-]+\/[\w.-]+(\/[\w./-]+)?@[0-9a-f]{40}$/, `${name}: ${action}`);
    }
    for (const step of text.matchAll(/uses: actions\/checkout@\S+[^\n]*\n((?: {8,}.*\n)*)/g)) assert.match(step[1] ?? "", /persist-credentials: false/, `${name}: checkout keeps the job's token in .git/config`);
  }
});
