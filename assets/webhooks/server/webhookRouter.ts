/*
 * PayPal webhook handler and dev-mode webhook inbox, for Express 5 on
 * Node.js 20.15+. Mount it before express.json(), which would consume the raw
 * body the handler verifies:
 *
 *   import { createWebhookRouter } from "./webhooks/webhookRouter";
 *   app.use(createWebhookRouter({ clientDirectory: "./client" }));
 *   app.use(express.json());
 *
 * The environment variables it reads are described in environment.ts.
 */
import express, { Router } from "express";
import type { NextFunction, Request, Response } from "express";

import {
  MAX_WEBHOOK_BODY_SIZE,
  RATE_LIMIT_WINDOW_MS,
  WEBHOOK_RATE_LIMIT,
} from "./constants.js";
import {
  isPayPalWebhookIdSet,
  isWebhookDevelopmentModeEnabled,
  warnAboutDisabledTlsVerification,
  warnAboutIgnoredDevelopmentSettings,
} from "./environment.js";
import {
  clearInboxEventsRouteHandler,
  listInboxEventsRouteHandler,
} from "./inboxEvents.js";
import { createWebhookAssistantPageHandler } from "./webhookAssistant.js";
import { logRejection, webhookRouteHandler } from "./webhookRouteHandler.js";

export interface WebhookRouterOptions {
  /** The webhook route is `{apiBasePath}/webhooks/events`. Default "/paypal-api". */
  apiBasePath?: string;
  /**
   * Folder of the HTML pages to add the webhook inbox to in dev mode. Omit it
   * to add the inbox's two tags to your pages yourself.
   */
  clientDirectory?: string;
  /** URL path those pages are served at. Default "/client". */
  clientMountPath?: string;
  /** URL of webhook-assistant.js. Default `{clientMountPath}/shared/webhook-assistant.js`. */
  assistantScriptUrl?: string;
}

export function createWebhookRouter({
  apiBasePath = "/paypal-api",
  clientDirectory,
  clientMountPath = "/client",
  assistantScriptUrl,
}: WebhookRouterOptions = {}): Router {
  warnAboutIgnoredDevelopmentSettings();
  warnAboutDisabledTlsVerification();
  const endpoint = `${trimTrailingSlash(apiBasePath)}/webhooks/events`;
  const router = Router();

  router.post(
    endpoint,
    skipUnless(() => isPayPalWebhookIdSet() || isWebhookDevelopmentModeEnabled()),
    limitRequestRate(),
    requireJsonContentType,
    // read raw, so the signature is checked against the exact bytes sent
    express.raw({ type: () => true, limit: MAX_WEBHOOK_BODY_SIZE }),
    webhookRouteHandler,
    answerBodyTooLarge,
  );

  // the webhook inbox's list and Clear all; dev mode only, since the list
  // includes payloads, and only for the app's own pages
  router.get(
    endpoint,
    skipUnless(isWebhookDevelopmentModeEnabled),
    refuseCrossOrigin,
    listInboxEventsRouteHandler,
  );
  router.delete(
    endpoint,
    skipUnless(isWebhookDevelopmentModeEnabled),
    refuseCrossOrigin,
    clearInboxEventsRouteHandler,
  );

  if (clientDirectory !== undefined) {
    const mountPath = trimTrailingSlash(clientMountPath);
    router.use(
      mountPath || "/",
      createWebhookAssistantPageHandler({
        clientDirectory,
        endpoint,
        scriptUrl:
          assistantScriptUrl ?? `${mountPath}/shared/webhook-assistant.js`,
      }),
    );
  }

  return router;
}

function trimTrailingSlash(urlPath: string): string {
  return urlPath.replace(/\/+$/, "");
}

// 403 for requests from other websites' pages, even under an app-wide cors().
// Browsers send Sec-Fetch-Site ("same-origin" for our pages, "none" for a
// typed URL); older ones send only Origin. curl sends neither and is allowed.
// A DNS-rebound page (evil.example re-resolved to 127.0.0.1) looks
// same-origin, so the Host must also be a loopback name or address.
function refuseCrossOrigin(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  const fetchSite = request.get("sec-fetch-site");
  const origin = request.get("origin");
  const crossOrigin = fetchSite
    ? fetchSite !== "same-origin" && fetchSite !== "none"
    : origin !== undefined && !isOwnOrigin(origin, request);
  if (crossOrigin || !isLoopbackHost(request)) {
    response
      .status(403)
      .json({ error: "The webhook inbox is only available to this app's pages" });
    return;
  }
  next();
}

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

// the Host header names a loopback name or address, on any port
function isLoopbackHost(request: Request): boolean {
  const host = request.get("host");
  try {
    return (
      host !== undefined &&
      LOOPBACK_HOSTNAMES.has(new URL(`http://${host}`).hostname)
    );
  } catch {
    return false;
  }
}

// compares scheme, host and port; request.protocol follows the app's
// `trust proxy` setting when TLS ends at a proxy
function isOwnOrigin(origin: string, request: Request): boolean {
  const host = request.get("host");
  try {
    return (
      host !== undefined &&
      new URL(origin).origin === new URL(`${request.protocol}://${host}`).origin
    );
  } catch {
    return false;
  }
}

// At most WEBHOOK_RATE_LIMIT requests per connecting IP a minute, counted in
// memory; all counts reset together each minute, or if the clock steps back.
// The first request refused in a minute is logged, not every one.
function limitRequestRate() {
  const requestCounts = new Map<string, number>();
  let windowStart = Date.now();
  return (request: Request, response: Response, next: NextFunction) => {
    const now = Date.now();
    if (now - windowStart >= RATE_LIMIT_WINDOW_MS || now < windowStart) {
      requestCounts.clear();
      windowStart = now;
    }
    // the socket's address, not request.ip: with `trust proxy` set, that comes
    // from X-Forwarded-For, which a sender can change on every request
    const client = request.socket.remoteAddress ?? "";
    const count = (requestCounts.get(client) ?? 0) + 1;
    requestCounts.set(client, count);
    if (count <= WEBHOOK_RATE_LIMIT) {
      next();
      return;
    }
    if (count === WEBHOOK_RATE_LIMIT + 1) {
      logRejection(
        request,
        429,
        `over ${WEBHOOK_RATE_LIMIT} requests a minute from one client; the rest this minute aren't logged`,
      );
    }
    response.status(429).json({ error: "Too many webhook requests" });
  };
}

// PayPal, the Webhooks Simulator and the CLI all send application/json; any
// other content type gets a logged 415 before the body is read
function requireJsonContentType(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  if (request.is("application/json")) {
    next();
    return;
  }
  logRejection(request, 415, "Content-Type isn't application/json");
  response.status(415).json({ error: "Webhook body must be application/json" });
}

// A body over MAX_WEBHOOK_BODY_SIZE gets a logged 413 rather than Express's
// HTML error page. PayPal keeps retrying such an event, so the log is how
// anyone finds out. Other errors go on to the app's error handler.
function answerBodyTooLarge(
  error: unknown,
  _request: Request,
  response: Response,
  next: NextFunction,
) {
  if ((error as { type?: unknown } | undefined)?.type !== "entity.too.large") {
    next(error);
    return;
  }
  console.error(
    `PayPal webhooks: rejected a webhook body over ${MAX_WEBHOOK_BODY_SIZE}, before verifying it. If PayPal sent it, raise MAX_WEBHOOK_BODY_SIZE in constants.ts.`,
  );
  response.status(413).json({ error: "Webhook body is too large" });
}

// skips the route, so Express answers 404, unless the condition holds
function skipUnless(condition: () => boolean) {
  return (_request: Request, _response: Response, next: NextFunction) => {
    if (condition()) {
      next();
    } else {
      next("route");
    }
  };
}
