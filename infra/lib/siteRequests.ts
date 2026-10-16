import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Auth } from "./auth.ts";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * The sites customers ask for (docs/api-contract.md, POST /site-requests and the /admin/site-requests
 * routes): any account that may use the app suggests one, a few a day; the owner lists them by
 * domain and marks where each stands. The owner's routes refuse any account but the owner's, as its
 * token says (backend/src/lib/roles.ts).
 */
export class SiteRequests extends Construct {
  constructor(scope: Construct, id: string, props: FeatureProps & { api: Api; data: Data; auth: Auth }) {
    super(scope, id);
    const { api, data, auth } = props;
    const environment = { TABLE_NAME: data.table.tableName };

    // Reads the account's partition and its request of the domain; puts the request, counts its
    // domain and sets the account's day of requests (a transaction of a put and two updates).
    const create = new BackendFunction(this, "Create", { ...props, handler: "siteRequestsCreate", description: "POST /site-requests: an account suggests a site to add", environment });
    data.grant(create.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem");
    // A few a day an account, which the table holds to: this keeps a flood from many at once off it.
    api.route("POST", "/site-requests", create.function, { throttle: { rateLimit: 2, burstLimit: 5 } });

    // Reads the owner's partition and the requests' own, and the user pool's accounts for their emails.
    const list = new BackendFunction(this, "List", { ...props, handler: "adminSiteRequestsList", description: "GET /admin/site-requests: the sites customers asked for, by domain", environment: { ...environment, USER_POOL_ID: auth.userPool.userPoolId } });
    data.grant(list.role, "dynamodb:Query");
    list.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["cognito-idp:ListUsers"], resources: [auth.userPool.userPoolArn] }));
    api.route("GET", "/admin/site-requests", list.function);

    // Reads the owner's partition; sets a domain's status.
    const status = new BackendFunction(this, "Status", { ...props, handler: "adminSiteRequestsStatus", description: "POST /admin/site-requests/{domain}: the owner sets where a requested site stands", environment });
    data.grant(status.role, "dynamodb:Query", "dynamodb:UpdateItem");
    api.route("POST", "/admin/site-requests/{domain}", status.function);
  }
}
