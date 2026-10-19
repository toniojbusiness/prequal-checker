import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Auth } from "./auth.ts";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * The owner's testers (docs/api-contract.md, the /admin/testers routes): POST, which invites a
 * tester (Cognito makes the account with a temporary password, which the owner is shown, and no
 * email is sent) and writes the grant with its limits and its record; GET, which lists them;
 * DELETE, which cancels one. And any account's limits on people and computers
 * (POST /admin/accounts/{userId}/limits, docs/profile-limits.md). Every one refuses any account but
 * the owner's, as its token says (backend/src/lib/roles.ts). Each function is granted only the
 * calls it makes: none may change a user's groups, so none can make an owner.
 */
export class Admin extends Construct {
  constructor(scope: Construct, id: string, props: FeatureProps & { api: Api; data: Data; auth: Auth }) {
    super(scope, id);
    const { api, data, auth } = props;
    const environment = { TABLE_NAME: data.table.tableName, USER_POOL_ID: auth.userPool.userPoolId };

    // Reads the owner's partition; makes the tester's account with a temporary password and no
    // email (or reads the one there); puts its grant, its limits and the record of it (a
    // transaction of two puts and an update), and reads the tester's partition for its limits. It
    // may set no password: a new temporary one is the operator's (the admin script).
    const create = new BackendFunction(this, "Create", { ...props, handler: "adminTestersCreate", description: "POST /admin/testers: the owner invites a tester", environment });
    data.grant(create.role, "dynamodb:Query", "dynamodb:PutItem", "dynamodb:UpdateItem");
    create.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["cognito-idp:AdminCreateUser", "cognito-idp:AdminGetUser"], resources: [auth.userPool.userPoolArn] }));
    api.route("POST", "/admin/testers", create.function);

    // Reads the owner's partition and the testers from GSI1, each one's partition and plan for its
    // limits, and each one's email from the user pool.
    const list = new BackendFunction(this, "List", { ...props, handler: "adminTestersList", description: "GET /admin/testers: the owner's testers", environment });
    data.grant(list.role, "dynamodb:Query", "dynamodb:GetItem");
    data.grantIndexQuery(list.role);
    list.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["cognito-idp:AdminGetUser"], resources: [auth.userPool.userPoolArn] }));
    api.route("GET", "/admin/testers", list.function);

    // Reads the owner's partition and the tester's, and its plan for its limits; cancels its grant
    // and records it (a transaction of an update and a put). And any account's limits, in the same
    // function as the stack's resources are few: finds the account in the user pool, sets its
    // limits and records it (a transaction of an update and a put), and reads its partition and
    // plan for the answer.
    const cancel = new BackendFunction(this, "Cancel", { ...props, handler: "adminTestersCancel", description: "DELETE /admin/testers/{userId}: the owner cancels a tester; POST /admin/accounts/{userId}/limits: an account's people and computers", environment });
    data.grant(cancel.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem");
    cancel.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["cognito-idp:AdminGetUser"], resources: [auth.userPool.userPoolArn] }));
    api.route("DELETE", "/admin/testers/{userId}", cancel.function);
    api.route("POST", "/admin/accounts/{userId}/limits", cancel.function);
  }
}
