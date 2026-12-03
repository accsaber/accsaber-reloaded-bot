import { createPublicKey, verify, type KeyObject } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { applicationId } from "../api/application.js";
import { apiDelete, apiGet, apiPost } from "../api/client.js";
import { WEBHOOK_PORT, WEBHOOK_URL } from "../env.js";

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const MAX_CLOCK_SKEW_SECONDS = 300;
const MAX_BODY_BYTES = 1_000_000;
const SUBSCRIBE_RETRY_MS = 60_000;

export type WebhookHandlers = Record<string, (data: unknown) => Promise<void>>;

interface Subscription {
  id: string;
  url: string;
  events: string[];
}

const seenDeliveries = new Map<string, number>();

function signed(req: IncomingMessage, body: string, key: KeyObject): boolean {
  const timestamp = String(req.headers["x-accsaber-timestamp"] ?? "");
  const signature = String(req.headers["x-accsaber-signature"] ?? "");
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!/^[0-9a-f]{128}$/i.test(signature) || !(age <= MAX_CLOCK_SKEW_SECONDS)) {
    return false;
  }
  return verify(null, Buffer.from(`${timestamp}.${WEBHOOK_URL}.${body}`), key, Buffer.from(signature, "hex"));
}

function firstSeen(deliveryId: string): boolean {
  const now = Date.now();
  for (const [id, expires] of seenDeliveries) {
    if (expires > now) break;
    seenDeliveries.delete(id);
  }
  if (typeof deliveryId !== "string" || seenDeliveries.has(deliveryId)) return false;
  seenDeliveries.set(deliveryId, now + 2 * MAX_CLOCK_SKEW_SECONDS * 1000);
  return true;
}

function receive(req: IncomingMessage, res: ServerResponse, key: KeyObject, handlers: WebhookHandlers): void {
  const chunks: Buffer[] = [];
  let size = 0;
  req.on("data", (chunk: Buffer) => {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) req.destroy();
    else chunks.push(chunk);
  });
  req.on("end", () => {
    const body = Buffer.concat(chunks).toString("utf8");
    const event = String(req.headers["x-accsaber-event"] ?? "");
    if (req.method !== "POST" || !signed(req, body, key)) {
      if (event) console.warn(`[Webhooks] Refused a ${event} delivery, its signature or timestamp is wrong`);
      res.writeHead(401).end();
      return;
    }
    res.writeHead(204).end();
    const handler = Object.hasOwn(handlers, event) ? handlers[event] : undefined;
    if (!handler) return;
    Promise.resolve()
      .then(() => {
        const delivery = JSON.parse(body) as { id: string; data: unknown };
        if (firstSeen(delivery.id)) return handler(delivery.data);
      })
      .catch((err) => console.error(`[Webhooks] Could not handle ${event}:`, err));
  });
}

async function subscribe(events: string[]): Promise<void> {
  const path = `/applications/${applicationId()}/webhooks`;
  const existing = await apiGet<Subscription[]>(path, { asApplication: true });
  const wanted = (hook: Subscription) =>
    hook.url === WEBHOOK_URL &&
    hook.events.length === events.length &&
    events.every((event) => hook.events.includes(event));
  if (existing.some(wanted)) return;
  await apiPost(path, { url: WEBHOOK_URL, events }, { asApplication: true });
  for (const stale of existing) {
    await apiDelete(`${path}/${stale.id}`, { asApplication: true });
  }
}

export async function startWebhookReceiver(handlers: WebhookHandlers): Promise<void> {
  const { publicKey } = await apiGet<{ publicKey: string }>("/applications/webhook-key");
  const key = createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(publicKey, "hex")]),
    format: "der",
    type: "spki",
  });
  await new Promise<void>((resolve) =>
    createServer((req, res) => receive(req, res, key, handlers)).listen(WEBHOOK_PORT, resolve)
  );
  console.log(`[Webhooks] Listening on ${WEBHOOK_PORT}`);
  subscribeUntilAccepted(Object.keys(handlers));
}

function subscribeUntilAccepted(events: string[]): void {
  subscribe(events).then(
    () => console.log(`[Webhooks] Subscribed to ${events.join(", ")}`),
    (err) => {
      console.error("[Webhooks] AccSaber did not accept the webhook, trying again in a minute:", err);
      setTimeout(() => subscribeUntilAccepted(events), SUBSCRIBE_RETRY_MS);
    }
  );
}
