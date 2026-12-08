import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import express from "express";
import type { Server } from "node:http";

import { createWebhookAssistantPageHandler } from "../assets/webhooks/server/webhookAssistant.js";
import { DEV_ENV, setEnv, snapshotEnv } from "./helpers.js";

const PAGE = "<html><body><h1>page</h1></body></html>";
let root: string;
let server: Server;
let port: number;
let restoreEnv: () => void;

// sends the path exactly as given; fetch() would normalise "%2e%2e"
function getRaw(urlPath: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    get({ host: "127.0.0.1", port, path: urlPath }, (response) => {
      let body = "";
      response.on("data", (chunk) => (body += chunk));
      response.on("end", () => resolve({ status: response.statusCode ?? 0, body }));
    }).on("error", reject);
  });
}

const hasInbox = (body: string) => body.includes("<paypal-webhook-assistant");

before(async () => {
  root = mkdtempSync(path.join(tmpdir(), "webhook-pages-"));
  const client = path.join(root, "client");
  mkdirSync(client);
  writeFileSync(path.join(client, "plain.html"), PAGE);
  writeFileSync(path.join(client, "istanbul.html"), "<html><body><p>İstanbul</p></BODY></html>");
  writeFileSync(path.join(client, "fragment.html"), "<p>fragment</p>");
  writeFileSync(path.join(client, "upper.HTML"), "<HTML><BODY><H1>page</H1></BODY></HTML>");
  writeFileSync(path.join(client, "checkout page.html"), PAGE);
  writeFileSync(path.join(client, ".hidden.html"), PAGE);
  // on Windows "\\" is a separator, so "%5c.hidden.html" reaches .hidden.html;
  // elsewhere it's an ordinary character, so this file stands in for it
  if (process.platform !== "win32") {
    writeFileSync(path.join(client, "\\.hidden.html"), PAGE);
  }
  writeFileSync(path.join(root, "outside.html"), PAGE);

  const app = express();
  app.use(
    "/client",
    createWebhookAssistantPageHandler({
      clientDirectory: client,
      scriptUrl: "/client/shared/webhook-assistant.js",
      endpoint: "/paypal-api/webhooks/events",
    }),
  );
  app.use((_request, response) => {
    response.status(404).end();
  });
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  port = (server.address() as AddressInfo).port;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(root, { recursive: true, force: true });
});

beforeEach(() => {
  restoreEnv = snapshotEnv();
  setEnv(DEV_ENV);
});
afterEach(() => restoreEnv());

describe("the inbox on the app's pages", () => {
  it("is added to a page in dev mode", async () => {
    const { body } = await getRaw("/client/plain.html");
    assert.ok(hasInbox(body));
  });

  it("is added to a page with an upper-case name and tags", async () => {
    const { body } = await getRaw("/client/upper.HTML");
    assert.ok(hasInbox(body));
    assert.ok(body.indexOf("<paypal-webhook-assistant") < body.indexOf("</BODY>"));
  });

  it("goes directly before </body> when the page has characters toLowerCase() lengthens", async () => {
    const { body } = await getRaw("/client/istanbul.html");
    assert.match(body, /^<html><body><p>İstanbul<\/p><script [^]*<\/paypal-webhook-assistant>\n<\/BODY><\/html>$/);
  });

  it("is added at the end of a page with no </body>", async () => {
    const { body } = await getRaw("/client/fragment.html");
    assert.ok(body.startsWith("<p>fragment</p><script "));
    assert.ok(hasInbox(body));
  });

  it("is added to a page whose name is percent-encoded in the URL", async () => {
    const { body } = await getRaw("/client/checkout%20page.html");
    assert.ok(hasInbox(body));
  });

  for (const [name, urlPath] of [
    ["an encoded path out of the folder", "/client/%2e%2e/outside.html"],
    ["an encoded slash out of the folder", "/client/..%2Foutside.html"],
    ["a dotfile", "/client/.hidden.html"],
    ["a dotfile behind an encoded backslash", "/client/%5c.hidden.html"],
    ["malformed percent-encoding", "/client/bad%E0%A4%A.html"],
  ]) {
    it(`isn't added for ${name}`, async () => {
      const { status, body } = await getRaw(urlPath);
      assert.equal(status, 404);
      assert.ok(!hasInbox(body));
    });
  }

  it("isn't added outside dev mode", async () => {
    setEnv({});
    const { body } = await getRaw("/client/plain.html");
    assert.ok(!hasInbox(body));
  });
});
