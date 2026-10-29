import { Duration } from "aws-cdk-lib";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { Secret } from "aws-cdk-lib/aws-secretsmanager";
import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Auth } from "./auth.ts";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * The owner's Admin dashboard (docs/api-contract.md, GET /admin/overview, GET /admin/customers and
 * GET /admin/runs): every account with its plan, state and computers, how many of each, the new
 * ones a day, the monthly recurring revenue, the runs the backend records, and how customers' runs'
 * sites went (GET /admin/runs?view=sites). Each reads the whole table (a scan, alone of the
 * functions; the sites' view a query); the overview and customers the user pool's listing and its
 * owners' group, and the overview Stripe's subscriptions too. Every one
 * refuses any account but the owner's, as its token says (backend/src/lib/roles.ts), and none
 * writes anything.
 */
export class Dashboard extends Construct {
  constructor(scope: Construct, id: string, props: FeatureProps & { api: Api; data: Data; auth: Auth }) {
    super(scope, id);
    const { config, api, data, auth } = props;
    const environment = { TABLE_NAME: data.table.tableName, USER_POOL_ID: auth.userPool.userPoolId };
    // The whole table read in parts at once, and the user pool listed a page of 60 at a time.
    const reading = { timeout: Duration.seconds(25), memorySize: 512 };
    const listUsers = new PolicyStatement({ actions: ["cognito-idp:ListUsers", "cognito-idp:ListUsersInGroup"], resources: [auth.userPool.userPoolArn] });

    // Reads the owner's partition and the whole table, the user pool's accounts and its owners, and Stripe's subscriptions.
    const overview = new BackendFunction(this, "Overview", { ...props, handler: "adminOverview", description: "GET /admin/overview: the owner's figures of accounts and revenue", environment: { ...environment, STRIPE_SECRET_KEY_NAME: config.stripeSecretKey }, ...reading });
    data.grant(overview.role, "dynamodb:Query", "dynamodb:Scan");
    overview.role.addToPrincipalPolicy(listUsers);
    Secret.fromSecretNameV2(this, "StripeSecretKey", config.stripeSecretKey).grantRead(overview.role);
    api.route("GET", "/admin/overview", overview.function);

    // Reads the owner's partition and the whole table, the user pool's accounts and its owners.
    const customers = new BackendFunction(this, "Customers", { ...props, handler: "adminCustomers", description: "GET /admin/customers: every account, its plan, state and computers", environment, ...reading });
    data.grant(customers.role, "dynamodb:Query", "dynamodb:Scan");
    customers.role.addToPrincipalPolicy(listUsers);
    api.route("GET", "/admin/customers", customers.function);

    // Reads the owner's partition and the whole table: Run's run records and the trial's sign-ups.
    // And with ?view=sites, the Site problems panel: the site outcomes' days (a query of their partition).
    const runs = new BackendFunction(this, "Runs", { ...props, handler: "adminRuns", description: "GET /admin/runs: the runs the backend records, a day at a time; ?view=sites, how their sites went", environment: { TABLE_NAME: data.table.tableName }, ...reading });
    data.grant(runs.role, "dynamodb:Query", "dynamodb:Scan");
    api.route("GET", "/admin/runs", runs.function);
  }
}
