import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { MAX_PROCESSED_EVENT_IDS } from "../assets/webhooks/server/constants.js";
import { forLog, recordEvent } from "../assets/webhooks/server/webhookRouteHandler.js";

describe("values written to the log", () => {
  it("lose line breaks and control characters, so they can't fake a log line", () => {
    assert.equal(
      forLog("PAYMENT.CAPTURE.COMPLETED\nReceived verified webhook event (paypal): FAKE"),
      "PAYMENT.CAPTURE.COMPLETEDReceived verified webhook event (paypal): FAKE",
    );
    assert.equal(forLog("WH-EVT-1\r\u001b[31m\u0085\u2028\u2029"), "WH-EVT-1[31m");
  });

  it("keep ordinary IDs and event types unchanged", () => {
    assert.equal(
      forLog("WH-7Y7254563A4550640-11V2185806837105M"),
      "WH-7Y7254563A4550640-11V2185806837105M",
    );
    assert.equal(forLog("CUSTOMER.MERCHANT-BALANCE.CHANGED"), "CUSTOMER.MERCHANT-BALANCE.CHANGED");
  });
});

describe("processed event IDs", () => {
  it("spot a redelivery", () => {
    assert.equal(recordEvent("WH-EVT-ONCE"), true);
    assert.equal(recordEvent("WH-EVT-ONCE"), false);
  });

  it(`keep only the most recent ${MAX_PROCESSED_EVENT_IDS}, forgetting the oldest first`, () => {
    for (let index = 0; index <= MAX_PROCESSED_EVENT_IDS; index += 1) {
      recordEvent(`WH-EVT-BOUND-${index}`);
    }
    // the newest is still remembered; the first one was forgotten
    assert.equal(recordEvent(`WH-EVT-BOUND-${MAX_PROCESSED_EVENT_IDS}`), false);
    assert.equal(recordEvent("WH-EVT-BOUND-0"), true);
  });
});
