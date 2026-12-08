/*
 * Dev-mode webhook verification: events from PayPal's Webhooks Simulator and
 * events the PayPal Developer CLI signs with your dev secret. verifyPayPalWebhook.ts
 * loads this file only in dev mode, so a production server never runs it, and
 * a production build can leave it out of its compiled output.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";

import {
  CLI_SIGNATURE_AUDIENCE,
  HEADERS,
  SIMULATOR_WEBHOOK_ID,
} from "./constants.js";
import { isSignedByPayPal, readHeader, signedMessage } from "./paypalSignature.js";
import type { PayPalSignature, Transmission } from "./paypalSignature.js";
import type { EventFidelity } from "./types.js";

/**
 * Returns paypal_simulator_signed or local_mock for a dev event, or undefined.
 * `paypalSignature` is the event's PayPal signature and cert, if it had one.
 */
export function verifyDevelopmentWebhook(
  headers: IncomingHttpHeaders,
  transmission: Transmission,
  paypalSignature: PayPalSignature | undefined,
): EventFidelity | undefined {
  // anyone can point the Simulator at any URL, hence dev mode only
  if (
    paypalSignature &&
    isSignedByPayPal(paypalSignature, signedMessage(transmission, SIMULATOR_WEBHOOK_ID))
  ) {
    return "paypal_simulator_signed";
  }

  if (isSignedByCli(headers, signedMessage(transmission, CLI_SIGNATURE_AUDIENCE))) {
    return "local_mock";
  }

  return undefined;
}

// The CLI marks its events with `paypal-developer-cli-simulated: true`, and signs them
// with "v1=" + a Base64 HMAC-SHA256 of the message, keyed by the dev secret
function isSignedByCli(headers: IncomingHttpHeaders, message: string): boolean {
  const secret = process.env.PAYPAL_DEV_WEBHOOK_SECRET;
  const signature = readHeader(headers, HEADERS.cliSignature);
  const markedByCli = readHeader(headers, HEADERS.cliSimulated) === "true";
  if (!secret || !signature || !markedByCli) {
    return false;
  }

  const hmac = createHmac("sha256", secret).update(message).digest("base64");
  const expected = Buffer.from(`v1=${hmac}`);
  const actual = Buffer.from(signature);
  // constant-time, so timing doesn't reveal how close a guess was
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
