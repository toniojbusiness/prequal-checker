import { RemovalPolicy } from "aws-cdk-lib";
import { AccessLogFormat } from "aws-cdk-lib/aws-apigateway";
import { LogGroupLogDestination, WebSocketApi, WebSocketStage } from "aws-cdk-lib/aws-apigatewayv2";
import { WebSocketLambdaIntegration, WebSocketMockIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { LogGroup } from "aws-cdk-lib/aws-logs";
import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * The phone companion (docs/aws-architecture.md, "The phone companion, as built"; docs/api-contract.md,
 * the /phone routes): a phone signed in with the phone app pairs with one of the account's
 * computers, then each tells the other what the computer runs and what the phone asks, sealed end
 * to end with keys the backend never has.
 *
 * The relay is a WebSocket API that a computer and its phones listen on: each connects with a
 * one-time ticket a route gave it ($connect takes it), and the backend posts down a connection the
 * messages the other side sent it by HTTPS (POST /phone/relay/send, POST /phone/app/send), never
 * keeping them, and whether the other side is connected. Its one other route answers a keepalive
 * (`{"action":"ping"}`) with nothing, and calls no function: API Gateway closes a connection idle
 * for 10 minutes. The computer's routes (/phone/pairing, /phone/pairs, /phone/relay) take the
 * desktop app's token, from one of the account's computers; the phone's (/phone/app) the phone
 * app's alone. Each function may make only its own calls on the table, and only those that post
 * to the relay may post to its connections.
 */
export class Phones extends Construct {
  readonly relay: WebSocketApi;
  readonly stage: WebSocketStage;

  constructor(scope: Construct, id: string, props: FeatureProps & { api: Api; data: Data }) {
    super(scope, id);
    const { config, prefix, api, data } = props;

    this.relay = new WebSocketApi(this, "Relay", { apiName: `${prefix}-relay`, description: `Prequal Checker phone relay (${config.name})`, routeSelectionExpression: "$request.body.action" });
    const accessLogs = new LogGroup(this, "RelayAccessLogs", { logGroupName: `/aws/apigateway/${prefix}-relay`, retention: config.logRetention, removalPolicy: RemovalPolicy.DESTROY });
    this.stage = new WebSocketStage(this, "RelayStage", {
      webSocketApi: this.relay,
      stageName: "live",
      autoDeploy: true,
      // Its connections and keepalives: a computer or phone connects once and stays; a burst is a script's.
      throttle: { rateLimit: config.throttle.rateLimit, burstLimit: config.throttle.burstLimit },
      accessLogSettings: {
        destination: new LogGroupLogDestination(accessLogs),
        format: AccessLogFormat.custom(
          JSON.stringify({
            requestId: "$context.requestId",
            time: "$context.requestTime",
            route: "$context.routeKey",
            eventType: "$context.eventType",
            status: "$context.status",
            connectionId: "$context.connectionId",
            sourceIp: "$context.identity.sourceIp",
            userAgent: "$context.identity.userAgent",
            integrationStatus: "$context.integration.status",
          }),
        ),
      },
    });

    const environment = { TABLE_NAME: data.table.tableName, RELAY_ENDPOINT: this.stage.callbackUrl, RELAY_URL: this.stage.url };
    /** A function of the phone companion, granted `actions` on the table, and the relay's connections where it posts to them. */
    const fn = (name: string, handler: string, description: string, actions: `dynamodb:${string}`[], posts: boolean) => {
      const made = new BackendFunction(this, name, { ...props, handler, description, environment });
      data.grant(made.role, ...actions);
      if (posts) this.stage.grantManagementApiAccess(made.role);
      return made.function;
    };

    // The relay itself: a ticket taken (a conditional delete) and the connection recorded (a
    // transaction of two puts), the other side told; a connection gone deleted, the other side told.
    const connect = fn("RelayConnect", "relayConnect", "The phone relay's $connect: a ticket taken, the connection recorded", ["dynamodb:DeleteItem", "dynamodb:PutItem", "dynamodb:Query"], true);
    const disconnect = fn("RelayDisconnect", "relayDisconnect", "The phone relay's $disconnect: the connection forgotten", ["dynamodb:DeleteItem", "dynamodb:Query"], true);
    this.relay.addRoute("$connect", { integration: new WebSocketLambdaIntegration("Connect", connect) });
    this.relay.addRoute("$disconnect", { integration: new WebSocketLambdaIntegration("Disconnect", disconnect) });
    this.relay.addRoute("ping", { integration: new WebSocketMockIntegration("Ping") });

    // The computer's: each reads the account's partition (its checks) and its phone partition.
    // The offer is a put, its rate a counted update; the pair a transaction of deletes and a put.
    api.route("POST", "/phone/pairing", fn("PairingStart", "phonePairingStart", "POST /phone/pairing: a computer's offer to pair a phone", ["dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], false));
    api.route("GET", "/phone/pairing", fn("PairingGet", "phonePairingGet", "GET /phone/pairing: the computer's offer, and the phone's answer to it", ["dynamodb:Query"], false));
    api.route("DELETE", "/phone/pairing", fn("PairingCancel", "phonePairingCancel", "DELETE /phone/pairing: the computer's offer withdrawn", ["dynamodb:DeleteItem", "dynamodb:Query"], false));
    api.route("POST", "/phone/pairs", fn("PairsCreate", "phonePairsCreate", "POST /phone/pairs: a phone paired with the computer", ["dynamodb:DeleteItem", "dynamodb:PutItem", "dynamodb:Query"], true));
    api.route("GET", "/phone/pairs", fn("PairsList", "phonePairsList", "GET /phone/pairs: the computer's paired phones", ["dynamodb:Query"], false));
    api.route("DELETE", "/phone/pairs/{pairId}", fn("PairsRemove", "phonePairsRemove", "DELETE /phone/pairs/{pairId}: a phone unpaired, from the computer", ["dynamodb:DeleteItem", "dynamodb:Query"], true));
    api.route("POST", "/phone/relay/ticket", fn("RelayTicket", "relayTicket", "POST /phone/relay/ticket: a ticket the computer connects to the relay with", ["dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], false));
    api.route("POST", "/phone/relay/send", fn("RelaySend", "relaySend", "POST /phone/relay/send: a sealed message to the computer's paired phone", ["dynamodb:DeleteItem", "dynamodb:Query", "dynamodb:UpdateItem"], true));

    // The phone app's, behind its own client's authorizer.
    api.route("GET", "/phone/app/pairing", fn("AppPairingGet", "phoneAppPairingGet", "GET /phone/app/pairing: the account's offer to pair, for the phone", ["dynamodb:Query", "dynamodb:UpdateItem"], false), { phone: true });
    api.route("POST", "/phone/app/pairing", fn("AppPairingAnswer", "phoneAppPairingAnswer", "POST /phone/app/pairing: the phone's answer to the offer", ["dynamodb:Query", "dynamodb:UpdateItem"], false), { phone: true });
    api.route("DELETE", "/phone/app/pair", fn("AppUnpair", "phoneAppUnpair", "DELETE /phone/app/pair: the phone unpaired, from the phone", ["dynamodb:DeleteItem", "dynamodb:Query"], true), { phone: true });
    api.route("POST", "/phone/app/ticket", fn("AppTicket", "phoneAppTicket", "POST /phone/app/ticket: the phone's pair, and a ticket it connects to the relay with", ["dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], false), { phone: true });
    api.route("POST", "/phone/app/send", fn("AppSend", "phoneAppSend", "POST /phone/app/send: a sealed message to the phone's computer", ["dynamodb:DeleteItem", "dynamodb:Query", "dynamodb:UpdateItem"], true), { phone: true });
  }

  /** The relay's address, which tickets connect to: wss://... */
  get url(): string {
    return this.stage.url;
  }
}
