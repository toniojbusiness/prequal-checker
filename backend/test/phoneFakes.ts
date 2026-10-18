import { type ConnectionItem, expired, type PairItem, type PairingItem, phoneRecordOf, type Phones, type TicketItem } from "../src/lib/phones.ts";
import type { Frame, Relay } from "../src/lib/relay.ts";

/**
 * The phone companion's items in memory, as tablePhones keeps them, for the handlers' tests: each
 * write checks the conditions tablePhones gives DynamoDB.
 */
export function memoryPhones() {
  const partitions = new Map<string, Map<string, Record<string, unknown>>>();
  const tickets = new Map<string, TicketItem>();
  const pointers = new Map<string, { userId: string; connectionId: string }>();
  const of = (userId: string) => {
    let items = partitions.get(userId);
    if (!items) partitions.set(userId, (items = new Map()));
    return items;
  };
  const phones: Phones = {
    async record(userId, now) {
      return structuredClone(phoneRecordOf([...of(userId).entries()].map(([SK, item]) => ({ SK, ...item })), now));
    },
    async offer(userId, pairing) {
      of(userId).set("PAIRING", structuredClone(pairing) as unknown as Record<string, unknown>);
    },
    async answer(userId, pairId, phone, now) {
      const offer = of(userId).get("PAIRING") as PairingItem | undefined;
      if (!offer || offer.pairId !== pairId || offer.phone || expired(offer.expiresAt, now)) return "conflict";
      offer.phone = structuredClone(phone);
      return "written";
    },
    async cancel(userId, pairId) {
      if ((of(userId).get("PAIRING") as PairingItem | undefined)?.pairId === pairId) of(userId).delete("PAIRING");
    },
    async pair(userId, pair, replaced) {
      const items = of(userId);
      const offer = items.get("PAIRING") as PairingItem | undefined;
      if (!offer || offer.pairId !== pair.pairId || !offer.phone || items.has(`PAIR#${pair.pairId}`)) return "conflict";
      items.delete("PAIRING");
      for (const id of replaced) items.delete(`PAIR#${id}`);
      items.set(`PAIR#${pair.pairId}`, structuredClone(pair) as unknown as Record<string, unknown>);
      return "written";
    },
    async unpair(userId, pairId) {
      const found = of(userId).get(`PAIR#${pairId}`) as PairItem | undefined;
      of(userId).delete(`PAIR#${pairId}`);
      return found ?? null;
    },
    async ticket(hash, ticket) {
      if (tickets.has(hash)) throw new Error("ConditionalCheckFailedException");
      tickets.set(hash, structuredClone(ticket));
    },
    async takeTicket(hash, now) {
      const ticket = tickets.get(hash);
      if (!ticket || expired(ticket.expiresAt, now)) return null;
      tickets.delete(hash);
      return ticket;
    },
    async connect(userId, connection) {
      of(userId).set(`CONN#${connection.connectionId}`, structuredClone(connection) as unknown as Record<string, unknown>);
      pointers.set(connection.connectionId, { userId, connectionId: connection.connectionId });
    },
    async dropPointer(connectionId) {
      const found = pointers.get(connectionId) ?? null;
      pointers.delete(connectionId);
      return found;
    },
    async disconnect(userId, connectionId) {
      const found = of(userId).get(`CONN#${connectionId}`) as ConnectionItem | undefined;
      of(userId).delete(`CONN#${connectionId}`);
      return found ?? null;
    },
    async count(userId, scope, { index, max, expiresAt }) {
      const key = `LIMIT#${scope}#${index}`;
      const count = Number(of(userId).get(key)?.count ?? 0);
      if (count >= max) return false;
      of(userId).set(key, { count: count + 1, expiresAt });
      return true;
    },
  };
  return { phones, partitions, tickets, pointers, items: (userId: string) => of(userId) };
}

/** The relay in memory: each open connection's frames, in order. A test closes one to have it answer "gone". */
export function memoryRelay() {
  const frames = new Map<string, Frame[]>();
  const closed = new Set<string>();
  const relay: Relay = {
    async post(connectionId, frame) {
      if (closed.has(connectionId)) return "gone";
      frames.set(connectionId, [...(frames.get(connectionId) ?? []), structuredClone(frame)]);
      return "sent";
    },
    async close(connectionId) {
      closed.add(connectionId);
    },
  };
  return { relay, frames: (connectionId: string) => frames.get(connectionId) ?? [], closed };
}
