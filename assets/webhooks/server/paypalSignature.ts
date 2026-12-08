/*
 * The pieces every webhook signature shares. PayPal, the Webhooks Simulator
 * and the PayPal Developer CLI all sign the same message shape:
 *
 *   <transmission id>|<transmission time>|<webhook id or audience>|<CRC32 of the raw body>
 *
 * PayPal and the Simulator sign it with PayPal's RSA key; the CLI signs it
 * with an HMAC of the dev secret (see devWebhookVerification.ts).
 */
import { createVerify } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import { crc32 } from "node:zlib";

import {
  HEADERS,
  PAYPAL_AUTH_ALGO,
  TRANSMISSION_TIME_TOLERANCE_MS,
} from "./constants.js";
import { getCert, trustedCertUrl } from "./paypalCerts.js";
import type { PayPalEnvironment } from "./types.js";

/** The parts of a delivery that go into the signed message. */
export interface Transmission {
  id: string;
  time: string;
  bodyCrc: number;
}

/** A PayPal signature, with the cert to check it against. */
export interface PayPalSignature {
  signature: string;
  cert: string;
  // which PayPal environment served the cert
  environment: PayPalEnvironment;
}

// PayPal and the CLI send each of these headers once
export function readHeader(
  headers: IncomingHttpHeaders,
  name: string,
): string | undefined {
  return headers[name] as string | undefined;
}

/**
 * Reads the transmission ID and time, or returns undefined if either is
 * missing or the time is outside TRANSMISSION_TIME_TOLERANCE_MS, which limits
 * how long a captured delivery can be replayed.
 */
export function readTransmission(
  headers: IncomingHttpHeaders,
  rawBody: Buffer,
): Transmission | undefined {
  const id = readHeader(headers, HEADERS.transmissionId);
  const time = readHeader(headers, HEADERS.transmissionTime);
  // an unparseable time gives NaN, which fails the comparison
  const isRecent =
    time !== undefined &&
    Math.abs(Date.now() - Date.parse(time)) <= TRANSMISSION_TIME_TOLERANCE_MS;
  if (!id || !time || !isRecent) {
    return undefined;
  }
  return { id, time, bodyCrc: crc32(rawBody) };
}

/** The message signed for this delivery, for a webhook ID or the CLI's audience. */
export function signedMessage(
  transmission: Transmission,
  webhookIdOrAudience: string,
): string {
  const { id, time, bodyCrc } = transmission;
  return `${id}|${time}|${webhookIdOrAudience}|${bodyCrc}`;
}

/**
 * Reads the PayPal signature headers and fetches the cert they name, or
 * returns undefined if they're missing, name another algorithm, name a cert
 * URL that isn't PayPal's, or the cert can't be fetched.
 */
export async function readPayPalSignature(
  headers: IncomingHttpHeaders,
): Promise<PayPalSignature | undefined> {
  const signature = readHeader(headers, HEADERS.transmissionSig);
  const authAlgo = readHeader(headers, HEADERS.authAlgo);
  const certUrl = readHeader(headers, HEADERS.certUrl);
  const trusted = certUrl ? trustedCertUrl(certUrl) : undefined;
  // the signature is always checked as SHA256withRSA, whatever the header
  // says; an event that names another algorithm isn't PayPal's
  if (!signature || authAlgo !== PAYPAL_AUTH_ALGO || !trusted) {
    return undefined;
  }

  const cert = await getCert(trusted.url);
  if (!cert) {
    return undefined;
  }
  return { signature, cert, environment: trusted.environment };
}

/** Checks a PayPal signature over a message, as SHA256withRSA. */
export function isSignedByPayPal(
  { signature, cert }: PayPalSignature,
  message: string,
): boolean {
  try {
    return createVerify("RSA-SHA256")
      .update(message)
      .verify(cert, signature, "base64");
  } catch {
    return false;
  }
}
