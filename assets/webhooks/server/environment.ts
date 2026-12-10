/*
 * Which webhook features are on, from the app's environment:
 *   PAYPAL_WEBHOOK_ID          verify events PayPal sends for this webhook
 *   PAYPAL_DEV=1               dev mode, honoured only with
 *                              PAYPAL_ENVIRONMENT=sandbox and never with
 *                              NODE_ENV=production
 *   PAYPAL_DEV_WEBHOOK_SECRET  dev mode: the secret the PayPal Developer CLI signs with
 * `paypal dev` sets the three dev-mode variables.
 */

export function isPayPalWebhookIdSet(): boolean {
  return Boolean(process.env.PAYPAL_WEBHOOK_ID);
}

/** Dev mode accepts Simulator and CLI events, and serves the webhook inbox. */
export function isWebhookDevelopmentModeEnabled(): boolean {
  const { PAYPAL_DEV, PAYPAL_ENVIRONMENT, NODE_ENV } = process.env;
  return (
    PAYPAL_DEV === "1" &&
    isSandbox(PAYPAL_ENVIRONMENT) &&
    !isProduction(NODE_ENV)
  );
}

// the v6 sample reads PAYPAL_ENVIRONMENT case-insensitively, as "sandbox" or
// "production"
function isSandbox(environment: string | undefined): boolean {
  return environment?.toLowerCase() === "sandbox";
}

// case-insensitive, so NODE_ENV=Production also counts
function isProduction(nodeEnv: string | undefined): boolean {
  return nodeEnv?.toLowerCase() === "production";
}

/**
 * Warns at startup when TLS verification is off. It's what proves a webhook
 * cert comes from PayPal, so without it PayPal-signed events can be forged.
 */
export function warnAboutDisabledTlsVerification(): void {
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") {
    console.warn(
      "PayPal webhooks: NODE_TLS_REJECT_UNAUTHORIZED=0 turns off TLS verification, which is what proves a webhook cert is PayPal's, so PayPal-signed events can be forged. Unset it, or use NODE_EXTRA_CA_CERTS for a corporate proxy.",
    );
  }
}

/**
 * Warns at startup about dev settings that are set but have no effect, which
 * would otherwise only show up as rejected events. Never logs the secret.
 */
export function warnAboutIgnoredDevelopmentSettings(): void {
  const { PAYPAL_DEV, PAYPAL_DEV_WEBHOOK_SECRET, PAYPAL_ENVIRONMENT, NODE_ENV } =
    process.env;
  const devFlagSet = PAYPAL_DEV === "1";

  if (devFlagSet && isProduction(NODE_ENV)) {
    console.warn(
      "PayPal webhooks: PAYPAL_DEV=1 is ignored because NODE_ENV=production, so dev mode is off.",
    );
  } else if (devFlagSet && !isSandbox(PAYPAL_ENVIRONMENT)) {
    console.warn(
      "PayPal webhooks: PAYPAL_DEV=1 is ignored because PAYPAL_ENVIRONMENT isn't sandbox, so dev mode is off.",
    );
  }

  if (devFlagSet && !PAYPAL_DEV_WEBHOOK_SECRET) {
    console.warn(
      "PayPal webhooks: PAYPAL_DEV=1 is set without PAYPAL_DEV_WEBHOOK_SECRET, so events the PayPal Developer CLI sends won't verify. `paypal dev` sets both.",
    );
  } else if (!devFlagSet && PAYPAL_DEV_WEBHOOK_SECRET) {
    console.warn(
      "PayPal webhooks: PAYPAL_DEV_WEBHOOK_SECRET is set without PAYPAL_DEV=1, so dev mode is off and events the PayPal Developer CLI sends won't verify. `paypal dev` sets both.",
    );
  }
}
