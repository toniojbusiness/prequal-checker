import { Stack } from "aws-cdk-lib";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Auth } from "./auth.ts";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * The owner's testers (docs/api-contract.md, the /admin/testers routes): POST, which invites a
 * tester (Cognito makes the account and emails its temporary password) and writes the grant with
 * its record; GET, which lists them; DELETE, which cancels one. Every one refuses any account but the
 * owner's, as its token says (backend/src/lib/roles.ts). Each function is granted only the calls it
 * makes: none may change a user's groups, so none can make an owner. Where the device codes' SES is
 * in its sandbox, the invite also starts the verification of the tester's address there.
 */
export class Admin extends Construct {
  constructor(scope: Construct, id: string, props: FeatureProps & { api: Api; data: Data; auth: Auth }) {
    super(scope, id);
    const { api, data, auth, config } = props;
    const environment = { TABLE_NAME: data.table.tableName, USER_POOL_ID: auth.userPool.userPoolId };
    // The device codes' SES, where it is in its sandbox (dev): a tester's address must be verified
    // there before a code reaches it (backend/src/lib/recipients.ts).
    const sandbox = config.deviceCodes?.sandbox ? config.deviceCodes : null;

    // Reads the owner's partition; makes the tester's account (or reads it, and invites it again);
    // puts its grant and the record of it (a transaction of two puts). In SES's sandbox, asks
    // whether it still is and whether the tester's address is verified, and if not, starts its
    // verification (SES emails the address a link): it can make an email identity, and send none.
    const create = new BackendFunction(this, "Create", {
      ...props,
      handler: "adminTestersCreate",
      description: "POST /admin/testers: the owner invites a tester",
      environment: { ...environment, ...(sandbox ? { CODE_EMAIL_SANDBOX: "true", ...(sandbox.region ? { CODE_EMAIL_REGION: sandbox.region } : {}) } : {}) },
    });
    data.grant(create.role, "dynamodb:Query", "dynamodb:PutItem");
    create.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["cognito-idp:AdminCreateUser", "cognito-idp:AdminGetUser"], resources: [auth.userPool.userPoolArn] }));
    if (sandbox) {
      const { partition, region, account } = Stack.of(this);
      // Neither GetAccount nor (SES's v1) VerifyEmailIdentity has a resource of its own: IAM allows
      // them on "*" alone (dev refused VerifyEmailIdentity on identity/*). The second makes an email
      // address's identity and nothing else (a domain's is another call), and sends only SES's link.
      // Reading an identity is any address's, as a tester's may be any.
      create.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["ses:GetAccount", "ses:VerifyEmailIdentity"], resources: ["*"] }));
      create.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["ses:GetEmailIdentity"], resources: [`arn:${partition}:ses:${sandbox.region ?? region}:${account}:identity/*`] }));
    }
    api.route("POST", "/admin/testers", create.function);

    // Reads the owner's partition and the testers from GSI1, and each one's email from the user pool.
    const list = new BackendFunction(this, "List", { ...props, handler: "adminTestersList", description: "GET /admin/testers: the owner's testers", environment });
    data.grant(list.role, "dynamodb:Query");
    data.grantIndexQuery(list.role);
    list.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["cognito-idp:AdminGetUser"], resources: [auth.userPool.userPoolArn] }));
    api.route("GET", "/admin/testers", list.function);

    // Reads the owner's partition and the tester's; cancels its grant and records it (a transaction of an update and a put).
    const cancel = new BackendFunction(this, "Cancel", { ...props, handler: "adminTestersCancel", description: "DELETE /admin/testers/{userId}: the owner cancels a tester", environment });
    data.grant(cancel.role, "dynamodb:Query", "dynamodb:PutItem", "dynamodb:UpdateItem");
    cancel.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["cognito-idp:AdminGetUser"], resources: [auth.userPool.userPoolArn] }));
    api.route("DELETE", "/admin/testers/{userId}", cancel.function);
  }
}
