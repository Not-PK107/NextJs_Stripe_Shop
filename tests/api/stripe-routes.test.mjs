import test from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";
import { POST as createCheckoutSessionPOST } from "../../src/app/api/stripe/create-checkout-session/route.js";
import { POST as webhookPOST } from "../../src/app/api/stripe/webhook/route.js";
import { GET as sessionStatusGET } from "../../src/app/api/stripe/session-status/route.js";
import {
  getPendingOrder,
  getVerifiedOrder,
  savePendingOrder,
} from "../../src/lib/order-store.js";

const VALID_CUSTOMER = {
  fullName: "Aarav Sharma",
  email: "aarav@example.com",
  phone: "9876543210",
  addressLine1: "42 Indiranagar 100 Feet Road",
  addressLine2: "",
  city: "Bengaluru",
  state: "Karnataka",
  postalCode: "560038",
  notes: "",
};

const VALID_ITEMS = [{ variantId: "var_riser_standard", quantity: 1 }]; // 5499 INR

async function withRouteTestEnv(mockFactory, fn) {
  const prevSecret = process.env.STRIPE_SECRET_KEY;
  const prevWebhook = process.env.STRIPE_WEBHOOK_SECRET;
  const prevBaseUrl = process.env.APP_BASE_URL;
  const prevBackend = process.env.STRIPE_STORE_BACKEND;
  const prevFactory = globalThis.__mockStripeFactory;

  try {
    process.env.STRIPE_SECRET_KEY = "sk_test_mock_secret_123";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_mock_secret_123";
    process.env.APP_BASE_URL = "http://localhost:3000";
    process.env.STRIPE_STORE_BACKEND = "memory";
    delete globalThis.__shopVerifiedStripeStore;
    globalThis.__mockStripeFactory = mockFactory;
    return await fn();
  } finally {
    if (prevSecret === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = prevSecret;
    if (prevWebhook === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
    else process.env.STRIPE_WEBHOOK_SECRET = prevWebhook;
    if (prevBaseUrl === undefined) delete process.env.APP_BASE_URL;
    else process.env.APP_BASE_URL = prevBaseUrl;
    if (prevBackend === undefined) delete process.env.STRIPE_STORE_BACKEND;
    else process.env.STRIPE_STORE_BACKEND = prevBackend;
    if (prevFactory === undefined) delete globalThis.__mockStripeFactory;
    else globalThis.__mockStripeFactory = prevFactory;
    delete globalThis.__shopVerifiedStripeStore;
  }
}

test("POST /api/stripe/create-checkout-session rejects malformed JSON, invalid customer, invalid cart, and missing credentials", async () => {
  await withRouteTestEnv(null, async () => {
    const badJson = await createCheckoutSessionPOST(
      new Request("http://localhost:3000/api/stripe/create-checkout-session", {
        method: "POST",
        body: "{not-json",
      })
    );
    assert.equal(badJson.status, 400);

    const badCustomer = await createCheckoutSessionPOST(
      new Request("http://localhost:3000/api/stripe/create-checkout-session", {
        method: "POST",
        body: JSON.stringify({ customer: { fullName: "A" }, items: VALID_ITEMS }),
      })
    );
    assert.equal(badCustomer.status, 400);

    const badCart = await createCheckoutSessionPOST(
      new Request("http://localhost:3000/api/stripe/create-checkout-session", {
        method: "POST",
        body: JSON.stringify({ customer: VALID_CUSTOMER, items: [] }),
      })
    );
    assert.equal(badCart.status, 400);

    delete process.env.STRIPE_SECRET_KEY;
    const missingCreds = await createCheckoutSessionPOST(
      new Request("http://localhost:3000/api/stripe/create-checkout-session", {
        method: "POST",
        body: JSON.stringify({ customer: VALID_CUSTOMER, items: VALID_ITEMS }),
      })
    );
    assert.equal(missingCreds.status, 503);
  });
});

test("POST /api/stripe/create-checkout-session creates authoritative session ignoring client-tampered prices", async () => {
  let capturedSessionParams = null;

  await withRouteTestEnv(
    () => ({
      checkout: {
        sessions: {
          create: async (params) => {
            capturedSessionParams = params;
            return {
              id: "cs_test_authoritative_001",
              url: "https://checkout.stripe.com/c/pay/cs_test_authoritative_001",
            };
          },
        },
      },
    }),
    async () => {
      const res = await createCheckoutSessionPOST(
        new Request("http://localhost:3000/api/stripe/create-checkout-session", {
          method: "POST",
          body: JSON.stringify({
            customer: VALID_CUSTOMER,
            items: [
              {
                variantId: "var_riser_standard",
                quantity: 1,
                unitPrice: 1, // tampered client price — must be ignored
                totalAmount: 1,
              },
            ],
            totalAmount: 1,
          }),
        })
      );

      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.ok, true);
      assert.equal(data.sessionId, "cs_test_authoritative_001");
      assert.equal(
        data.url,
        "https://checkout.stripe.com/c/pay/cs_test_authoritative_001"
      );
      assert.equal(data.summary.totalAmount, 5499);

      // Verify Stripe SDK received authoritative price in paise (549900)
      assert.equal(
        capturedSessionParams.line_items[0].price_data.unit_amount,
        549900
      );
      assert.equal(capturedSessionParams.line_items[0].price_data.currency, "inr");
      assert.equal(
        capturedSessionParams.success_url,
        "http://localhost:3000/order-success?session_id={CHECKOUT_SESSION_ID}"
      );
      assert.equal(
        capturedSessionParams.cancel_url,
        "http://localhost:3000/checkout?cancelled=true&session_id={CHECKOUT_SESSION_ID}"
      );

      const pending = await getPendingOrder("cs_test_authoritative_001");
      assert.equal(pending?.amountInPaise, 549900);
    }
  );
});

test("POST /api/stripe/webhook verifies signature, reconciles checkout.session.completed, handles failures, and deduplicates", async () => {
  const realStripe = new Stripe("sk_test_mock_secret_123");

  await withRouteTestEnv(
    () => ({
      webhooks: {
        constructEvent: (rawBody, signature, secret) =>
          realStripe.webhooks.constructEvent(rawBody, signature, secret),
      },
    }),
    async () => {
      // Missing signature -> 400
      const missingSig = await webhookPOST(
        new Request("http://localhost:3000/api/stripe/webhook", {
          method: "POST",
          body: JSON.stringify({ id: "evt_1" }),
        })
      );
      assert.equal(missingSig.status, 400);

      // Invalid signature -> 400
      const invalidSig = await webhookPOST(
        new Request("http://localhost:3000/api/stripe/webhook", {
          method: "POST",
          headers: { "stripe-signature": "t=123,v1=bad_sig" },
          body: JSON.stringify({ id: "evt_1" }),
        })
      );
      assert.equal(invalidSig.status, 400);

      // Seed pending order
      await savePendingOrder({
        stripeSessionId: "cs_test_wh_001",
        amountInPaise: 219900,
        currencyCode: "INR",
        totalQuantity: 1,
        subtotalAmount: 2199,
        shippingAmount: 0,
        totalAmount: 2199,
        items: [{ variantId: "var_riser_standard", quantity: 1 }],
        customer: VALID_CUSTOMER,
      });

      const completedPayload = JSON.stringify({
        id: "evt_completed_001",
        type: "checkout.session.completed",
        data: {
          object: {
            id: "cs_test_wh_001",
            payment_status: "paid",
            status: "complete",
            amount_total: 219900,
            currency: "inr",
            payment_intent: "pi_test_wh_001",
            payment_method_types: ["card"],
          },
        },
      });
      const validHeader = realStripe.webhooks.generateTestHeaderString({
        payload: completedPayload,
        secret: "whsec_test_mock_secret_123",
      });

      const firstRes = await webhookPOST(
        new Request("http://localhost:3000/api/stripe/webhook", {
          method: "POST",
          headers: { "stripe-signature": validHeader },
          body: completedPayload,
        })
      );
      assert.equal(firstRes.status, 200);
      const firstBody = await firstRes.json();
      assert.equal(firstBody.ok, true);
      assert.equal(firstBody.reconciled, true);

      const verified = await getVerifiedOrder("cs_test_wh_001");
      assert.equal(verified?.status, "paid");
      assert.equal(verified?.stripePaymentIntentId, "pi_test_wh_001");

      // Duplicate webhook event -> 200 idempotent duplicate: true
      const dupRes = await webhookPOST(
        new Request("http://localhost:3000/api/stripe/webhook", {
          method: "POST",
          headers: { "stripe-signature": validHeader },
          body: completedPayload,
        })
      );
      assert.equal(dupRes.status, 200);
      const dupBody = await dupRes.json();
      assert.equal(dupBody.ok, true);
      assert.equal(dupBody.duplicate, true);

      // Async payment failed / expired session handling
      await savePendingOrder({
        stripeSessionId: "cs_test_wh_fail",
        amountInPaise: 219900,
        currencyCode: "INR",
      });
      const failPayload = JSON.stringify({
        id: "evt_fail_001",
        type: "checkout.session.async_payment_failed",
        data: {
          object: {
            id: "cs_test_wh_fail",
            payment_intent: "pi_test_wh_fail",
          },
        },
      });
      const failHeader = realStripe.webhooks.generateTestHeaderString({
        payload: failPayload,
        secret: "whsec_test_mock_secret_123",
      });
      const failRes = await webhookPOST(
        new Request("http://localhost:3000/api/stripe/webhook", {
          method: "POST",
          headers: { "stripe-signature": failHeader },
          body: failPayload,
        })
      );
      assert.equal(failRes.status, 200);
      assert.equal(await getVerifiedOrder("cs_test_wh_fail"), null);
      const failedPending = await getPendingOrder("cs_test_wh_fail");
      assert.equal(failedPending?.paymentStatus, "failed");
    }
  );
});

test("GET /api/stripe/session-status verifies payment status with Stripe and never falsely confirms unpaid sessions", async () => {
  await withRouteTestEnv(
    () => ({
      checkout: {
        sessions: {
          retrieve: async (sessionId) => {
            if (sessionId === "cs_test_unpaid") {
              return {
                id: "cs_test_unpaid",
                payment_status: "unpaid",
                status: "open",
                payment_intent: null,
              };
            }
            if (sessionId === "cs_test_expired") {
              return {
                id: "cs_test_expired",
                payment_status: "unpaid",
                status: "expired",
                payment_intent: null,
              };
            }
            return {
              id: "cs_test_paid_001",
              payment_status: "paid",
              status: "complete",
              amount_total: 219900,
              currency: "inr",
              payment_intent: { id: "pi_paid_001", status: "succeeded" },
              payment_method_types: ["card"],
            };
          },
        },
      },
    }),
    async () => {
      // Unpaid session must NOT be marked as paid
      const unpaidRes = await sessionStatusGET(
        new Request(
          "http://localhost:3000/api/stripe/session-status?session_id=cs_test_unpaid"
        )
      );
      assert.equal(unpaidRes.status, 200);
      const unpaidData = await unpaidRes.json();
      assert.equal(unpaidData.status, "pending");
      assert.equal(unpaidData.order, undefined);
      assert.equal(await getVerifiedOrder("cs_test_unpaid"), null);

      // Expired session must NOT be marked as paid
      const expiredRes = await sessionStatusGET(
        new Request(
          "http://localhost:3000/api/stripe/session-status?session_id=cs_test_expired"
        )
      );
      assert.equal(expiredRes.status, 200);
      const expiredData = await expiredRes.json();
      assert.equal(expiredData.status, "expired");

      // Paid session reconciles with pending order and sets receipt cookie
      await savePendingOrder({
        stripeSessionId: "cs_test_paid_001",
        amountInPaise: 219900,
        currencyCode: "INR",
        totalQuantity: 1,
        subtotalAmount: 2199,
        shippingAmount: 0,
        totalAmount: 2199,
        items: [{ variantId: "var_riser_standard", quantity: 1 }],
        customer: VALID_CUSTOMER,
      });

      const paidRes = await sessionStatusGET(
        new Request(
          "http://localhost:3000/api/stripe/session-status?session_id=cs_test_paid_001"
        )
      );
      assert.equal(paidRes.status, 200);
      const paidData = await paidRes.json();
      assert.equal(paidData.ok, true);
      assert.equal(paidData.status, "paid");
      assert.equal(paidData.order.stripeSessionId, "cs_test_paid_001");
      assert.equal(paidData.order.totalAmount, 2199);
      assert.ok(paidRes.headers.get("set-cookie"));
    }
  );
});

test("POST /api/stripe/create-checkout-session rejects out-of-stock variants, oversized payloads, and sanitizes Stripe auth errors", async () => {
  await withRouteTestEnv(
    () => ({
      checkout: {
        sessions: {
          create: async () => {
            const err = new Error("Invalid API Key provided: sk_test_secret");
            err.type = "StripeAuthenticationError";
            throw err;
          },
        },
      },
    }),
    async () => {
      // Out-of-stock variant
      const soldOutRes = await createCheckoutSessionPOST(
        new Request("http://localhost:3000/api/stripe/create-checkout-session", {
          method: "POST",
          body: JSON.stringify({
            customer: VALID_CUSTOMER,
            items: [{ variantId: "var_throw_oversized", quantity: 1 }],
          }),
        })
      );
      assert.equal(soldOutRes.status, 400);
      const soldOutBody = await soldOutRes.json();
      assert.match(soldOutBody.error, /out of stock/i);

      // Oversized payload (> 64KB)
      const largeRes = await createCheckoutSessionPOST(
        new Request("http://localhost:3000/api/stripe/create-checkout-session", {
          method: "POST",
          body: JSON.stringify({
            customer: VALID_CUSTOMER,
            items: VALID_ITEMS,
            padding: "a".repeat(70 * 1024),
          }),
        })
      );
      assert.equal(largeRes.status, 413);

      // StripeAuthenticationError returns sanitized 401 without leaking key
      const authErrRes = await createCheckoutSessionPOST(
        new Request("http://localhost:3000/api/stripe/create-checkout-session", {
          method: "POST",
          body: JSON.stringify({
            customer: VALID_CUSTOMER,
            items: VALID_ITEMS,
          }),
        })
      );
      assert.equal(authErrRes.status, 401);
      const authErrBody = await authErrRes.json();
      assert.doesNotMatch(authErrBody.error, /sk_test/);
    }
  );
});

test("POST /api/stripe/webhook handles unpaid completed sessions, async_payment_succeeded, expired, amount mismatch, and unknown events", async () => {
  const realStripe = new Stripe("sk_test_mock_secret_123");

  await withRouteTestEnv(
    () => ({
      webhooks: {
        constructEvent: (rawBody, signature, secret) =>
          realStripe.webhooks.constructEvent(rawBody, signature, secret),
      },
    }),
    async () => {
      const sign = (payloadObj) => {
        const raw = JSON.stringify(payloadObj);
        return {
          raw,
          sig: realStripe.webhooks.generateTestHeaderString({
            payload: raw,
            secret: "whsec_test_mock_secret_123",
          }),
        };
      };

      // 1. checkout.session.completed with payment_status: "unpaid" (async pending) must NOT mark paid
      await savePendingOrder({
        stripeSessionId: "cs_test_async_pending",
        amountInPaise: 549900,
        currencyCode: "INR",
        totalQuantity: 1,
        subtotalAmount: 5499,
        shippingAmount: 0,
        totalAmount: 5499,
        items: [{ variantId: "var_riser_standard", quantity: 1 }],
        customer: VALID_CUSTOMER,
      });

      const pendingEvt = sign({
        id: "evt_async_pending",
        type: "checkout.session.completed",
        data: {
          object: {
            id: "cs_test_async_pending",
            payment_status: "unpaid",
            status: "complete",
            amount_total: 549900,
            currency: "inr",
          },
        },
      });
      const pendingRes = await webhookPOST(
        new Request("http://localhost:3000/api/stripe/webhook", {
          method: "POST",
          headers: { "stripe-signature": pendingEvt.sig },
          body: pendingEvt.raw,
        })
      );
      assert.equal(pendingRes.status, 200);
      const pendingBody = await pendingRes.json();
      assert.equal(pendingBody.awaitingAsyncPayment, true);
      assert.equal(await getVerifiedOrder("cs_test_async_pending"), null);

      // 2. checkout.session.async_payment_succeeded reconciles the pending order
      const asyncSuccessEvt = sign({
        id: "evt_async_success",
        type: "checkout.session.async_payment_succeeded",
        data: {
          object: {
            id: "cs_test_async_pending",
            payment_status: "paid",
            status: "complete",
            amount_total: 549900,
            currency: "inr",
            payment_intent: "pi_async_123",
            payment_method_types: ["sepa_debit"],
          },
        },
      });
      const asyncSuccessRes = await webhookPOST(
        new Request("http://localhost:3000/api/stripe/webhook", {
          method: "POST",
          headers: { "stripe-signature": asyncSuccessEvt.sig },
          body: asyncSuccessEvt.raw,
        })
      );
      assert.equal(asyncSuccessRes.status, 200);
      const asyncVerified = await getVerifiedOrder("cs_test_async_pending");
      assert.equal(asyncVerified?.status, "paid");
      assert.equal(asyncVerified?.paymentMethod, "sepa_debit");

      // 3. checkout.session.expired marks pending order expired and NOT paid
      await savePendingOrder({
        stripeSessionId: "cs_test_expired_wh",
        amountInPaise: 549900,
        currencyCode: "INR",
      });
      const expiredEvt = sign({
        id: "evt_expired_1",
        type: "checkout.session.expired",
        data: { object: { id: "cs_test_expired_wh" } },
      });
      const expiredRes = await webhookPOST(
        new Request("http://localhost:3000/api/stripe/webhook", {
          method: "POST",
          headers: { "stripe-signature": expiredEvt.sig },
          body: expiredEvt.raw,
        })
      );
      assert.equal(expiredRes.status, 200);
      assert.equal(await getVerifiedOrder("cs_test_expired_wh"), null);
      assert.equal(
        (await getPendingOrder("cs_test_expired_wh"))?.paymentStatus,
        "expired"
      );

      // 4. Amount mismatch between webhook session and pending order -> 400
      await savePendingOrder({
        stripeSessionId: "cs_test_mismatch",
        amountInPaise: 549900,
        currencyCode: "INR",
        totalQuantity: 1,
        subtotalAmount: 5499,
        shippingAmount: 0,
        totalAmount: 5499,
        items: [{ variantId: "var_riser_standard", quantity: 1 }],
        customer: VALID_CUSTOMER,
      });
      const mismatchEvt = sign({
        id: "evt_mismatch_1",
        type: "checkout.session.completed",
        data: {
          object: {
            id: "cs_test_mismatch",
            payment_status: "paid",
            status: "complete",
            amount_total: 100, // mismatched
            currency: "inr",
            payment_intent: "pi_mismatch_1",
          },
        },
      });
      const mismatchRes = await webhookPOST(
        new Request("http://localhost:3000/api/stripe/webhook", {
          method: "POST",
          headers: { "stripe-signature": mismatchEvt.sig },
          body: mismatchEvt.raw,
        })
      );
      assert.equal(mismatchRes.status, 400);
      assert.equal(await getVerifiedOrder("cs_test_mismatch"), null);

      // 5. Unrelated Stripe event type is acknowledged and ignored
      const ignoredEvt = sign({
        id: "evt_ignored_1",
        type: "customer.created",
        data: { object: { id: "cus_123" } },
      });
      const ignoredRes = await webhookPOST(
        new Request("http://localhost:3000/api/stripe/webhook", {
          method: "POST",
          headers: { "stripe-signature": ignoredEvt.sig },
          body: ignoredEvt.raw,
        })
      );
      assert.equal(ignoredRes.status, 200);
      assert.equal((await ignoredRes.json()).ignored, true);
    }
  );
});

test("GET /api/stripe/session-status handles missing session_id, failed payment_intent, missing pending order, and amount mismatch", async () => {
  await withRouteTestEnv(
    () => ({
      checkout: {
        sessions: {
          retrieve: async (sessionId) => {
            if (sessionId === "cs_test_pi_failed") {
              return {
                id: "cs_test_pi_failed",
                payment_status: "unpaid",
                status: "open",
                payment_intent: {
                  id: "pi_failed_1",
                  last_payment_error: { message: "Your card was declined." },
                },
              };
            }
            if (sessionId === "cs_test_no_pending") {
              return {
                id: "cs_test_no_pending",
                payment_status: "paid",
                status: "complete",
                amount_total: 549900,
                currency: "inr",
                payment_intent: "pi_no_pending",
              };
            }
            return {
              id: "cs_test_amt_mismatch",
              payment_status: "paid",
              status: "complete",
              amount_total: 100,
              currency: "inr",
              payment_intent: "pi_mismatch",
            };
          },
        },
      },
    }),
    async () => {
      const missingParam = await sessionStatusGET(
        new Request("http://localhost:3000/api/stripe/session-status")
      );
      assert.equal(missingParam.status, 400);

      const failedRes = await sessionStatusGET(
        new Request(
          "http://localhost:3000/api/stripe/session-status?session_id=cs_test_pi_failed"
        )
      );
      assert.equal(failedRes.status, 200);
      const failedBody = await failedRes.json();
      assert.equal(failedBody.status, "failed");
      assert.match(failedBody.reason, /declined/i);

      const noPendingRes = await sessionStatusGET(
        new Request(
          "http://localhost:3000/api/stripe/session-status?session_id=cs_test_no_pending"
        )
      );
      assert.equal(noPendingRes.status, 404);

      await savePendingOrder({
        stripeSessionId: "cs_test_amt_mismatch",
        amountInPaise: 549900,
        currencyCode: "INR",
        totalQuantity: 1,
        subtotalAmount: 5499,
        shippingAmount: 0,
        totalAmount: 5499,
        items: [{ variantId: "var_riser_standard", quantity: 1 }],
        customer: VALID_CUSTOMER,
      });

      const mismatchRes = await sessionStatusGET(
        new Request(
          "http://localhost:3000/api/stripe/session-status?session_id=cs_test_amt_mismatch"
        )
      );
      assert.equal(mismatchRes.status, 400);
    }
  );
});
