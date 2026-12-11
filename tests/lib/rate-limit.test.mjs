import test from "node:test";
import assert from "node:assert/strict";
import { enforceRateLimit } from "../../src/lib/rate-limit.js";

test("enforceRateLimit bypasses enforcement under node --test unless enforceInTests is true", () => {
  const req = new Request("http://localhost:3000/api/test", {
    headers: { "x-forwarded-for": "203.0.113.10" },
  });

  for (let i = 0; i < 5; i += 1) {
    const res = enforceRateLimit(req, {
      keyPrefix: "bypass-test",
      limit: 1,
      windowMs: 60000,
    });
    assert.equal(res.ok, true);
  }
});

test("enforceRateLimit enforces per-IP limits, isolates prefixes, and returns 429 with Retry-After", async () => {
  delete globalThis.__shopApiRateLimitStore;

  const ip1Req = new Request("http://localhost:3000/api/test", {
    headers: { "x-forwarded-for": "198.51.100.1, 10.0.0.1" },
  });
  const ip2Req = new Request("http://localhost:3000/api/test", {
    headers: { "x-real-ip": "198.51.100.2" },
  });
  const localReq = new Request("http://localhost:3000/api/test");

  // IP 1 hits limit of 2
  assert.equal(
    enforceRateLimit(ip1Req, {
      keyPrefix: "rl-test",
      limit: 2,
      windowMs: 60000,
      enforceInTests: true,
    }).ok,
    true
  );
  assert.equal(
    enforceRateLimit(ip1Req, {
      keyPrefix: "rl-test",
      limit: 2,
      windowMs: 60000,
      enforceInTests: true,
    }).ok,
    true
  );

  const blocked = enforceRateLimit(ip1Req, {
    keyPrefix: "rl-test",
    limit: 2,
    windowMs: 60000,
    enforceInTests: true,
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.response.status, 429);
  assert.ok(Number(blocked.response.headers.get("Retry-After")) >= 1);
  const body = await blocked.response.json();
  assert.equal(body.ok, false);

  // Different IP and fallback "local" IP are unaffected
  assert.equal(
    enforceRateLimit(ip2Req, {
      keyPrefix: "rl-test",
      limit: 2,
      windowMs: 60000,
      enforceInTests: true,
    }).ok,
    true
  );
  assert.equal(
    enforceRateLimit(localReq, {
      keyPrefix: "rl-test",
      limit: 2,
      windowMs: 60000,
      enforceInTests: true,
    }).ok,
    true
  );

  // Different keyPrefix for same IP is unaffected
  assert.equal(
    enforceRateLimit(ip1Req, {
      keyPrefix: "rl-other",
      limit: 2,
      windowMs: 60000,
      enforceInTests: true,
    }).ok,
    true
  );

  delete globalThis.__shopApiRateLimitStore;
});

test("enforceRateLimit resets counter after windowMs expires", async () => {
  delete globalThis.__shopApiRateLimitStore;
  const req = new Request("http://localhost:3000/api/test", {
    headers: { "x-real-ip": "192.0.2.55" },
  });

  assert.equal(
    enforceRateLimit(req, {
      keyPrefix: "rl-expiry",
      limit: 1,
      windowMs: 25,
      enforceInTests: true,
    }).ok,
    true
  );
  assert.equal(
    enforceRateLimit(req, {
      keyPrefix: "rl-expiry",
      limit: 1,
      windowMs: 25,
      enforceInTests: true,
    }).ok,
    false
  );

  await new Promise((resolve) => setTimeout(resolve, 40));

  assert.equal(
    enforceRateLimit(req, {
      keyPrefix: "rl-expiry",
      limit: 1,
      windowMs: 25,
      enforceInTests: true,
    }).ok,
    true
  );

  delete globalThis.__shopApiRateLimitStore;
});
