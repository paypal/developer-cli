# paypal-developer-cli

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

PayPal CLI binary distribution through Homebrew

---

## PayPal Developer CLI webhook assets (POC)

A PayPal webhook handler with offline signature verification, and a dev-mode webhook inbox. `paypal init` (`@paypal/developer-cli`) adds them to the v6 Web SDK projects it scaffolds from [v6-web-sdk-sample-integration](https://github.com/paypal-examples/v6-web-sdk-sample-integration), and any Express app can use them without the CLI.

### `assets/webhooks/`

| Path | What it is | Needs |
|---|---|---|
| `server/verifyPayPalWebhook.ts` | Verification: takes the headers and raw body, returns how the event was signed. With `paypalSignature.ts`, `paypalCerts.ts`, `environment.ts`, `constants.ts`, `types.ts` | Node.js 20.15+, any framework |
| `server/devWebhookVerification.ts` | Simulator and CLI checks, loaded only in dev mode; a production build can leave it out of its compiled output | Node.js 20.15+ |
| `server/*.ts` (the rest) | `createWebhookRouter()`: the webhook route, the inbox API, and the inbox on your pages | Express 5 |
| `client/*` | The `<paypal-webhook-assistant>` inbox | Any server that serves the files |
| `test/*` | Tests for the files above. `paypal init` copies only `server/` and `client/`, so these are never added to a project | Dev only |

The files import each other with `.js` extensions and don't use `__dirname`, so they work in CommonJS and ESM projects.

### Use

Copy `server/*` into `server/webhooks/` and `client/*` into a `shared/` folder inside the folder your pages are served from (e.g. `client/shared/`), the same layout `paypal init` uses. Then mount the router before `express.json()`, which would consume the raw body the handler verifies:

```ts
import { createWebhookRouter } from "./webhooks/webhookRouter";

app.use(createWebhookRouter({ apiBasePath: "/paypal-api", clientDirectory: "./client" }));
app.use(express.json());
app.use("/client", express.static("./client"));
```

With that layout the inbox script is served at `/client/shared/webhook-assistant.js`, which is the default `assistantScriptUrl`. If you put the client files anywhere else, pass `assistantScriptUrl` with their URL.

| Option | Default | |
|---|---|---|
| `apiBasePath` | `/paypal-api` | Webhook route is `POST {apiBasePath}/webhooks/events` |
| `clientDirectory` | none | Folder of your pages; in dev mode the router adds the inbox to each. Omit it to add the inbox's two tags yourself |
| `clientMountPath` | `/client` | URL path your pages are served at |
| `assistantScriptUrl` | `{clientMountPath}/shared/webhook-assistant.js` | URL of `webhook-assistant.js` |

| Environment | |
|---|---|
| `PAYPAL_WEBHOOK_ID` | Verifies events PayPal sends for this webhook. One ID per deployment |
| `PAYPAL_DEV=1` | Dev mode: also accepts Simulator and CLI events, and serves the inbox. Honoured only with `PAYPAL_ENVIRONMENT=sandbox` and never with `NODE_ENV=production` |
| `PAYPAL_DEV_WEBHOOK_SECRET` | Dev mode: the secret the PayPal Developer CLI signs with. If you set it yourself, use at least 32 random bytes |

`paypal dev` sets the dev-mode variables, including a random 256-bit secret per project. Never set `PAYPAL_DEV` on a deployed host: dev mode serves the inbox and accepts Simulator events from anyone who can reach the server. `createWebhookRouter()` warns at startup about dev settings that have no effect.

### How events are verified

Each verified event is logged with how it was signed (`EventFidelity` in `types.ts`):

| Fidelity | Signed by | When |
|---|---|---|
| `paypal_sandbox_signed` / `paypal_live_signed` | PayPal, for `PAYPAL_WEBHOOK_ID` (named for the cert's host) | Always |
| `paypal_simulator_signed` | The Webhooks Simulator | Dev mode |
| `local_mock` | The PayPal Developer CLI, with the dev secret | Dev mode |

- PayPal signatures must be `SHA256withRSA`, against a cert fetched only from PayPal's cert path on `api.paypal.com` or `api.sandbox.paypal.com`. **Leave TLS verification on** (never `NODE_TLS_REJECT_UNAUTHORIZED=0`): it's what proves the cert is PayPal's. `createWebhookRouter()` warns at startup if it's set.
- The transmission time must be within 5 minutes. A failed signature or time check answers 401; a verified body that isn't a webhook event answers 400, a body another parser already read answers 500 (mount the router before `express.json()`), and a body over 1 MB answers 413 and is logged.
- A request whose `Content-Type` isn't `application/json` (a `charset` is fine) answers 415 before its body is read. PayPal, the Webhooks Simulator and the PayPal Developer CLI all send `application/json`.
- Each connecting IP may send 120 webhook requests a minute; past that, requests answer 429 until the minute is up. Behind a tunnel or a proxy every request has the proxy's IP, so they share the 120. PayPal retries deliveries that are refused. The inbox isn't limited. To allow more, raise `WEBHOOK_RATE_LIMIT` in `server/constants.ts`.
- Every refused request is logged, never with the body or signature: a 401, 400 or 415 with the reason and its `paypal-transmission-id`, a 413 as above, and a 429 once a minute per IP.
- Certs are cached; at most 10 uncached certs are fetched a minute. Past that, an event naming an uncached cert gets 401 and PayPal retries it. Forged requests naming made-up cert URLs count toward that limit too, so someone sending them steadily can delay a real event whose cert isn't cached yet (the first after a restart or a PayPal cert change) until they stop; cached certs aren't affected.
- PayPal's signature covers the body only through its CRC32, so someone who captured a delivery could resend it within the 5-minute window with a different body that has the same CRC32. Before acting on an event in production (fulfilling an order, say), fetch the order or capture from PayPal's API and act on that, not on the webhook body.
- Every verified event gets 200, redeliveries included. The handler logs each event ID once, remembering the last 10,000 in memory; in production, record processed IDs in your database.

### The inbox (dev mode)

The inbox shows the last 25 events received while the app runs. Its API (`GET`/`DELETE` on the webhook route) exists only in dev mode and answers 403 to other websites' pages, even under an app-wide `cors()`. It also answers 403 unless the request's `Host` is `localhost`, `127.0.0.1` or `[::1]` (any port), so a DNS-rebinding page can't read it; open the app at one of those, not through a LAN IP, `host.docker.internal` or a tunnel hostname. Webhook delivery isn't affected.

### With `paypal init`

The CLI copies `server/*` to `server/webhooks/` and `client/*` to `client/shared/`, mounts `createWebhookRouter()` with the project's API base path and `CLIENT_STATIC_DIRECTORY`, and adds `PAYPAL_WEBHOOK_ID` to `.env.example`. It copies every file in those folders, so keep anything else out of them. `paypal init` doesn't follow a branch: it fetches the assets at the commit named in the source pin, [`scaffold-sources-pin.json`](scaffold-sources-pin.json) (or the copy bundled with the CLI when that can't be read), so a change here reaches `paypal init` only when the pin moves.

### Tests

The root `package.json` holds only the tools for the tests and checks. The tests are in `assets/webhooks/test/`. The type-check uses the v6 sample server's compiler options.

```sh
npm install
npm run typecheck
npm test
```

## Submit Issues & Feedback

To report a bug or request a feature for the PayPal Developer CLI:

* Go to [**New issue**](../../issues/new/choose) and choose **Bug Report** or **Feature Request**.
* Fill in the form. For a bug, include the exact command and flags you ran and the output of `paypal version`.
* Remove client secrets, access tokens and webhook URL query strings from anything you paste.
* Select **Submit new issue**.

This repository is not accepting pull requests at this time.
