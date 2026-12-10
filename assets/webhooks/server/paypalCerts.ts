/*
 * Fetches the certs PayPal signs webhooks with. The cert URL comes from the
 * request, so it's only fetched from PayPal's own hosts, and only so often.
 */
import {
  CERT_FETCH_LIMIT,
  CERT_FETCH_TIMEOUT_MS,
  CERT_FETCH_WINDOW_MS,
  CERT_PATH,
  TRUSTED_CERT_HOSTS,
} from "./constants.js";
import type { PayPalEnvironment } from "./types.js";

export interface TrustedCertUrl {
  url: string;
  // which PayPal environment the host serves
  environment: PayPalEnvironment;
}

// fetched certs, by URL; only certs PayPal actually served are kept
const certCache = new Map<string, string>();
// fetches in progress, so events naming the same cert share one fetch
const certFetches = new Map<string, Promise<string | undefined>>();
// start times of the uncached fetches in the current window, oldest first
const recentCertFetches: number[] = [];
let lastCertFetchLimitWarning = -Infinity;

/**
 * Returns the cert URL if it's on PayPal's hosts and cert path, else undefined.
 * Without it, a forger could point at their own cert, or at internal URLs.
 * TLS to the host is what proves the cert is PayPal's: never turn it off.
 * The URL is rebuilt from host and path, so each cert has one cache entry.
 */
export function trustedCertUrl(certUrl: string): TrustedCertUrl | undefined {
  let url: URL;
  try {
    url = new URL(certUrl);
  } catch {
    return undefined;
  }

  const { protocol, hostname, pathname } = url;
  const environment = TRUSTED_CERT_HOSTS.get(hostname);
  if (protocol !== "https:" || !environment || !CERT_PATH.test(pathname)) {
    return undefined;
  }
  return { url: `https://${hostname}${pathname}`, environment };
}

/** Returns the cert at a trusted URL, or undefined if it can't be had. */
export async function getCert(certUrl: string): Promise<string | undefined> {
  const cached = certCache.get(certUrl);
  if (cached) {
    return cached;
  }
  const inProgress = certFetches.get(certUrl);
  if (inProgress) {
    return inProgress;
  }
  if (!takeCertFetchSlot()) {
    return undefined;
  }

  const fetching = fetchCert(certUrl).finally(() => {
    certFetches.delete(certUrl);
  });
  certFetches.set(certUrl, fetching);
  return fetching;
}

// Any request can name a new CERT-* path, so uncached fetches are limited to
// CERT_FETCH_LIMIT per window. Real events need about one per cert, since
// certs stay cached; past the limit, PayPal retries. Failures aren't cached:
// forged paths never repeat, so a failure cache would only grow.
function takeCertFetchSlot(): boolean {
  const now = Date.now();
  while (
    recentCertFetches.length > 0 &&
    recentCertFetches[0] <= now - CERT_FETCH_WINDOW_MS
  ) {
    recentCertFetches.shift();
  }
  if (recentCertFetches.length < CERT_FETCH_LIMIT) {
    recentCertFetches.push(now);
    return true;
  }

  if (now - lastCertFetchLimitWarning >= CERT_FETCH_WINDOW_MS) {
    lastCertFetchLimitWarning = now;
    console.warn(
      `PayPal webhooks: over ${CERT_FETCH_LIMIT} PayPal cert fetches in a minute, so events naming an uncached cert are rejected until it passes; PayPal retries real ones. This usually means forged events are being sent.`,
    );
  }
  return false;
}

async function fetchCert(certUrl: string): Promise<string | undefined> {
  try {
    const response = await fetch(certUrl, {
      // PayPal serves certs directly; a redirect could lead away from its hosts
      redirect: "error",
      signal: AbortSignal.timeout(CERT_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      // an unread body would hold the connection open
      await response.body?.cancel();
      return undefined;
    }
    const cert = await response.text();
    // an empty body isn't a cert, so it isn't cached
    if (!cert) {
      return undefined;
    }
    certCache.set(certUrl, cert);
    return cert;
  } catch {
    return undefined;
  }
}
