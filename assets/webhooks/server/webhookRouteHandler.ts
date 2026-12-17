import type { Request, Response } from "express";

import { HEADERS, MAX_PROCESSED_EVENT_IDS } from "./constants.js";
import { recordInboxEvent } from "./inboxEvents.js";
import type { EventFidelity, WebhookEvent } from "./types.js";
import { verifyPayPalWebhook } from "./verifyPayPalWebhook.js";

// The inbox holds sandbox and test events only. A live event PayPal signed for
// PAYPAL_WEBHOOK_ID is still acknowledged and logged, but never shown there.
const INBOX_FIDELITIES: ReadonlySet<EventFidelity> = new Set([
  "paypal_sandbox_signed",
  "paypal_simulator_signed",
  "local_mock",
]);

// Recent event IDs, to log each event once. In memory: lost on restart and not
// shared between instances; production should record IDs in its database.
const processedEventIds = new Set<string>();

export async function webhookRouteHandler(
  request: Request,
  response: Response,
) {
  // express.raw() gives a Buffer, unless an earlier parser read the body first
  if (!Buffer.isBuffer(request.body)) {
    const parsedEarlier = wasReadByAnotherParser(request.body);
    if (parsedEarlier) {
      console.error(
        "Webhook body was already parsed, so its signature can't be verified. Mount the webhook router before express.json() and any other body parser.",
      );
    } else {
      // only reached when the handler is mounted without the router's express.raw()
      logRejection(request, 401, "no body");
    }
    response
      .status(parsedEarlier ? 500 : 401)
      .json({ error: "Webhook signature verification failed" });
    return;
  }

  const eventFidelity = await verifyPayPalWebhook(
    request.headers,
    request.body,
  );

  if (!eventFidelity) {
    logRejection(
      request,
      401,
      hasSignatureHeaders(request)
        ? "signature or transmission time did not verify"
        : "missing signature headers",
    );
    response
      .status(401)
      .json({ error: "Webhook signature verification failed" });
    return;
  }

  const event = parseWebhookEvent(request.body);
  if (!event) {
    logRejection(request, 400, "verified body is not a webhook event");
    response
      .status(400)
      .json({ error: "Webhook body must be a webhook event in JSON" });
    return;
  }

  // acknowledge every verified event, duplicates included, since PayPal
  // retries anything other than a prompt 2xx
  response.sendStatus(200);

  // the inbox dedupes by what it's showing, so a redelivery reappears after
  // Clear all; the log dedupes by every recent ID
  if (INBOX_FIDELITIES.has(eventFidelity)) {
    recordInboxEvent(event);
  }

  if (recordEvent(event.id)) {
    console.log(
      `Received verified webhook event (${eventFidelity}): ${forLog(event.event_type)} [${forLog(event.id)}]`,
    );
  }
}

/**
 * Logs why a webhook request was refused, with its transmission ID when it has
 * one. Never logs the body, the signature or any secret.
 */
export function logRejection(
  request: Request,
  status: number,
  reason: string,
): void {
  const transmissionId = request.get(HEADERS.transmissionId);
  const id = transmissionId ? ` [${forLog(transmissionId).slice(0, 100)}]` : "";
  console.warn(`PayPal webhooks: rejected a webhook request with ${status}, ${reason}${id}`);
}

// the transmission headers, and a PayPal or CLI signature
function hasSignatureHeaders(request: Request): boolean {
  return Boolean(
    request.get(HEADERS.transmissionId) &&
      request.get(HEADERS.transmissionTime) &&
      (request.get(HEADERS.transmissionSig) || request.get(HEADERS.cliSignature)),
  );
}

// An empty POST leaves the body undefined (or {} with some parsers): nothing
// to verify. A string (express.text()) or a non-empty object (express.json())
// means another parser read the body before this route.
function wasReadByAnotherParser(body: unknown): boolean {
  if (typeof body === "string") {
    return body.length > 0;
  }
  return typeof body === "object" && body !== null && Object.keys(body).length > 0;
}

function parseWebhookEvent(body: Buffer): WebhookEvent | undefined {
  try {
    const event = JSON.parse(body.toString("utf8"));
    return typeof event?.id === "string" &&
      typeof event?.event_type === "string"
      ? event
      : undefined;
  } catch {
    return undefined;
  }
}

// Drops line breaks and other control characters from a value taken from the
// request, so it can't add a fake line to the log or send terminal escape codes
export function forLog(value: string): string {
  // \n and \r are listed on their own (not inside a range) so CodeQL sees the
  // line breaks removed
  return value.replace(
    /[\n\r\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f-\u009f\u2028\u2029]/g,
    "",
  );
}

// records the event ID, and returns false if it was already processed
export function recordEvent(eventId: string): boolean {
  if (processedEventIds.has(eventId)) {
    return false;
  }
  processedEventIds.add(eventId);
  // a Set iterates in insertion order, so the first ID is the oldest
  if (processedEventIds.size > MAX_PROCESSED_EVENT_IDS) {
    const oldest = processedEventIds.values().next().value as string;
    processedEventIds.delete(oldest);
  }
  return true;
}
