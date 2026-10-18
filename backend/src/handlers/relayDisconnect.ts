import { route } from "../lib/http.ts";
import { connectionsOf } from "../lib/phones.ts";
import { phoneDeps, type PhoneRouteOptions } from "../lib/phoneRoutes.ts";
import { broadcast } from "../lib/relay.ts";
import type { ConnectEvent } from "./relayConnect.ts";

/**
 * The relay's $disconnect (docs/aws-architecture.md, "The phone companion, as built"): a connection
 * closed, by its side or by API Gateway (idle 10 minutes, or 2 hours on). Its items are deleted, and
 * where its side has no other connection left, the other side of each of its pairs told it went
 * offline. A connection never recorded (refused at $connect) has nothing to do.
 */
export function disconnectHandler(options: PhoneRouteOptions = {}) {
  const { now, phones, relay, log } = phoneDeps(options);
  return route<Omit<ConnectEvent, "queryStringParameters">>(
    async (event) => {
      const table = phones();
      const { connectionId } = event.requestContext;
      const pointer = await table.dropPointer(connectionId);
      if (!pointer) return { statusCode: 200, body: "" };
      const gone = await table.disconnect(pointer.userId, connectionId);
      if (!gone) return { statusCode: 200, body: "" };
      const record = await table.record(pointer.userId, now());
      const pairs = gone.side === "phone" ? record.pairs.filter((p) => p.pairId === gone.pairId) : record.pairs.filter((p) => p.installationId === gone.installationId);
      for (const pair of pairs) {
        const connections = connectionsOf(record, pair);
        // Its side still has a connection (a second tab of the phone app, a computer reconnecting): still online.
        if (connections[gone.side].length) continue;
        await broadcast(relay(), table, pointer.userId, connections[gone.side === "computer" ? "phone" : "computer"], { type: "presence", pairId: pair.pairId, side: gone.side, online: false }, log);
      }
      log.info("relay disconnected", { side: gone.side });
      return { statusCode: 200, body: "" };
    },
    log,
    null,
  );
}

export const handler = disconnectHandler();
