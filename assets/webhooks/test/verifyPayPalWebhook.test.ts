import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import {
  CERT_FETCH_LIMIT,
  CERT_FETCH_WINDOW_MS,
} from "../server/constants.js";
import { isWebhookDevelopmentModeEnabled } from "../server/environment.js";
import { verifyPayPalWebhook } from "../server/verifyPayPalWebhook.js";
import {
  DEV_ENV,
  SIMULATOR_WEBHOOK_ID,
  WEBHOOK_ID,
  certUrl,
  cliHeaders,
  eventBody,
  minutesAgo,
  mockCertFetch,
  paypalHeaders,
  setEnv,
  snapshotEnv,
  useFreshCertFetchWindowPerTest,
} from "./helpers.js";

useFreshCertFetchWindowPerTest();

let restoreEnv: () => void;
beforeEach(() => {
  restoreEnv = snapshotEnv();
});
afterEach(() => {
  mock.restoreAll();
  restoreEnv();
});

describe("events PayPal signs for PAYPAL_WEBHOOK_ID", () => {
  beforeEach(() => {
    setEnv({ PAYPAL_WEBHOOK_ID: WEBHOOK_ID });
    mockCertFetch();
  });

  it("verifies as paypal_sandbox_signed with a sandbox cert", async () => {
    const body = eventBody();
    assert.equal(
      await verifyPayPalWebhook(paypalHeaders(body), body),
      "paypal_sandbox_signed",
    );
  });

  it("verifies as paypal_live_signed with a live cert", async () => {
    const body = eventBody();
    const headers = paypalHeaders(body, { certUrl: certUrl("api.paypal.com") });
    assert.equal(await verifyPayPalWebhook(headers, body), "paypal_live_signed");
  });

  it("rejects a forged signature", async () => {
    const body = eventBody();
    const headers = paypalHeaders(body, { signWithAttackerKey: true });
    assert.equal(await verifyPayPalWebhook(headers, body), undefined);
  });

  it("rejects a body changed after signing", async () => {
    const headers = paypalHeaders(eventBody("WH-EVT-ORIGINAL"));
    assert.equal(await verifyPayPalWebhook(headers, eventBody("WH-EVT-CHANGED")), undefined);
  });

  it("rejects an event signed for another webhook ID", async () => {
    const body = eventBody();
    const headers = paypalHeaders(body, { webhookId: "WH-SOMEONE-ELSE" });
    assert.equal(await verifyPayPalWebhook(headers, body), undefined);
  });

  it("rejects a replay from outside the 5-minute window", async () => {
    const body = eventBody();
    const headers = paypalHeaders(body, { transmissionTime: minutesAgo(6) });
    assert.equal(await verifyPayPalWebhook(headers, body), undefined);
  });

  it("rejects a transmission time from the future", async () => {
    const body = eventBody();
    const headers = paypalHeaders(body, { transmissionTime: minutesAgo(-6) });
    assert.equal(await verifyPayPalWebhook(headers, body), undefined);
  });

  it("rejects an unparseable transmission time", async () => {
    const body = eventBody();
    const headers = paypalHeaders(body, { transmissionTime: "not a time" });
    assert.equal(await verifyPayPalWebhook(headers, body), undefined);
  });

  for (const [name, authAlgo] of [
    ["is missing", null],
    ["names another algorithm", "SHA1withRSA"],
    ["names no algorithm", "none"],
  ] as const) {
    it(`rejects an event whose auth_algo ${name}`, async () => {
      const body = eventBody();
      const headers = paypalHeaders(body, { authAlgo });
      assert.equal(await verifyPayPalWebhook(headers, body), undefined);
    });
  }

  it("rejects an event with no signature headers", async () => {
    assert.equal(await verifyPayPalWebhook({}, eventBody()), undefined);
  });
});

describe("cert URLs", () => {
  beforeEach(() => {
    setEnv({ PAYPAL_WEBHOOK_ID: WEBHOOK_ID });
  });

  for (const [name, url] of [
    ["a host other than PayPal's", "https://attacker.example/v1/notifications/certs/CERT-1"],
    ["a PayPal look-alike host", "https://api.paypal.com.attacker.example/v1/notifications/certs/CERT-1"],
    ["plain HTTP", "http://api.paypal.com/v1/notifications/certs/CERT-1"],
    ["a path other than the cert path", "https://api.paypal.com/v1/oauth2/token"],
    ["a path that climbs out of the cert path", "https://api.paypal.com/v1/notifications/certs/../../oauth2/CERT-1"],
    ["something that isn't a URL", "not a url"],
  ]) {
    it(`never fetches ${name}`, async () => {
      const fetched = mockCertFetch();
      const body = eventBody();
      const headers = paypalHeaders(body, { certUrl: url });
      assert.equal(await verifyPayPalWebhook(headers, body), undefined);
      assert.deepEqual(fetched, []);
    });
  }

  it("fails closed when the cert can't be fetched", async () => {
    mock.method(globalThis, "fetch", async () => {
      throw new Error("network down");
    });
    const body = eventBody();
    assert.equal(await verifyPayPalWebhook(paypalHeaders(body), body), undefined);
  });

  it("doesn't cache an empty cert, so the next event fetches it again", async () => {
    const fetchMock = mock.method(globalThis, "fetch", async () => new Response(""));
    const url = certUrl();
    const first = eventBody();
    const second = eventBody();
    assert.equal(await verifyPayPalWebhook(paypalHeaders(first, { certUrl: url }), first), undefined);
    assert.equal(await verifyPayPalWebhook(paypalHeaders(second, { certUrl: url }), second), undefined);
    assert.equal(fetchMock.mock.callCount(), 2);
  });

  it("fails closed when PayPal answers with an error, and releases the response", async () => {
    const notFound = new Response("Not Found", { status: 404 });
    mock.method(globalThis, "fetch", async () => notFound);
    const body = eventBody();
    assert.equal(await verifyPayPalWebhook(paypalHeaders(body), body), undefined);
    assert.equal(notFound.bodyUsed, true);
  });
});

describe("the cert fetch limit", () => {
  beforeEach(() => {
    setEnv({ PAYPAL_WEBHOOK_ID: WEBHOOK_ID });
  });

  it(`fetches at most ${CERT_FETCH_LIMIT} uncached certs a minute, and warns once`, async () => {
    const fetched = mockCertFetch();
    const warn = mock.method(console, "warn", () => {});
    for (let index = 0; index < CERT_FETCH_LIMIT; index += 1) {
      const body = eventBody();
      assert.equal(await verifyPayPalWebhook(paypalHeaders(body), body), "paypal_sandbox_signed");
    }

    const body = eventBody();
    assert.equal(await verifyPayPalWebhook(paypalHeaders(body), body), undefined);
    assert.equal(await verifyPayPalWebhook(paypalHeaders(body), body), undefined);

    assert.equal(fetched.length, CERT_FETCH_LIMIT);
    assert.equal(warn.mock.callCount(), 1);
    assert.match(String(warn.mock.calls[0]?.arguments[0]), /cert fetches in a minute/);
  });

  it("still verifies events whose cert is cached while the limit is used up", async () => {
    mockCertFetch();
    mock.method(console, "warn", () => {});
    const realCert = certUrl();
    const first = eventBody();
    await verifyPayPalWebhook(paypalHeaders(first, { certUrl: realCert }), first);
    for (let index = 1; index < CERT_FETCH_LIMIT + 5; index += 1) {
      const junk = eventBody();
      await verifyPayPalWebhook(paypalHeaders(junk, { signWithAttackerKey: true }), junk);
    }

    const body = eventBody();
    const headers = paypalHeaders(body, { certUrl: realCert });
    assert.equal(await verifyPayPalWebhook(headers, body), "paypal_sandbox_signed");
  });

  it("allows fetches again once the minute has passed", async () => {
    const fetched = mockCertFetch();
    mock.method(console, "warn", () => {});
    for (let index = 0; index <= CERT_FETCH_LIMIT; index += 1) {
      const body = eventBody();
      await verifyPayPalWebhook(paypalHeaders(body), body);
    }
    mock.timers.setTime(Date.now() + CERT_FETCH_WINDOW_MS);

    const body = eventBody();
    assert.equal(await verifyPayPalWebhook(paypalHeaders(body), body), "paypal_sandbox_signed");
    assert.equal(fetched.length, CERT_FETCH_LIMIT + 1);
  });

  it("makes one fetch for events that name the same cert at the same time", async () => {
    const fetched = mockCertFetch();
    const sharedCert = certUrl();
    const bodies = [eventBody(), eventBody(), eventBody()];

    const results = await Promise.all(
      bodies.map((body) =>
        verifyPayPalWebhook(paypalHeaders(body, { certUrl: sharedCert }), body),
      ),
    );

    assert.deepEqual(results, ["paypal_sandbox_signed", "paypal_sandbox_signed", "paypal_sandbox_signed"]);
    assert.equal(fetched.length, 1);
  });
});

describe("dev mode", () => {
  it("needs PAYPAL_DEV=1", () => {
    setEnv({ PAYPAL_DEV: "true", PAYPAL_ENVIRONMENT: "sandbox" });
    assert.equal(isWebhookDevelopmentModeEnabled(), false);
    setEnv({ PAYPAL_DEV: "1", PAYPAL_ENVIRONMENT: "sandbox" });
    assert.equal(isWebhookDevelopmentModeEnabled(), true);
  });

  it("is off whenever NODE_ENV=production, in any case", () => {
    for (const NODE_ENV of ["production", "Production", "PRODUCTION"]) {
      setEnv({ PAYPAL_DEV: "1", PAYPAL_ENVIRONMENT: "sandbox", NODE_ENV });
      assert.equal(isWebhookDevelopmentModeEnabled(), false, NODE_ENV);
    }
  });

  it("reads PAYPAL_ENVIRONMENT case-insensitively, as the v6 sample does", () => {
    setEnv({ PAYPAL_DEV: "1", PAYPAL_ENVIRONMENT: "Sandbox" });
    assert.equal(isWebhookDevelopmentModeEnabled(), true);
  });

  it("is off without PAYPAL_ENVIRONMENT=sandbox", () => {
    setEnv({ PAYPAL_DEV: "1" });
    assert.equal(isWebhookDevelopmentModeEnabled(), false);
    setEnv({ PAYPAL_DEV: "1", PAYPAL_ENVIRONMENT: "production" });
    assert.equal(isWebhookDevelopmentModeEnabled(), false);
  });
});

describe("events the PayPal Developer CLI signs with the dev secret", () => {
  it("verify as local_mock in dev mode", async () => {
    setEnv(DEV_ENV);
    const body = eventBody();
    assert.equal(await verifyPayPalWebhook(cliHeaders(body), body), "local_mock");
  });

  it("are rejected with NODE_ENV=production, even with PAYPAL_DEV=1 and the secret", async () => {
    setEnv({ ...DEV_ENV, NODE_ENV: "production" });
    const body = eventBody();
    assert.equal(await verifyPayPalWebhook(cliHeaders(body), body), undefined);
  });

  it("are rejected without PAYPAL_DEV=1", async () => {
    setEnv({ PAYPAL_DEV_WEBHOOK_SECRET: DEV_ENV.PAYPAL_DEV_WEBHOOK_SECRET });
    const body = eventBody();
    assert.equal(await verifyPayPalWebhook(cliHeaders(body), body), undefined);
  });

  it("are rejected without PAYPAL_ENVIRONMENT=sandbox, even with PAYPAL_DEV=1 and the secret", async () => {
    setEnv({ PAYPAL_DEV: "1", PAYPAL_DEV_WEBHOOK_SECRET: DEV_ENV.PAYPAL_DEV_WEBHOOK_SECRET });
    const body = eventBody();
    assert.equal(await verifyPayPalWebhook(cliHeaders(body), body), undefined);
  });

  it("are rejected without PAYPAL_DEV_WEBHOOK_SECRET", async () => {
    setEnv({ PAYPAL_DEV: "1", PAYPAL_ENVIRONMENT: "sandbox" });
    const body = eventBody();
    assert.equal(await verifyPayPalWebhook(cliHeaders(body), body), undefined);
  });

  it("are rejected when signed with another secret", async () => {
    setEnv(DEV_ENV);
    const body = eventBody();
    const headers = cliHeaders(body, { secret: "b".repeat(64) });
    assert.equal(await verifyPayPalWebhook(headers, body), undefined);
  });

  it("are rejected without the CLI's marker header, so a header alone never selects this path", async () => {
    setEnv(DEV_ENV);
    const body = eventBody();
    const headers = cliHeaders(body, { simulatedHeader: false });
    assert.equal(await verifyPayPalWebhook(headers, body), undefined);
  });

  it("are rejected with the marker header but no valid signature", async () => {
    setEnv(DEV_ENV);
    const body = eventBody();
    const headers = { ...cliHeaders(body), "paypal-developer-cli-webhook-signature": "v1=forged" };
    assert.equal(await verifyPayPalWebhook(headers, body), undefined);
  });

  it("are rejected when replayed after 5 minutes", async () => {
    setEnv(DEV_ENV);
    const body = eventBody();
    const headers = cliHeaders(body, { transmissionTime: minutesAgo(6) });
    assert.equal(await verifyPayPalWebhook(headers, body), undefined);
  });
});

describe("events the Webhooks Simulator signs", () => {
  beforeEach(() => {
    mockCertFetch();
  });

  it("verify as paypal_simulator_signed in dev mode", async () => {
    setEnv({ PAYPAL_DEV: "1", PAYPAL_ENVIRONMENT: "sandbox" });
    const body = eventBody();
    const headers = paypalHeaders(body, { webhookId: SIMULATOR_WEBHOOK_ID });
    assert.equal(await verifyPayPalWebhook(headers, body), "paypal_simulator_signed");
  });

  it("are rejected outside dev mode, since anyone can aim the Simulator at any URL", async () => {
    setEnv({ PAYPAL_WEBHOOK_ID: WEBHOOK_ID });
    const body = eventBody();
    const headers = paypalHeaders(body, { webhookId: SIMULATOR_WEBHOOK_ID });
    assert.equal(await verifyPayPalWebhook(headers, body), undefined);
  });
});
