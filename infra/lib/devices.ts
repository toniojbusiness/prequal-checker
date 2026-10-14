import { Stack } from "aws-cdk-lib";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Auth } from "./auth.ts";
import type { Data } from "./data.ts";
import { deviceCodesProblem } from "./environments.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * Devices and the session (Phase 5, docs/api-contract.md): POST /devices/register, which takes one
 * of the plan's devices and emails the account a code for each new one; GET /devices; DELETE
 * /devices/{installationId}, which removes one within the plan's swaps and has Cognito forget it;
 * and POST and DELETE /sessions/lease, the account's one session at a time, which another computer
 * takes over with an emailed code. Each function is granted only the calls it makes: on the table,
 * the user pool and SES.
 *
 * An environment without a sender for the codes (`deviceCodes`, environments.ts) isn't deployed:
 * prod's is its own domain, set up at launch, and nothing else may stand in for it.
 */
export class Devices extends Construct {
  constructor(scope: Construct, id: string, props: FeatureProps & { api: Api; data: Data; auth: Auth }) {
    super(scope, id);
    const { api, data, auth, config } = props;
    const problem = deviceCodesProblem(config);
    if (problem || !config.deviceCodes) throw new Error(problem ?? "No sender for the device codes");
    const sender = config.deviceCodes;
    const { region, account, partition } = Stack.of(this);
    const environment = { TABLE_NAME: data.table.tableName };
    // What a function that emails the account a code is told: the secret its hash is made with, the
    // user pool its verified email is asked of, and the sender.
    const codeEmail = {
      FINGERPRINT_SECRET_ARN: data.fingerprintSecret.secretArn,
      USER_POOL_ID: auth.userPool.userPoolId,
      CODE_EMAIL_FROM: sender.from,
      ...(sender.fromName ? { CODE_EMAIL_FROM_NAME: sender.fromName } : {}),
      ...(sender.region ? { CODE_EMAIL_REGION: sender.region } : {}),
    };
    // Such a function sends as the sending identity alone, and from its address. In SES's sandbox every recipient is an
    // identity of the account too, which SES also authorizes the send against (confirmed on dev:
    // "not authorized to perform ses:SendEmail on resource ...identity/<the recipient>"): there, any
    // of the account's identities, still only from the sender's address.
    const mayEmailCodes = (fn: BackendFunction) =>
      fn.role.addToPrincipalPolicy(
        new PolicyStatement({
          actions: ["ses:SendEmail"],
          resources: [`arn:${partition}:ses:${sender.region ?? region}:${account}:identity/${sender.sandbox ? "*" : sender.identity}`],
          conditions: { StringEquals: { "ses:FromAddress": sender.from } },
        }),
      );

    // Reads the account's partition and its plan (seeding it the first time); registers a device
    // (a transaction of puts and an update), sends a code again (one with a condition check), counts
    // a wrong code (an update) and activates the device (an update and the code's delete); keys
    // codes with the fingerprint secret; asks the user pool for the account's verified email, and
    // forgets the Cognito device a new sign-in on the same installation replaces; emails the code.
    const register = new BackendFunction(this, "Register", {
      ...props,
      handler: "devicesRegister",
      description: "POST /devices/register: registers the installation, within the plan's devices, with an emailed code",
      environment: { ...environment, ...codeEmail },
    });
    data.grant(register.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:ConditionCheckItem");
    data.fingerprintSecret.grantRead(register.role);
    register.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["cognito-idp:AdminGetUser", "cognito-idp:AdminForgetDevice"], resources: [auth.userPool.userPoolArn] }));
    mayEmailCodes(register);
    api.route("POST", "/devices/register", register.function);

    // Reads the account's partition and its plan (seeding it the first time).
    const list = new BackendFunction(this, "List", { ...props, handler: "devicesList", description: "GET /devices: the account's devices and what the plan allows", environment });
    data.grant(list.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem");
    api.route("GET", "/devices", list.function);

    // Reads the account's partition and its plan (seeding it the first time); removes a device (a
    // transaction of two updates and the code's delete), and its lease if it held the session (a
    // delete); has the user pool forget its device.
    const remove = new BackendFunction(this, "Remove", {
      ...props,
      handler: "devicesRemove",
      description: "DELETE /devices/{installationId}: removes a device, within the plan's swaps, and signs it out",
      environment: { ...environment, USER_POOL_ID: auth.userPool.userPoolId },
    });
    data.grant(remove.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem");
    remove.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["cognito-idp:AdminForgetDevice"], resources: [auth.userPool.userPoolArn] }));
    api.route("DELETE", "/devices/{installationId}", remove.function);

    // Reads the account's partition; takes or renews the session (a conditional put); keeps a
    // takeover's code (a transaction of a put and the account's update), counts a wrong one (an
    // update) and moves the session with the right one (a transaction of a put and the code's
    // delete); keys codes with the fingerprint secret; asks the user pool for the account's verified
    // email; emails the code. It never reads a plan, nor forgets a device.
    const lease = new BackendFunction(this, "Lease", {
      ...props,
      handler: "sessionsLease",
      description: "POST /sessions/lease: takes, renews or, with an emailed code, takes over the account's one session",
      environment: { ...environment, ...codeEmail },
    });
    data.grant(lease.role, "dynamodb:Query", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem");
    data.fingerprintSecret.grantRead(lease.role);
    lease.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["cognito-idp:AdminGetUser"], resources: [auth.userPool.userPoolArn] }));
    mayEmailCodes(lease);
    api.route("POST", "/sessions/lease", lease.function);

    // Reads the account's partition; gives the session up (a conditional delete).
    const release = new BackendFunction(this, "Release", { ...props, handler: "sessionsRelease", description: "DELETE /sessions/lease: gives the account's session up, as the app quits", environment });
    data.grant(release.role, "dynamodb:Query", "dynamodb:DeleteItem");
    api.route("DELETE", "/sessions/lease", release.function);
  }
}
