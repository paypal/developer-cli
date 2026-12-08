import {
  createHmac,
  createSign,
  generateKeyPairSync,
  randomUUID,
} from "node:crypto";
import type { AddressInfo } from "node:net";
import { crc32 } from "node:zlib";
import { afterEach, beforeEach, mock } from "node:test";
import express from "express";
import type { RequestHandler } from "express";

import {
  CERT_FETCH_WINDOW_MS,
  CLI_SIGNATURE_AUDIENCE,
  HEADERS,
  SIMULATOR_WEBHOOK_ID,
} from "../assets/webhooks/server/constants.js";
import { createWebhookRouter } from "../assets/webhooks/server/webhookRouter.js";

export const WEBHOOK_ID = "WH-TEST-0001";
export const DEV_SECRET = "a".repeat(64);
export { SIMULATOR_WEBHOOK_ID };

const ENV_KEYS = [
  "PAYPAL_WEBHOOK_ID",
  "PAYPAL_DEV",
  "PAYPAL_DEV_WEBHOOK_SECRET",
  "PAYPAL_ENVIRONMENT",
  "NODE_ENV",
  "NODE_TLS_REJECT_UNAUTHORIZED",
] as const;
type EnvKey = (typeof ENV_KEYS)[number];

/** Sets exactly these webhook variables, clearing the others. */
export function setEnv(values: Partial<Record<EnvKey, string>>): void {
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
  Object.assign(process.env, values);
}

export const DEV_ENV = {
  PAYPAL_DEV: "1",
  PAYPAL_DEV_WEBHOOK_SECRET: DEV_SECRET,
  PAYPAL_ENVIRONMENT: "sandbox",
} as const;

export function snapshotEnv(): () => void {
  const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  return () => {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = saved[key];
      }
    }
  };
}

export function eventBody(eventId = `WH-EVT-${randomUUID()}`): Buffer {
  return Buffer.from(
    JSON.stringify({ id: eventId, event_type: "PAYMENT.CAPTURE.COMPLETED" }),
  );
}

function signedMessage(
  transmissionId: string,
  transmissionTime: string,
  audience: string,
  body: Buffer,
): string {
  return `${transmissionId}|${transmissionTime}|${audience}|${crc32(body)}`;
}

// PayPal's signing key; the verifier checks against whatever key the cert URL
// serves, so the tests serve this public key in place of PayPal's cert
const paypalKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
export const PAYPAL_PUBLIC_KEY_PEM = paypalKeys.publicKey
  .export({ type: "spki", format: "pem" })
  .toString();
const attackerKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });

/** A fresh, never-cached PayPal cert URL. */
export function certUrl(host = "api.sandbox.paypal.com"): string {
  return `https://${host}/v1/notifications/certs/CERT-${randomUUID()}`;
}

export interface PayPalSignOptions {
  webhookId?: string;
  transmissionTime?: string;
  certUrl?: string;
  authAlgo?: string | null;
  signWithAttackerKey?: boolean;
}

/** Headers as PayPal sends them, signing `body` for `webhookId`. */
export function paypalHeaders(
  body: Buffer,
  {
    webhookId = WEBHOOK_ID,
    transmissionTime = new Date().toISOString(),
    certUrl: url = certUrl(),
    authAlgo = "SHA256withRSA",
    signWithAttackerKey = false,
  }: PayPalSignOptions = {},
): Record<string, string> {
  const transmissionId = randomUUID();
  const signature = createSign("RSA-SHA256")
    .update(signedMessage(transmissionId, transmissionTime, webhookId, body))
    .sign(signWithAttackerKey ? attackerKeys.privateKey : paypalKeys.privateKey, "base64");
  const headers: Record<string, string> = {
    [HEADERS.transmissionId]: transmissionId,
    [HEADERS.transmissionTime]: transmissionTime,
    [HEADERS.transmissionSig]: signature,
    [HEADERS.certUrl]: url,
  };
  if (authAlgo !== null) {
    headers[HEADERS.authAlgo] = authAlgo;
  }
  return headers;
}

export interface CliSignOptions {
  secret?: string;
  transmissionTime?: string;
  simulatedHeader?: boolean;
}

/** Headers as the PayPal Developer CLI sends them, signing `body` with the dev secret. */
export function cliHeaders(
  body: Buffer,
  {
    secret = DEV_SECRET,
    transmissionTime = new Date().toISOString(),
    simulatedHeader = true,
  }: CliSignOptions = {},
): Record<string, string> {
  const transmissionId = randomUUID();
  const hmac = createHmac("sha256", secret)
    .update(signedMessage(transmissionId, transmissionTime, CLI_SIGNATURE_AUDIENCE, body))
    .digest("base64");
  const headers: Record<string, string> = {
    [HEADERS.transmissionId]: transmissionId,
    [HEADERS.transmissionTime]: transmissionTime,
    [HEADERS.cliSignature]: `v1=${hmac}`,
  };
  if (simulatedHeader) {
    headers[HEADERS.cliSimulated] = "true";
  }
  return headers;
}

let clockOffset = 0;

/**
 * Starts each test in a new cert-fetch window, by moving the mocked clock past
 * the last one, so the per-minute fetch limit carries over from no other test.
 * Call once at the top of a test file.
 */
export function useFreshCertFetchWindowPerTest(): void {
  beforeEach(() => {
    clockOffset += CERT_FETCH_WINDOW_MS + 1;
    mock.timers.enable({ apis: ["Date"], now: Date.now() + clockOffset });
  });
  afterEach(() => {
    mock.timers.reset();
  });
}

export function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString();
}

/**
 * Serves PAYPAL_PUBLIC_KEY_PEM for every cert fetch, and records the URLs
 * fetched. Restored by mock.restoreAll().
 */
export function mockCertFetch(): string[] {
  const fetched: string[] = [];
  mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    fetched.push(String(input));
    return new Response(PAYPAL_PUBLIC_KEY_PEM);
  });
  return fetched;
}

// the real fetch, for requests to the test server while cert fetches are mocked
export const httpFetch = globalThis.fetch.bind(globalThis);

export interface TestServer {
  url: string;
  close: () => Promise<void>;
}

/**
 * An Express app with the webhook router, as the v6 sample mounts it.
 * `parserBeforeRouter` mounts a body parser ahead of the router, the mistake
 * the handler reports.
 */
export async function startServer(
  { parserBeforeRouter }: { parserBeforeRouter?: "json" | "text" } = {},
): Promise<TestServer> {
  const app = express();
  if (parserBeforeRouter === "json") {
    app.use(express.json());
  } else if (parserBeforeRouter === "text") {
    app.use(express.text({ type: "*/*" }));
  }
  app.use(createWebhookRouter());
  app.use(express.json());
  const fallthrough: RequestHandler = (_request, response) => {
    response.status(404).end();
  };
  app.use(fallthrough);

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/paypal-api/webhooks/events`,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}
