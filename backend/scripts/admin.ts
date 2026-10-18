import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminListGroupsForUserCommand,
  AdminRemoveUserFromGroupCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
  UserNotFoundException,
} from "@aws-sdk/client-cognito-identity-provider";
import { CloudFormationClient, DescribeStacksCommand } from "@aws-sdk/client-cloudformation";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { DeleteParameterCommand, GetParameterCommand, ParameterNotFound, PutParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { GetCallerIdentityCommand, STSClient } from "@aws-sdk/client-sts";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { minimumParameterName } from "../src/lib/appVersion.ts";
import { s3Backups } from "../src/lib/backups.ts";
import { adminCommand, ENVIRONMENTS, type EnvironmentName, USAGE, UsageError } from "./adminCommands.ts";

/**
 * The administrator's script (docs/deployment.md, "Administering accounts"): disables and enables
 * accounts, grants entitlement overrides, changes a plan's limits, makes an account the owner's
 * (the one way to: no function may change a user's groups), for tests sets an account's
 * subscription, and sets the oldest app version the environment serves. It runs with the operator's own AWS credentials (AWS_PROFILE), against the
 * environment `--env` names: its table (prequal-checker-<env>), user pool and downloads (config/backend.json),
 * its minimum app version's SSM parameter, and its backup bucket (the stack's BackupBucketName output).
 *
 *   AWS_PROFILE=prequal-main npm run admin -- --env dev show sam@example.com
 */

const argv = process.argv.slice(2);
try {
  // Only --env here, as a value (undeclared, it would be a flag): adminCommand checks the rest.
  const env = parseArgs({ args: argv, allowPositionals: true, strict: false, options: { env: { type: "string" } } }).values.env;
  if (!(ENVIRONMENTS as readonly unknown[]).includes(env)) throw new UsageError(`--env takes one of ${ENVIRONMENTS.join(", ")}`);
  const backends = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../../config/backend.json"), "utf8")) as Record<string, { region: string; userPoolId: string; downloadsUrl?: string } | null>;
  const backend = backends[env as EnvironmentName];
  if (!backend) throw new UsageError(`${String(env)} isn't deployed (config/backend.json has no entry for it)`);
  const cognito = new CognitoIdentityProviderClient({ region: backend.region });
  const sts = new STSClient({ region: backend.region });
  const ssm = new SSMClient({ region: backend.region });
  const parameter = minimumParameterName(String(env));
  let operator: Promise<string> | undefined;
  const output = await adminCommand(argv, {
    env: env as EnvironmentName,
    tableName: `prequal-checker-${String(env)}`,
    table: DynamoDBDocumentClient.from(new DynamoDBClient({ region: backend.region }), { marshallOptions: { removeUndefinedValues: true } }),
    async findUser(emailOrId) {
      try {
        // A user's name is its id (sub); its email is an alias, which AdminGetUser takes too.
        const found = await cognito.send(new AdminGetUserCommand({ UserPoolId: backend.userPoolId, Username: emailOrId }));
        const email = found.UserAttributes?.find((attribute) => attribute.Name === "email")?.Value ?? null;
        const sub = found.UserAttributes?.find((attribute) => attribute.Name === "sub")?.Value ?? found.Username;
        if (!sub) throw new Error(`The user pool answered no id for ${emailOrId}`);
        return { userId: sub, email };
      } catch (err) {
        if (err instanceof UserNotFoundException) throw new UsageError(`No account ${emailOrId} in ${String(env)}'s user pool`);
        throw err;
      }
    },
    async groups(userId) {
      const groups: string[] = [];
      let next: string | undefined;
      do {
        const page = await cognito.send(new AdminListGroupsForUserCommand({ UserPoolId: backend.userPoolId, Username: userId, ...(next ? { NextToken: next } : {}) }));
        groups.push(...(page.Groups ?? []).flatMap((group) => (group.GroupName ? [group.GroupName] : [])));
        next = page.NextToken;
      } while (next);
      return groups;
    },
    async setGroup(userId, group, member) {
      const input = { UserPoolId: backend.userPoolId, Username: userId, GroupName: group };
      await cognito.send(member ? new AdminAddUserToGroupCommand(input) : new AdminRemoveUserFromGroupCommand(input));
    },
    async createUser(email, temporaryPassword) {
      // No email (SUPPRESS): the operator is shown the temporary password. Its email verified, on
      // the operator's word, so a forgotten password can be reset to it.
      const made = await cognito.send(
        new AdminCreateUserCommand({ UserPoolId: backend.userPoolId, Username: email, UserAttributes: [{ Name: "email", Value: email }, { Name: "email_verified", Value: "true" }], TemporaryPassword: temporaryPassword, MessageAction: "SUPPRESS" }),
      );
      const sub = made.User?.Attributes?.find((attribute) => attribute.Name === "sub")?.Value ?? made.User?.Username;
      if (!sub) throw new Error(`The user pool answered no id for ${email}`);
      return { userId: sub, email };
    },
    async setTemporaryPassword(userId, temporaryPassword) {
      // Only an account that never signed in: one that has keeps the password it chose.
      const found = await cognito.send(new AdminGetUserCommand({ UserPoolId: backend.userPoolId, Username: userId }));
      if (found.UserStatus !== "FORCE_CHANGE_PASSWORD") return "signed_in";
      await cognito.send(new AdminSetUserPasswordCommand({ UserPoolId: backend.userPoolId, Username: userId, Password: temporaryPassword, Permanent: false }));
      return "set";
    },
    operator: () => (operator ??= sts.send(new GetCallerIdentityCommand({})).then(({ Arn }) => Arn ?? "unknown")),
    now: () => new Date(),
    minimumVersion: {
      async get() {
        try {
          const { Parameter } = await ssm.send(new GetParameterCommand({ Name: parameter }));
          return Parameter?.Value ? { version: Parameter.Value, setAt: Parameter.LastModifiedDate?.toISOString() ?? null } : null;
        } catch (err) {
          if (err instanceof ParameterNotFound) return null;
          throw err;
        }
      },
      async set(version) {
        await ssm.send(new PutParameterCommand({ Name: parameter, Value: version, Type: "String", Overwrite: true, Description: `The oldest OneProfile app version ${String(env)} serves (npm run admin -- min-version)` }));
      },
      async clear() {
        try {
          await ssm.send(new DeleteParameterCommand({ Name: parameter }));
        } catch (err) {
          if (!(err instanceof ParameterNotFound)) throw err;
        }
      },
    },
    async publishedVersions() {
      if (!backend.downloadsUrl) return [];
      const published: { feed: string; version: string }[] = [];
      // electron-builder's feeds: `version: 1.2.3` on a line of its own (scripts/release.mjs).
      for (const feed of ["latest.yml", "latest-mac.yml"]) {
        const response = await fetch(`${backend.downloadsUrl}/releases/${feed}`, { cache: "no-store" });
        if (response.status === 403 || response.status === 404) continue;
        if (!response.ok) throw new Error(`${feed} answered ${response.status}`);
        const version = /^version:\s*['"]?([^'"\s]+)['"]?\s*$/m.exec(await response.text())?.[1];
        if (version) published.push({ feed, version });
      }
      return published;
    },
    async backups() {
      const { Stacks } = await new CloudFormationClient({ region: backend.region }).send(new DescribeStacksCommand({ StackName: `PrequalChecker-${String(env)}` }));
      const bucket = Stacks?.[0]?.Outputs?.find((o) => o.OutputKey === "BackupBucketName")?.OutputValue;
      if (!bucket) throw new UsageError(`PrequalChecker-${String(env)} has no backup bucket yet: deploy it first`);
      return s3Backups(bucket);
    },
  });
  console.log(output);
} catch (err) {
  if (!(err instanceof UsageError)) throw err;
  console.error(`${err.message}\n\n${USAGE}`);
  process.exitCode = 2;
}
