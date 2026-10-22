import type { WebSocketStage } from "aws-cdk-lib/aws-apigatewayv2";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Auth } from "./auth.ts";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * Devices and the session (Phase 5, docs/api-contract.md): POST /devices/register, which takes one
 * of the plan's devices for this sign-in; GET /devices; DELETE /devices/{installationId}, which
 * removes one within the plan's swaps and has Cognito forget it; and POST and DELETE
 * /sessions/lease, the account's one session at a time, which another of its computers may take
 * over. Each function is granted only the calls it makes: on the table and the user pool, and a
 * removal's, and a registration's, on the phone relay's connections (`relay`, phones.ts), as each
 * cuts a removed computer off from its phones.
 */
export class Devices extends Construct {
  constructor(scope: Construct, id: string, props: FeatureProps & { api: Api; data: Data; auth: Auth; relay: WebSocketStage }) {
    super(scope, id);
    const { api, data, auth, relay } = props;
    const environment = { TABLE_NAME: data.table.tableName };

    // Reads the account's partition and its plan (seeding it the first time); keys the computer
    // with the fingerprint secret; registers a device (a transaction of a put and updates, the
    // device it replaces on the same computer among them), binds one to a new sign-in (an update),
    // and forgets the Cognito device of the sign-in that new one replaces. A device it replaces, or
    // tidies away (a transaction of updates), is signed out as a removal is: its Cognito device
    // forgotten, its lease released (a delete) and its phones' pairs undone, as Remove's below.
    const register = new BackendFunction(this, "Register", {
      ...props,
      handler: "devicesRegister",
      description: "POST /devices/register: registers the installation, within the plan's devices",
      environment: { ...environment, USER_POOL_ID: auth.userPool.userPoolId, RELAY_ENDPOINT: relay.callbackUrl, FINGERPRINT_SECRET_ARN: data.fingerprintSecret.secretArn },
    });
    data.grant(register.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem");
    data.fingerprintSecret.grantRead(register.role);
    register.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["cognito-idp:AdminForgetDevice"], resources: [auth.userPool.userPoolArn] }));
    relay.grantManagementApiAccess(register.role);
    api.route("POST", "/devices/register", register.function);

    // Reads the account's partition and its plan (seeding it the first time).
    const list = new BackendFunction(this, "List", { ...props, handler: "devicesList", description: "GET /devices: the account's devices and what the plan allows", environment });
    data.grant(list.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem");
    api.route("GET", "/devices", list.function);

    // Reads the account's partition and its plan (seeding it the first time); removes a device (a
    // transaction of two updates), and its lease if it held the session (a delete); has the user
    // pool forget its device; and undoes its phones' pairs (deletes), telling them and closing its
    // connections to the relay.
    const remove = new BackendFunction(this, "Remove", {
      ...props,
      handler: "devicesRemove",
      description: "DELETE /devices/{installationId}: removes a device, within the plan's swaps, and signs it out",
      environment: { ...environment, USER_POOL_ID: auth.userPool.userPoolId, RELAY_ENDPOINT: relay.callbackUrl },
    });
    data.grant(remove.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem");
    remove.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["cognito-idp:AdminForgetDevice"], resources: [auth.userPool.userPoolArn] }));
    relay.grantManagementApiAccess(remove.role);
    api.route("DELETE", "/devices/{installationId}", remove.function);

    // Reads the account's partition; takes, renews or takes over the session (a conditional put).
    // It never reads a plan, nor forgets a device.
    const lease = new BackendFunction(this, "Lease", {
      ...props,
      handler: "sessionsLease",
      description: "POST /sessions/lease: takes, renews or takes over the account's one session",
      environment,
    });
    data.grant(lease.role, "dynamodb:Query", "dynamodb:PutItem");
    api.route("POST", "/sessions/lease", lease.function);

    // Reads the account's partition; gives the session up (a conditional delete).
    const release = new BackendFunction(this, "Release", { ...props, handler: "sessionsRelease", description: "DELETE /sessions/lease: gives the account's session up, as the app quits", environment });
    data.grant(release.role, "dynamodb:Query", "dynamodb:DeleteItem");
    api.route("DELETE", "/sessions/lease", release.function);
  }
}
