import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { deviceOf } from "../lib/devices.ts";
import { route, timestamp } from "../lib/http.ts";
import { type ConnectionItem, CONNECTION_SECONDS, connectionsOf, expiry, TICKET, ticketHash } from "../lib/phones.ts";
import { phoneDeps, type PhoneRouteOptions } from "../lib/phoneRoutes.ts";
import { broadcast } from "../lib/relay.ts";

/** The relay's $connect event, as API Gateway's WebSocket API sends it: its connection, and the address's query. */
export interface ConnectEvent {
  requestContext: { requestId: string; routeKey: string; connectionId: string };
  queryStringParameters?: Record<string, string | undefined> | null;
  headers?: Record<string, string | undefined>;
}

/**
 * The relay's $connect (docs/aws-architecture.md, "The phone companion, as built"): a computer or a
 * phone connecting to the WebSocket API with the ticket it was given (POST /phone/relay/ticket, POST
 * /phone/app/ticket), which is taken once, within its TICKET_SECONDS. The connection is recorded
 * (its CONN# item, and its pointer, for $disconnect), and the other side of each of its pairs told
 * it is online. Any other connection is refused (401), and API Gateway closes it: so is one whose
 * account was deleted, or whose computer was removed, since its ticket was given.
 */
export function connectHandler(accounts: () => Accounts, options: PhoneRouteOptions = {}) {
  const { now, phones, relay, log } = phoneDeps(options);
  const refused = { statusCode: 401, body: "" };
  return route<ConnectEvent>(
    async (event) => {
      const token = event.queryStringParameters?.ticket;
      if (!token || !TICKET.test(token)) return refused;
      const at = now();
      const table = phones();
      const ticket = await table.takeTicket(ticketHash(token), at);
      if (!ticket) return refused;
      const account = await accounts().record(ticket.userId);
      if (!account.account || account.account.deletedAt) return refused;
      if (ticket.side === "computer" && deviceOf(account, ticket.installationId ?? null)?.status !== "ACTIVE") return refused;
      const record = await table.record(ticket.userId, at);
      const pairs = ticket.side === "phone" ? record.pairs.filter((p) => p.pairId === ticket.pairId) : record.pairs.filter((p) => p.installationId === ticket.installationId);
      // A phone's pair undone since its ticket was given.
      if (ticket.side === "phone" && !pairs.length) return refused;
      const connection: ConnectionItem = {
        connectionId: event.requestContext.connectionId,
        side: ticket.side,
        ...(ticket.side === "computer" ? { installationId: ticket.installationId } : { pairId: ticket.pairId }),
        connectedAt: timestamp(at),
        expiresAt: expiry(at, CONNECTION_SECONDS),
      };
      await table.connect(ticket.userId, connection);
      // Read again once this one is recorded: a computer and its phone connecting at once each see the other in one read or the other.
      const current = await table.record(ticket.userId, at);
      for (const pair of pairs) {
        const others = connectionsOf(current, pair)[ticket.side === "computer" ? "phone" : "computer"];
        await broadcast(relay(), table, ticket.userId, others, { type: "presence", pairId: pair.pairId, side: ticket.side, online: true }, log);
      }
      log.info("relay connected", { side: ticket.side });
      return { statusCode: 200, body: "" };
    },
    log,
    null,
  );
}

export const handler = connectHandler(accountsFromEnvironment);
