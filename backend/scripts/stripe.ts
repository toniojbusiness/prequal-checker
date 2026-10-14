import { CloudFormationClient, DescribeStacksCommand } from "@aws-sdk/client-cloudformation";
import { GetSecretValueCommand, PutSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { parseArgs } from "node:util";
import { stripeClient } from "../src/lib/stripe.ts";
import { setUpStripe } from "./stripeSetup.ts";

/**
 * Sets up an environment's Stripe account (docs/deployment.md, section 9) with the operator's own
 * AWS credentials (AWS_PROFILE): its stack's outputs say where its API and pages are, which secret
 * holds its Stripe key (put there by the owner) and which takes the webhook's signing secret.
 *
 *   AWS_PROFILE=prequal-main npm run stripe -- --env dev setup [--dry-run] [--recreate-webhook]
 *
 * prod's changes need --yes, and its live key (at launch) --live too; dev and staging refuse a live key.
 */

const USAGE = "Usage: npm run stripe -- --env <dev|staging|prod> setup [--dry-run] [--recreate-webhook] [--yes] [--live]";
const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: { env: { type: "string" }, "dry-run": { type: "boolean" }, "recreate-webhook": { type: "boolean" }, yes: { type: "boolean" }, live: { type: "boolean" } },
});
const env = values.env;
if ((env !== "dev" && env !== "staging" && env !== "prod") || positionals.join(" ") !== "setup") {
  console.error(USAGE);
  process.exit(2);
}

const cloudFormation = new CloudFormationClient({});
const { Stacks } = await cloudFormation.send(new DescribeStacksCommand({ StackName: `PrequalChecker-${env}` }));
const outputs = Object.fromEntries((Stacks?.[0]?.Outputs ?? []).map((output) => [output.OutputKey, output.OutputValue]));
for (const name of ["ApiUrl", "DownloadsUrl", "PaymentWebhookSecretArn", "StripeSecretKeyName"]) if (!outputs[name]) throw new Error(`PrequalChecker-${env} has no ${name} output: deploy it first (docs/deployment.md)`);

const secrets = new SecretsManagerClient({});
const read = async (id: string) => (await secrets.send(new GetSecretValueCommand({ SecretId: id }))).SecretString ?? "";
const key = await read(outputs.StripeSecretKeyName as string);
const live = /^(sk|rk)_live_/.test(key);
if (!live && !/^(sk|rk)_test_/.test(key)) throw new Error(`${outputs.StripeSecretKeyName} doesn't hold a Stripe secret key (sk_ or rk_)`);
const dryRun = values["dry-run"] === true;
if (live && values.live !== true) throw new Error(`${outputs.StripeSecretKeyName} holds a LIVE key: add --live to set up live mode (prod, at launch)`);
if (env === "prod" && !dryRun && values.yes !== true) throw new Error("A change in prod needs --yes (try --dry-run first)");

await setUpStripe(
  {
    env,
    stripe: stripeClient(key),
    live,
    apiUrl: outputs.ApiUrl as string,
    downloadsUrl: (outputs.DownloadsUrl as string).replace(/\/+$/, ""),
    webhookSecret: {
      read: () => read(outputs.PaymentWebhookSecretArn as string),
      write: async (value) => void (await secrets.send(new PutSecretValueCommand({ SecretId: outputs.PaymentWebhookSecretArn, SecretString: value }))),
    },
    say: (line) => console.log(line),
  },
  { dryRun, recreateWebhook: values["recreate-webhook"] === true },
);
