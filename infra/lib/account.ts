import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * The signed-in account: GET /me (docs/api-contract.md). Today it says who the caller is; the
 * account's state, terms, entitlements and the installation's device and session join it, read
 * from the table.
 */
export class Account extends Construct {
  constructor(scope: Construct, id: string, props: FeatureProps & { api: Api; data: Data }) {
    super(scope, id);
    const me = new BackendFunction(this, "Me", { ...props, handler: "me", description: "GET /me: the signed-in caller" });
    props.api.route("GET", "/me", me.function);
  }
}
