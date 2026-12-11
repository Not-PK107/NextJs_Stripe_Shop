import test from "node:test";
import assert from "node:assert/strict";
import { POST as assistantPOST } from "../../src/app/api/assistant/route.js";

async function withGroqEnv(mockFetch, fn) {
  const prevKey = process.env.GROQ_API_KEY;
  const prevModel = process.env.GROQ_MODEL;
  const prevFetch = globalThis.fetch;

  try {
    process.env.GROQ_API_KEY = "gsk_test_mock_groq_key_123";
    process.env.GROQ_MODEL = "llama-3.3-70b-versatile";
    if (mockFetch) {
      globalThis.fetch = mockFetch;
    }
    return await fn();
  } finally {
    if (prevKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = prevKey;
    if (prevModel === undefined) delete process.env.GROQ_MODEL;
    else process.env.GROQ_MODEL = prevModel;
    globalThis.fetch = prevFetch;
  }
}

test("POST /api/assistant validates input, handles missing/placeholder GROQ_API_KEY, oversized payloads, and upstream Groq errors", async () => {
  await withGroqEnv(null, async () => {
    const emptyRes = await assistantPOST(
      new Request("http://localhost:3000/api/assistant", {
        method: "POST",
        body: JSON.stringify({ messages: [] }),
      })
    );
    assert.equal(emptyRes.status, 400);

    const badRoleRes = await assistantPOST(
      new Request("http://localhost:3000/api/assistant", {
        method: "POST",
        body: JSON.stringify({
          messages: [{ role: "system", content: "hack" }],
        }),
      })
    );
    assert.equal(badRoleRes.status, 400);

    const lastAssistantRes = await assistantPOST(
      new Request("http://localhost:3000/api/assistant", {
        method: "POST",
        body: JSON.stringify({
          messages: [{ role: "assistant", content: "Hello" }],
        }),
      })
    );
    assert.equal(lastAssistantRes.status, 400);

    const oversizedRes = await assistantPOST(
      new Request("http://localhost:3000/api/assistant", {
        method: "POST",
        body: JSON.stringify({
          messages: [{ role: "user", content: "hi" }],
          padding: "x".repeat(70 * 1024),
        }),
      })
    );
    assert.equal(oversizedRes.status, 413);

    process.env.GROQ_API_KEY = "your_groq_api_key";
    const placeholderKeyRes = await assistantPOST(
      new Request("http://localhost:3000/api/assistant", {
        method: "POST",
        body: JSON.stringify({
          messages: [{ role: "user", content: "Show products under 5000" }],
        }),
      })
    );
    assert.equal(placeholderKeyRes.status, 503);

    delete process.env.GROQ_API_KEY;
    const missingKeyRes = await assistantPOST(
      new Request("http://localhost:3000/api/assistant", {
        method: "POST",
        body: JSON.stringify({
          messages: [{ role: "user", content: "Show products under 5000" }],
        }),
      })
    );
    assert.equal(missingKeyRes.status, 503);
  });

  // Upstream 401 from Groq is sanitized to 502 without leaking key
  await withGroqEnv(async () => {
    return new Response(
      JSON.stringify({ error: { message: "Invalid API Key: gsk_test_mock" } }),
      { status: 401, headers: { "Content-Type": "application/json" } }
    );
  }, async () => {
    const res = await assistantPOST(
      new Request("http://localhost:3000/api/assistant", {
        method: "POST",
        body: JSON.stringify({
          messages: [{ role: "user", content: "Show products" }],
        }),
      })
    );
    assert.equal(res.status, 502);
    const data = await res.json();
    assert.doesNotMatch(data.error, /gsk_test/);
  });

  // Upstream 429 rate limit
  await withGroqEnv(async () => {
    return new Response(
      JSON.stringify({ error: { message: "Rate limit exceeded" } }),
      { status: 429, headers: { "Content-Type": "application/json" } }
    );
  }, async () => {
    const res = await assistantPOST(
      new Request("http://localhost:3000/api/assistant", {
        method: "POST",
        body: JSON.stringify({
          messages: [{ role: "user", content: "Show products" }],
        }),
      })
    );
    assert.equal(res.status, 429);
  });
});

test("POST /api/assistant executes Groq tool calls deterministically, preserves context, and supports browser-supplied catalogProducts", async () => {
  const capturedPayloads = [];
  let callIndex = 0;

  await withGroqEnv(async (url, init) => {
    assert.equal(url, "https://api.groq.com/openai/v1/chat/completions");
    const body = JSON.parse(init.body);
    capturedPayloads.push(body);
    callIndex += 1;

    if (callIndex === 1) {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "call_filter_1",
                    type: "function",
                    function: {
                      name: "filterProducts",
                      arguments: JSON.stringify({ maxPrice: 5000, sort: "PRICE_ASC" }),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (callIndex === 2) {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: "assistant",
                content: "Here are the products available under ₹5,000.",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (callIndex === 3) {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "call_compare_1",
                    type: "function",
                    function: {
                      name: "compareProducts",
                      arguments: JSON.stringify({
                        productIds: ["prod_machined_pen", "prod_stoneware_carafe"],
                      }),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              role: "assistant",
              content:
                "The Matte Stoneware Water Carafe is ₹1,699 while the Precision Brass Rollerball Pen is ₹1,999.",
            },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }, async () => {
    const res1 = await assistantPOST(
      new Request("http://localhost:3000/api/assistant", {
        method: "POST",
        body: JSON.stringify({
          messages: [{ role: "user", content: "Show me products under ₹5,000." }],
        }),
      })
    );
    assert.equal(res1.status, 200);
    const data1 = await res1.json();
    assert.equal(data1.ok, true);
    assert.equal(data1.model, "llama-3.3-70b-versatile");
    assert.ok(Array.isArray(data1.products) && data1.products.length > 0);
    assert.ok(data1.products.every((p) => p.priceAmount <= 5000));

    const toolMsg = capturedPayloads[1].messages.find((m) => m.role === "tool");
    assert.ok(toolMsg);
    assert.ok(JSON.parse(toolMsg.content).count > 0);

    const res2 = await assistantPOST(
      new Request("http://localhost:3000/api/assistant", {
        method: "POST",
        body: JSON.stringify({
          messages: [
            { role: "user", content: "Show me products under ₹5,000." },
            { role: "assistant", content: data1.reply },
            { role: "user", content: "Compare the first two products." },
          ],
          context: {
            currentProductHandle: "arc-led-task-lamp",
            lastProductIds: ["prod_machined_pen", "prod_stoneware_carafe"],
          },
        }),
      })
    );
    assert.equal(res2.status, 200);
    const data2 = await res2.json();
    assert.equal(data2.ok, true);
    assert.equal(data2.products.length, 2);

    const systemPrompt = capturedPayloads[2].messages[0].content;
    assert.match(systemPrompt, /Arc LED Task Lamp/);
    assert.match(systemPrompt, /Precision Brass Rollerball Pen/);
  });
});
