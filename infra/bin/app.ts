import { App } from "aws-cdk-lib";
import { backendCode } from "../lib/backendCode.ts";
import { BackendStack } from "../lib/backendStack.ts";
import { deployTarget, environmentNamed } from "../lib/environments.ts";

/**
 * The CDK app: one environment's backend stack, PrequalChecker-<env>, picked with `-c env=<name>`
 * (dev by default). docs/deployment.md has the commands.
 */
const app = new App();
const config = environmentNamed(app.node.tryGetContext("env") ?? "dev");
/** Where staging's and prod's API alarm is emailed: `-c alarmEmail=...` or PQ_ALARM_EMAIL. */
const alarmEmail: unknown = app.node.tryGetContext("alarmEmail") ?? process.env.PQ_ALARM_EMAIL;

new BackendStack(app, `PrequalChecker-${config.name}`, {
  env: deployTarget(config, { account: app.node.tryGetContext("account"), region: app.node.tryGetContext("region") }),
  config,
  code: backendCode(),
  ...(typeof alarmEmail === "string" && alarmEmail ? { alarmEmail } : {}),
});
