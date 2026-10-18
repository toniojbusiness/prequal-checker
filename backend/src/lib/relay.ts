import { ApiGatewayManagementApiClient, DeleteConnectionCommand, GoneException, PostToConnectionCommand } from "@aws-sdk/client-apigatewaymanagementapi";
import type { ConnectionItem, Phones } from "./phones.ts";
import type { Log } from "./log.ts";

/**
 * The relay's side of the phone companion (docs/aws-architecture.md, "The phone companion, as
 * built"): what goes down a computer's or a phone's live connection to the relay (the WebSocket API),
 * as one JSON frame. A computer and its phones only listen there: what each says to the other comes
 * by an HTTPS route (POST /phone/relay/send, POST /phone/app/send), sealed end to end, and goes on
 * down the other's connections at once, never kept. The frames:
 *
 *   {"type":"box","pairId":...,"box":...}         a sealed message from the other side of the pair
 *   {"type":"presence","pairId":...,"side":...,"online":...}   the other side connected, or went
 *   {"type":"unpaired","pairId":...}               the pair was undone, from the other side
 *   {"type":"ended","reason":"account_deleted"}    the account was deleted: its connections close next
 */

export type Frame =
  | { type: "box"; pairId: string; box: string }
  | { type: "presence"; pairId: string; side: "computer" | "phone"; online: boolean }
  | { type: "unpaired"; pairId: string }
  | { type: "ended"; reason: "account_deleted" };

/** The relay's connections, as the functions post to them. */
export interface Relay {
  /** Posts `frame` down the connection: "gone" where it closed meanwhile. */
  post(connectionId: string, frame: Frame): Promise<"sent" | "gone">;
  /** Closes the connection, where it is still open. */
  close(connectionId: string): Promise<void>;
}

/** The relay at `endpoint` (the WebSocket API's stage, https://<api>.execute-api.<region>.amazonaws.com/<stage>), through `client`. */
export function apiRelay(endpoint: string, client = new ApiGatewayManagementApiClient({ endpoint })): Relay {
  const gone = (err: unknown) => err instanceof GoneException || (err as { name?: string }).name === "GoneException" || (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 410;
  return {
    async post(connectionId, frame) {
      try {
        await client.send(new PostToConnectionCommand({ ConnectionId: connectionId, Data: new TextEncoder().encode(JSON.stringify(frame)) }));
        return "sent";
      } catch (err) {
        if (gone(err)) return "gone";
        throw err;
      }
    },
    async close(connectionId) {
      try {
        await client.send(new DeleteConnectionCommand({ ConnectionId: connectionId }));
      } catch (err) {
        if (!gone(err)) throw err;
      }
    },
  };
}

let fromEnvironment: Relay | undefined;

/** The relay the infrastructure names (RELAY_ENDPOINT), made at the first request. */
export function relayFromEnvironment(env: NodeJS.ProcessEnv = process.env): Relay {
  if (fromEnvironment) return fromEnvironment;
  if (!env.RELAY_ENDPOINT) throw new Error("RELAY_ENDPOINT isn't set: the infrastructure gives it to the functions that post to the relay");
  fromEnvironment = apiRelay(env.RELAY_ENDPOINT);
  return fromEnvironment;
}

/** The relay's own address, which a ticket connects to (RELAY_URL, wss://...): the infrastructure gives it to the ticket routes. */
export function relayUrl(env: NodeJS.ProcessEnv = process.env): string {
  if (!env.RELAY_URL) throw new Error("RELAY_URL isn't set: the infrastructure gives it to the ticket routes");
  return env.RELAY_URL;
}

/**
 * Posts `frame` down each of `connections` (of the account `userId`): how many it reached. One that
 * closed meanwhile (its $disconnect not seen yet) is forgotten; one that fails otherwise is logged,
 * as the others still get it.
 */
export async function broadcast(relay: Relay, phones: Pick<Phones, "disconnect" | "dropPointer">, userId: string, connections: readonly ConnectionItem[], frame: Frame, log: Log): Promise<number> {
  const sent = await Promise.all(
    connections.map(async ({ connectionId }) => {
      try {
        if ((await relay.post(connectionId, frame)) === "sent") return 1;
        await Promise.all([phones.disconnect(userId, connectionId), phones.dropPointer(connectionId)]);
      } catch (err) {
        log.error("relay post failed", { error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
      }
      return 0;
    }),
  );
  return sent.reduce<number>((n, one) => n + one, 0);
}
