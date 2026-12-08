import type { IncomingHttpHeaders } from "node:http";

import { isWebhookDevelopmentModeEnabled } from "./environment.js";
import {
  isSignedByPayPal,
  readPayPalSignature,
  readTransmission,
  signedMessage,
} from "./paypalSignature.js";
import type { PayPalSignature, Transmission } from "./paypalSignature.js";
import type { EventFidelity } from "./types.js";

/**
 * Returns how a webhook was signed (see EventFidelity), or undefined if it
 * isn't verified. Events PayPal signs for PAYPAL_WEBHOOK_ID are checked first;
 * Simulator and CLI events only in dev mode.
 */
export async function verifyPayPalWebhook(
  headers: IncomingHttpHeaders,
  rawBody: Buffer,
): Promise<EventFidelity | undefined> {
  const transmission = readTransmission(headers, rawBody);
  if (!transmission) {
    return undefined;
  }

  const paypalSignature = await readPayPalSignature(headers);
  const { PAYPAL_WEBHOOK_ID } = process.env;
  if (
    paypalSignature &&
    PAYPAL_WEBHOOK_ID &&
    isSignedByPayPal(paypalSignature, signedMessage(transmission, PAYPAL_WEBHOOK_ID))
  ) {
    return paypalSignature.environment === "live"
      ? "paypal_live_signed"
      : "paypal_sandbox_signed";
  }

  if (!isWebhookDevelopmentModeEnabled()) {
    return undefined;
  }
  return verifyInDevelopmentMode(headers, transmission, paypalSignature);
}

// Loaded only in dev mode, so production never runs the dev checks; a build
// may leave the file out of its compiled output (not the source tree, which
// the type below needs).
async function verifyInDevelopmentMode(
  headers: IncomingHttpHeaders,
  transmission: Transmission,
  paypalSignature: PayPalSignature | undefined,
): Promise<EventFidelity | undefined> {
  let devModule: typeof import("./devWebhookVerification.js");
  try {
    devModule = await import("./devWebhookVerification.js");
  } catch (error) {
    console.error(
      "PayPal webhooks: dev mode is on but devWebhookVerification couldn't be loaded, so only events for PAYPAL_WEBHOOK_ID verify.",
      error,
    );
    return undefined;
  }
  return devModule.verifyDevelopmentWebhook(headers, transmission, paypalSignature);
}
