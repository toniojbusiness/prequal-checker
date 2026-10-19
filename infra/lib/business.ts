import { Duration } from "aws-cdk-lib";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { Secret } from "aws-cdk-lib/aws-secretsmanager";
import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Auth } from "./auth.ts";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * The owner's OneProfile Business accounts (docs/api-contract.md, the /admin/business routes): POST,
 * which invites one at a monthly price (Cognito makes the account with a temporary password, which
 * the owner is shown, and no email is sent; Stripe a price of the account's own), and writes the
 * invitation with its record; GET, which lists them; POST .../price, which changes one's price from
 * its next billing period; POST .../end, which ends one's access, at its period's end or at once.
 * Every one refuses any account but the owner's, as its token says (backend/src/lib/roles.ts). Each
 * function is granted only the calls it makes: none may change a user's groups, so none can make an
 * owner, and none but these and the payment functions reads Stripe's secret key.
 */
export class Business extends Construct {
  constructor(scope: Construct, id: string, props: FeatureProps & { api: Api; data: Data; auth: Auth }) {
    super(scope, id);
    const { config, api, data, auth } = props;
    const stripeKey = Secret.fromSecretNameV2(this, "StripeSecretKey", config.stripeSecretKey);
    const environment = { TABLE_NAME: data.table.tableName, USER_POOL_ID: auth.userPool.userPoolId, STRIPE_SECRET_KEY_NAME: config.stripeSecretKey };
    // A few of Stripe's calls in a row (a price made, a subscription moved, the old price archived), each with its own time limit and retries.
    const timeout = Duration.seconds(25);
    // The owner's clicks: a request a second is plenty, and none can spend Stripe's limits.
    const throttle = { rateLimit: 1, burstLimit: 3 };
    const getUser = new PolicyStatement({ actions: ["cognito-idp:AdminGetUser"], resources: [auth.userPool.userPoolArn] });

    // Reads the owner's partition and the account's; makes the account with a temporary password and
    // no email (or reads the one there); makes its Stripe price, archiving an ended invitation's;
    // puts its invitation, its limits and the record of it (a transaction of two puts and an
    // update), and reads Business's plan for its limits.
    const create = new BackendFunction(this, "Create", { ...props, handler: "adminBusinessCreate", description: "POST /admin/business: the owner invites an account to OneProfile Business at a monthly price", environment, timeout });
    data.grant(create.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem");
    create.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["cognito-idp:AdminCreateUser", "cognito-idp:AdminGetUser"], resources: [auth.userPool.userPoolArn] }));
    stripeKey.grantRead(create.role);
    api.route("POST", "/admin/business", create.function, { throttle });

    // Reads the owner's partition, the invitations from GSI1, each account's partition (its
    // subscription and limits) and its plan, and each one's email from the user pool.
    const list = new BackendFunction(this, "List", { ...props, handler: "adminBusinessList", description: "GET /admin/business: the owner's Business accounts", environment: { TABLE_NAME: data.table.tableName, USER_POOL_ID: auth.userPool.userPoolId } });
    data.grant(list.role, "dynamodb:Query", "dynamodb:GetItem");
    data.grantIndexQuery(list.role);
    list.role.addToPrincipalPolicy(getUser);
    api.route("GET", "/admin/business", list.function);

    // Reads the owner's partition and the account's, and its plan for its limits; makes the new
    // Stripe price, moves its subscription to it and archives the old; changes the invitation and
    // records it (a transaction of an update and a put).
    const price = new BackendFunction(this, "Price", { ...props, handler: "adminBusinessPrice", description: "POST /admin/business/{userId}/price: the owner changes a Business account's price from its next billing period", environment, timeout });
    data.grant(price.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem");
    price.role.addToPrincipalPolicy(getUser);
    stripeKey.grantRead(price.role);
    api.route("POST", "/admin/business/{userId}/price", price.function, { throttle });

    // Reads the owner's partition and the account's, and its plan for its limits; ends its Stripe
    // subscription (at once, or at its period's end) and archives its price; ends the invitation
    // and records it (a transaction of an update and a put).
    const end = new BackendFunction(this, "End", { ...props, handler: "adminBusinessEnd", description: "POST /admin/business/{userId}/end: the owner ends a Business account's access, at its period's end or at once", environment, timeout });
    data.grant(end.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem");
    end.role.addToPrincipalPolicy(getUser);
    stripeKey.grantRead(end.role);
    api.route("POST", "/admin/business/{userId}/end", end.function, { throttle });
  }
}
