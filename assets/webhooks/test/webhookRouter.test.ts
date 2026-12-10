import assert from "node:assert/strict";
import { get as httpGet } from "node:http";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import { createWebhookRouter } from "../server/webhookRouter.js";
import {
  DEV_ENV,
  DEV_SECRET,
  WEBHOOK_ID,
  cliHeaders,
  eventBody,
  httpFetch,
  minutesAgo,
  mockCertFetch,
  paypalHeaders,
  setEnv,
  snapshotEnv,
  useFreshCertFetchWindowPerTest,
  startServer,
} from "./helpers.js";
import type { TestServer } from "./helpers.js";

useFreshCertFetchWindowPerTest();

let restoreEnv: () => void;
let server: TestServer | undefined;
beforeEach(() => {
  restoreEnv = snapshotEnv();
});
afterEach(async () => {
  await server?.close();
  server = undefined;
  mock.restoreAll();
  restoreEnv();
});

function post(body: Buffer, headers: Record<string, string>) {
  assert.ok(server);
  return httpFetch(server.url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: new Uint8Array(body),
  });
}

describe("POST {apiBasePath}/webhooks/events", () => {
  it("acknowledges a verified event with 200 and logs how it was verified", async () => {
    setEnv(DEV_ENV);
    const log = mock.method(console, "log", () => {});
    server = await startServer();
    const body = eventBody("WH-EVT-LOGGED");

    const response = await post(body, cliHeaders(body));

    assert.equal(response.status, 200);
    assert.deepEqual(log.mock.calls.map((call) => call.arguments[0]), [
      "Received verified webhook event (local_mock): PAYMENT.CAPTURE.COMPLETED [WH-EVT-LOGGED]",
    ]);
  });

  it("answers a body over the size limit with a logged 413, not an HTML page", async () => {
    setEnv(DEV_ENV);
    const error = mock.method(console, "error", () => {});
    server = await startServer();

    const response = await post(Buffer.alloc(1024 * 1024 + 1, "a"), {});

    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: "Webhook body is too large" });
    assert.equal(error.mock.callCount(), 1);
  });

  it("answers 401 to an unsigned event", async () => {
    setEnv(DEV_ENV);
    server = await startServer();
    const response = await post(eventBody(), {});
    assert.equal(response.status, 401);
  });

  it("refuses the dev path with PAYPAL_DEV=1 and NODE_ENV=production", async () => {
    setEnv({ ...DEV_ENV, PAYPAL_WEBHOOK_ID: WEBHOOK_ID, NODE_ENV: "production" });
    mock.method(console, "warn", () => {});
    server = await startServer();
    const body = eventBody();
    const response = await post(body, cliHeaders(body));
    assert.equal(response.status, 401);
  });

  it("rejects a PayPal-signed event replayed after 5 minutes, outside dev mode", async () => {
    setEnv({ PAYPAL_WEBHOOK_ID: WEBHOOK_ID });
    mockCertFetch();
    server = await startServer();
    const body = eventBody();
    const headers = paypalHeaders(body, { transmissionTime: minutesAgo(6) });
    const response = await post(body, headers);
    assert.equal(response.status, 401);
  });

  it("acknowledges a redelivered event again but processes it once", async () => {
    setEnv({ PAYPAL_WEBHOOK_ID: WEBHOOK_ID });
    mockCertFetch();
    const log = mock.method(console, "log", () => {});
    server = await startServer();
    const body = eventBody("WH-EVT-REDELIVERED");

    const first = await post(body, paypalHeaders(body));
    const second = await post(body, paypalHeaders(body));

    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(log.mock.callCount(), 1);
  });

  it("answers 400 to a verified body that isn't a webhook event", async () => {
    setEnv(DEV_ENV);
    server = await startServer();
    const body = Buffer.from(JSON.stringify({ hello: "world" }));
    const response = await post(body, cliHeaders(body));
    assert.equal(response.status, 400);
  });

  for (const parser of ["json", "text"] as const) {
    it(`answers 500 and says why when express.${parser}() already parsed the body`, async () => {
      setEnv(DEV_ENV);
      const error = mock.method(console, "error", () => {});
      server = await startServer({ parserBeforeRouter: parser });
      const body = eventBody();

      const response = await post(body, cliHeaders(body));

      assert.equal(response.status, 500);
      assert.match(String(error.mock.calls[0]?.arguments[0]), /before express\.json\(\)/);
    });
  }

  it("isn't mounted without PAYPAL_WEBHOOK_ID or dev mode", async () => {
    setEnv({});
    server = await startServer();
    const body = eventBody();
    const response = await post(body, cliHeaders(body));
    assert.equal(response.status, 404);
  });
});

describe("the inbox's event list", () => {
  it("lists verified events in dev mode", async () => {
    setEnv(DEV_ENV);
    mock.method(console, "log", () => {});
    server = await startServer();
    const body = eventBody("WH-EVT-INBOX");
    await post(body, cliHeaders(body));

    const response = await httpFetch(server.url);

    assert.equal(response.status, 200);
    const { entries } = (await response.json()) as { entries: { id: string }[] };
    assert.ok(entries.some(({ id }) => id === "WH-EVT-INBOX"));
  });

  for (const [name, headers] of [
    ["another site's page (Sec-Fetch-Site)", { "sec-fetch-site": "cross-site" }],
    ["a page on another port of the same host (Sec-Fetch-Site)", { "sec-fetch-site": "same-site" }],
    ["another site's page in an older browser (Origin)", { origin: "https://attacker.example" }],
    ["a page with an unparseable Origin", { origin: "null" }],
  ] as const) {
    it(`refuses ${name} with 403, so it can't read or clear the inbox`, async () => {
      setEnv(DEV_ENV);
      mock.method(console, "log", () => {});
      server = await startServer();
      const body = eventBody("WH-EVT-PRIVATE");
      await post(body, cliHeaders(body));

      const list = await httpFetch(server.url, { headers });
      const clear = await httpFetch(`${server.url}?through=WH-EVT-PRIVATE&receivedAt=x`, {
        method: "DELETE",
        headers,
      });

      assert.equal(list.status, 403);
      assert.doesNotMatch(await list.text(), /WH-EVT-PRIVATE/);
      assert.equal(clear.status, 403);
      const after = (await (await httpFetch(server.url)).json()) as { entries: { id: string }[] };
      assert.ok(after.entries.some(({ id }) => id === "WH-EVT-PRIVATE"));
    });
  }

  it("refuses a page on the same host and port over another scheme (Origin)", async () => {
    setEnv(DEV_ENV);
    server = await startServer();
    const { host } = new URL(server.url);
    const response = await httpFetch(server.url, { headers: { origin: `https://${host}` } });
    assert.equal(response.status, 403);
  });

  // sends the Host header exactly as given; fetch() sets its own
  function getWithHost(host: string, headers: Record<string, string> = {}) {
    assert.ok(server);
    const { port, pathname } = new URL(server.url);
    return new Promise<number>((resolve, reject) => {
      httpGet(
        { host: "127.0.0.1", port, path: pathname, headers: { host, ...headers } },
        (response) => {
          response.resume();
          resolve(response.statusCode ?? 0);
        },
      ).on("error", reject);
    });
  }

  for (const [name, host, headers] of [
    ["a DNS-rebound page (non-loopback Host, same-origin)", "evil.example:8080", { "sec-fetch-site": "same-origin" }],
    ["a tunnel hostname", "abc.ngrok.app", {}],
  ] as const) {
    it(`refuses ${name} with 403`, async () => {
      setEnv(DEV_ENV);
      server = await startServer();
      assert.equal(await getWithHost(host, headers), 403);
    });
  }

  it("serves a loopback Host by name, IPv4 or IPv6, on any port", async () => {
    setEnv(DEV_ENV);
    server = await startServer();
    for (const host of ["localhost:3000", "127.0.0.1:8080", "[::1]:5173", "LOCALHOST"]) {
      assert.equal(await getWithHost(host), 200, host);
    }
  });

  it("serves the app's own pages", async () => {
    setEnv(DEV_ENV);
    server = await startServer();
    const { host } = new URL(server.url);
    const sameOrigin = await httpFetch(server.url, { headers: { "sec-fetch-site": "same-origin" } });
    const matchingOrigin = await httpFetch(`${server.url}?through=x&receivedAt=x`, {
      method: "DELETE",
      headers: { origin: `http://${host}` },
    });
    assert.equal(sameOrigin.status, 200);
    assert.equal(matchingOrigin.status, 204);
  });

  it("isn't served outside dev mode, since it holds full payloads", async () => {
    setEnv({ PAYPAL_WEBHOOK_ID: WEBHOOK_ID });
    server = await startServer();
    const list = await httpFetch(server.url);
    const clear = await httpFetch(`${server.url}?through=x&receivedAt=x`, { method: "DELETE" });
    assert.equal(list.status, 404);
    assert.equal(clear.status, 404);
  });

  it("isn't served without PAYPAL_ENVIRONMENT=sandbox, even with PAYPAL_DEV=1", async () => {
    setEnv({ ...DEV_ENV, PAYPAL_ENVIRONMENT: "production" });
    mock.method(console, "warn", () => {});
    server = await startServer();
    const response = await httpFetch(server.url);
    assert.equal(response.status, 404);
  });

  it("isn't served with NODE_ENV=production, even with PAYPAL_DEV=1", async () => {
    setEnv({ ...DEV_ENV, NODE_ENV: "production" });
    mock.method(console, "warn", () => {});
    server = await startServer();
    const response = await httpFetch(server.url);
    assert.equal(response.status, 404);
  });
});

describe("Clear all", () => {
  async function inboxIds(url: string): Promise<string[]> {
    const { entries } = (await (await httpFetch(url)).json()) as { entries: { id: string }[] };
    return entries.map(({ id }) => id);
  }

  it("needs the receipt time as well as the ID", async () => {
    setEnv(DEV_ENV);
    server = await startServer();
    const response = await httpFetch(`${server.url}?through=x`, { method: "DELETE" });
    assert.equal(response.status, 400);
  });

  it("clears nothing newer when another tab clears an earlier receipt of a redelivered ID", async () => {
    setEnv(DEV_ENV);
    mock.method(console, "log", () => {});
    server = await startServer();
    const first = eventBody("WH-EVT-A");
    await post(first, cliHeaders(first));
    const [stale] = (await (await httpFetch(server.url)).json()).entries as {
      id: string;
      receivedAt: string;
    }[];
    const clear = (receipt: { id: string; receivedAt: string }) =>
      httpFetch(
        `${server!.url}?${new URLSearchParams({ through: receipt.id, receivedAt: receipt.receivedAt })}`,
        { method: "DELETE" },
      );

    // one tab clears A; then B arrives and A is delivered again
    await clear(stale);
    // the redelivery is received later, so it gets a new receipt time
    mock.timers.setTime(Date.now() + 1000);
    const second = eventBody("WH-EVT-B");
    await post(second, cliHeaders(second));
    await post(first, cliHeaders(first));
    assert.deepEqual(await inboxIds(server.url), ["WH-EVT-A", "WH-EVT-B"]);

    // a tab that only saw the first receipt of A clears again
    const response = await clear(stale);

    assert.equal(response.status, 204);
    assert.deepEqual(await inboxIds(server.url), ["WH-EVT-A", "WH-EVT-B"]);
  });
});

describe("startup warnings for half-set dev settings", () => {
  function warningsFor(env: Parameters<typeof setEnv>[0]): string[] {
    setEnv(env);
    const warn = mock.method(console, "warn", () => {});
    createWebhookRouter();
    return warn.mock.calls.map((call) => String(call.arguments[0]));
  }

  it("warns when PAYPAL_DEV=1 is set without PAYPAL_DEV_WEBHOOK_SECRET", () => {
    const warnings = warningsFor({ PAYPAL_DEV: "1", PAYPAL_ENVIRONMENT: "sandbox" });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /PAYPAL_DEV=1 is set without PAYPAL_DEV_WEBHOOK_SECRET/);
  });

  it("warns when PAYPAL_DEV_WEBHOOK_SECRET is set without PAYPAL_DEV=1", () => {
    const warnings = warningsFor({ PAYPAL_DEV_WEBHOOK_SECRET: DEV_SECRET });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /PAYPAL_DEV_WEBHOOK_SECRET is set without PAYPAL_DEV=1/);
  });

  it("warns when PAYPAL_DEV=1 is set with NODE_ENV=Production (any case)", () => {
    const warnings = warningsFor({ ...DEV_ENV, NODE_ENV: "Production" });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /NODE_ENV=production/);
  });

  it("warns when PAYPAL_DEV=1 is set with NODE_ENV=production", () => {
    const warnings = warningsFor({ ...DEV_ENV, NODE_ENV: "production" });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /NODE_ENV=production/);
  });

  for (const [name, environment] of [
    ["unset", undefined],
    ["production", "production"],
  ] as const) {
    it(`warns when PAYPAL_DEV=1 is set with PAYPAL_ENVIRONMENT ${name}`, () => {
      const env: Parameters<typeof setEnv>[0] = { ...DEV_ENV };
      if (environment) {
        env.PAYPAL_ENVIRONMENT = environment;
      } else {
        delete env.PAYPAL_ENVIRONMENT;
      }
      const warnings = warningsFor(env);
      assert.equal(warnings.length, 1);
      assert.match(warnings[0], /PAYPAL_ENVIRONMENT isn't sandbox/);
    });
  }

  it("warns when NODE_TLS_REJECT_UNAUTHORIZED=0 turns off TLS verification", () => {
    const warnings = warningsFor({ PAYPAL_WEBHOOK_ID: WEBHOOK_ID, NODE_TLS_REJECT_UNAUTHORIZED: "0" });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /NODE_TLS_REJECT_UNAUTHORIZED=0 turns off TLS verification/);
  });

  it("never logs the secret", () => {
    const warnings = warningsFor({ PAYPAL_DEV_WEBHOOK_SECRET: DEV_SECRET });
    assert.ok(warnings.every((warning) => !warning.includes(DEV_SECRET)));
  });

  for (const [name, env] of [
    ["both are set", DEV_ENV],
    ["neither is set", {}],
    ["only PAYPAL_WEBHOOK_ID is set", { PAYPAL_WEBHOOK_ID: WEBHOOK_ID }],
  ] as const) {
    it(`stays quiet when ${name}`, () => {
      assert.deepEqual(warningsFor(env), []);
    });
  }
});
