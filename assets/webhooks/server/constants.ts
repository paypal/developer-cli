import type { PayPalEnvironment } from "./types.js";

export const HEADERS = {
  transmissionId: "paypal-transmission-id",
  transmissionTime: "paypal-transmission-time",
  transmissionSig: "paypal-transmission-sig",
  authAlgo: "paypal-auth-algo",
  certUrl: "paypal-cert-url",
  cliSimulated: "paypal-developer-cli-simulated",
  cliSignature: "paypal-developer-cli-webhook-signature",
} as const;

// the only hosts certs are fetched from, and the environment each serves
export const TRUSTED_CERT_HOSTS: ReadonlyMap<string, PayPalEnvironment> =
  new Map([
    ["api.paypal.com", "live"],
    ["api.sandbox.paypal.com", "sandbox"],
  ]);
export const PAYPAL_AUTH_ALGO = "SHA256withRSA";

// PayPal's cert path; no other URL on its hosts is fetched
export const CERT_PATH = /^\/v1\/notifications\/certs\/CERT-[\w-]+$/;
export const CERT_FETCH_TIMEOUT_MS = 10 * 1000;
// uncached cert fetches per window (see paypalCerts.ts)
export const CERT_FETCH_LIMIT = 10;
export const CERT_FETCH_WINDOW_MS = 60 * 1000;

// largest webhook body read; PayPal's events are far smaller (see webhookRouter.ts)
export const MAX_WEBHOOK_BODY_SIZE = "1mb";

// webhook requests per connecting IP a minute (see webhookRouter.ts), well above
// real traffic: the CLI forwards about 30 events a minute per listen process.
// Behind a tunnel or proxy every request has the proxy's IP, so forged
// requests there can use up the budget and delay real deliveries until they
// stop; PayPal retries the ones refused.
export const WEBHOOK_RATE_LIMIT = 120;
export const RATE_LIMIT_WINDOW_MS = 60 * 1000;

// how far a delivery's transmission time may be from now (see paypalSignature.ts)
export const TRANSMISSION_TIME_TOLERANCE_MS = 5 * 60 * 1000;

// the Webhooks Simulator always signs with this webhook ID
// https://developer.paypal.com/api/rest/webhooks/rest/#test-the-listener-with-mock-events
export const SIMULATOR_WEBHOOK_ID = "WEBHOOK_ID";

// the PayPal Developer CLI signs with this in place of the webhook ID. It's
// part of the signed message, so it's a protocol constant and keeps its name
// through the rename
export const CLI_SIGNATURE_AUDIENCE = "PAYPALCLIDEVWEBHOOKV1";

export const MAX_INBOX_EVENTS = 25;

// recent event IDs the handler remembers to spot redeliveries
export const MAX_PROCESSED_EVENT_IDS = 10_000;

export const WEBHOOK_EVENT_NAMES: Readonly<Record<string, string>> = {
  "CHECKOUT.ORDER.APPROVED": "Order approved",
  "CHECKOUT.ORDER.COMPLETED": "Order completed",
  "PAYMENT.CAPTURE.PENDING": "Payment pending",
  "PAYMENT.CAPTURE.COMPLETED": "Payment captured",
  "PAYMENT.CAPTURE.DENIED": "Payment denied",
  "PAYMENT.CAPTURE.REFUNDED": "Payment refunded",
  "PAYMENT.CAPTURE.REVERSED": "Payment reversed",
};
