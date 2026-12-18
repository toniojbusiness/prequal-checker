import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

/** A workflow of .github/workflows/, as its text. */
const workflow = (name: string) => readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), "utf8");

/** The events that start it: the keys under `on:`. */
const triggers = (text: string) => [...(/^on:\n((?: {2}.*\n)+)/m.exec(text)?.[1] ?? "").matchAll(/^ {2}(\w+):/gm)].map((match) => match[1]);

test("dev deploys on each push to master; staging, prod, releases and the notice only when run by hand", () => {
  assert.deepEqual(triggers(workflow("deploy-dev.yml")), ["push", "workflow_dispatch"]);
  assert.match(workflow("deploy-dev.yml"), /push:\n {4}branches: \[master\]\n/);
  for (const name of ["deploy-staging.yml", "deploy-prod.yml", "release.yml", "notice.yml"]) assert.deepEqual(triggers(workflow(name)), ["workflow_dispatch"], name);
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
    assert.doesNotMatch(text, /AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY/, name);
    // No secret but the Mac release's signing identity (docs/deployment.md, "The Mac's signing identity").
    const secrets = [...text.matchAll(/secrets\.(\w+)/g)].map((secret) => secret[1]);
    assert.deepEqual(secrets, name === "release.yml" ? ["MAC_SIGNING_P12", "MAC_SIGNING_PASSWORD"] : [], name);
  }
  assert.match(workflow("deploy-dev.yml"), /environment: dev\n {6}confirm: dev\n/);
  for (const env of ["staging", "prod"]) assert.match(workflow(`deploy-${env}.yml`), new RegExp(`environment: ${env}\\n {6}confirm: \\$\\{\\{ inputs\\.confirm \\}\\}\\n`), env);
});

test("the notice is published from master alone, in the GitHub environment it names, with its name typed to confirm, as the deployer", () => {
  const text = workflow("notice.yml");
  assert.match(text, /\n {6}environment:\n(?: {8}.*\n)* {8}type: choice\n {8}options: \[dev, staging, prod\]\n {8}required: true\n/);
  assert.match(text, /\n {6}confirm:\n(?: {8}.*\n)* {8}required: true\n/);
  assert.match(text, /if \[ "\$REF" != "refs\/heads\/master" \]; then echo "::error::\w+ come from master/);
  assert.match(text, /if \[ "\$CONFIRM" != "\$PQ_ENV" \]; then/);
  assert.match(text, /environment: \$\{\{ inputs\.environment \}\}\n/);
  assert.match(text, /PQ_ENV: \$\{\{ inputs\.environment \}\}\n/);
  // The deployer alone, which may put and delete notice.json: no AWS key and no secret.
  assert.deepEqual([...text.matchAll(/role-to-assume: (.*)\n/g)].map((role) => role[1]), ["arn:aws:iam::${{ vars.AWS_ACCOUNT_ID }}:role/prequal-checker-${{ inputs.environment }}-deployer"]);
  assert.doesNotMatch(text, /secrets\.|AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY/);
  assert.ok(text.indexOf("Notices come from master") < text.indexOf("role-to-assume") && text.indexOf("role-to-assume") < text.indexOf("node scripts/notice.mjs"), "the checks, then the role, then the notice");
  // What was typed is an environment variable of its step, never written into a script's text.
  for (const [, script] of text.matchAll(/\n {8}run: \|\n((?: {10}.*\n)+)/g)) assert.doesNotMatch(script!, /\$\{\{/, "no input in a script's text");
  assert.doesNotMatch(text, /run: .*\$\{\{/);
  assert.match(text, /node scripts\/notice\.mjs "\$PQ_ENV" "\$@"\n/);
});

test("a pushed site publishes the catalog alone, from master, to dev, then staging, then prod, with each one's publisher role", () => {
  const text = workflow("catalog.yml");
  assert.deepEqual(triggers(text), ["push"]);
  assert.match(text, /push:\n {4}branches: \[master\]\n {4}paths: \["src\/main\/sites\/\*\*"\]\n/);
  assert.match(text, /\n {2}dev:\n {4}uses: \.\/\.github\/workflows\/publish-catalog\.yml\n {4}with:\n {6}environment: dev\n/);
  assert.match(text, /\n {2}staging:\n {4}needs: dev\n {4}uses: \.\/\.github\/workflows\/publish-catalog\.yml\n {4}with:\n {6}environment: staging\n/);
  assert.match(text, /\n {2}prod:\n {4}needs: staging\n {4}uses: \.\/\.github\/workflows\/publish-catalog\.yml\n {4}with:\n {6}environment: prod\n/);

  const publish = workflow("publish-catalog.yml");
  assert.deepEqual(triggers(publish), ["workflow_call"]);
  assert.match(publish, /if \[ "\$REF" != "refs\/heads\/master" \]; then echo "::error::\w+ come from master/);
  assert.match(publish, /environment: \$\{\{ inputs\.environment \}\}\n/);
  assert.match(publish, /PQ_ENV: \$\{\{ inputs\.environment \}\}\n/);
  // The publisher alone, which may upload a catalog and sign one: never the deployer, and no AWS key.
  assert.deepEqual([...publish.matchAll(/role-to-assume: (.*)\n/g)].map((role) => role[1]), ["arn:aws:iam::${{ vars.AWS_ACCOUNT_ID }}:role/prequal-checker-${{ inputs.environment }}-catalog-publisher"]);
  assert.doesNotMatch(publish, /secrets\.|AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY/);
  assert.ok(publish.indexOf("Catalogs come from master") < publish.indexOf("role-to-assume") && publish.indexOf("role-to-assume") < publish.indexOf("npm run catalog"), "the master check, then the role, then the catalog");
});

test("a deploy reads its change set, refusing one that replaces the environment's data, before it runs it", () => {
  const steps = workflow("deploy.yml");
  const order = ["--no-execute --change-set-name", "changeSet.ts check", "changeSet.ts execute", "appConfig.ts", "npm run legal", "npm run billing-pages", "npm run site", "npm run phone-app", "npm run catalog"].map((step) => steps.indexOf(step));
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
