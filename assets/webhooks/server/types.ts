/*
 * How a verified event was signed:
 * - paypal_sandbox_signed: by PayPal's sandbox, for your webhook ID
 * - paypal_live_signed: by PayPal's live environment, for your webhook ID
 * - paypal_simulator_signed: by PayPal's Webhooks Simulator (dev mode only)
 * - local_mock: by the PayPal Developer CLI's dev secret (dev mode only)
 */
export type EventFidelity =
  | "paypal_sandbox_signed"
  | "paypal_live_signed"
  | "paypal_simulator_signed"
  | "local_mock";

export type PayPalEnvironment = "sandbox" | "live";

/** The fields of a webhook event the handler reads. */
export interface WebhookEvent {
  id: string;
  event_type: string;
}

export interface InboxEvent {
  id: string;
  type: string;
  receivedAt: string;
  // the complete event, as received
  payload: WebhookEvent;
}
