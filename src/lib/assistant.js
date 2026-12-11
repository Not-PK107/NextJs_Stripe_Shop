import "server-only";
import { DEFAULT_CATEGORIES, DEFAULT_PRODUCTS } from "@/lib/catalog";
import {
  compareProducts,
  filterProducts,
  formatProductForAssistant,
  getProductDetails,
  recommendProducts,
  searchProducts,
} from "@/lib/assistant-search";

const GROQ_CHAT_COMPLETIONS_URL =
  "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";
const GROQ_TIMEOUT_MS = 25000;
const MAX_TOOL_ROUNDS = 4;
const MAX_RETURNED_PRODUCTS = 6;

export function getGroqConfig() {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (
    !apiKey ||
    apiKey.includes("your_groq_api_key") ||
    apiKey.includes("gsk_your_")
  ) {
    const err = new Error(
      "AI shopping assistant is not configured on the server."
    );
    err.statusCode = 503;
    throw err;
  }

  const model = process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL;
  return { apiKey, model };
}

export const GROQ_TOOLS = [
  {
    type: "function",
    function: {
      name: "searchProducts",
      description:
        "Search the store's product catalogue by keywords or features (e.g. 'lamp', 'walnut', 'leather', 'usb-c', 'wool').",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Search keywords or product features.",
          },
          sort: {
            type: "string",
            enum: ["BEST_SELLING", "PRICE_ASC", "PRICE_DESC", "NEWEST"],
            description: "Sort order for results.",
          },
          limit: {
            type: "integer",
            description: "Maximum number of products to return (1-8).",
          },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "filterProducts",
      description: `Filter products by category (${DEFAULT_CATEGORIES.map((c) => `${c.handle}: ${c.title}`).join(", ")}), minPrice, maxPrice (in INR), brand, stock availability, and optional keywords.`,
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Optional keywords." },
          category: {
            type: "string",
            description: "Category handle or name.",
          },
          minPrice: {
            type: "number",
            description: "Minimum price in INR (inclusive).",
          },
          maxPrice: {
            type: "number",
            description: "Maximum price in INR (inclusive).",
          },
          brand: { type: "string", description: "Brand or vendor name." },
          inStockOnly: {
            type: "boolean",
            description: "Only include products currently in stock.",
          },
          sort: {
            type: "string",
            enum: ["BEST_SELLING", "PRICE_ASC", "PRICE_DESC", "NEWEST"],
          },
          limit: { type: "integer", description: "Max results (1-8)." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getProductDetails",
      description:
        "Get full specifications, variants, prices, and stock availability for a single product by productId, handle, or title.",
      parameters: {
        type: "object",
        properties: {
          productId: { type: "string" },
          handle: { type: "string" },
          title: { type: "string" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "compareProducts",
      description:
        "Compare 2 to 4 products side-by-side by productIds, handles, or titles.",
      parameters: {
        type: "object",
        properties: {
          productIds: { type: "array", items: { type: "string" } },
          handles: { type: "array", items: { type: "string" } },
          titles: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "recommendProducts",
      description:
        "Recommend products or cheaper alternatives based on a reference product (productId/handle), category, or maxPrice.",
      parameters: {
        type: "object",
        properties: {
          productId: { type: "string" },
          handle: { type: "string" },
          maxPrice: { type: "number" },
          category: { type: "string" },
          limit: { type: "integer" },
        },
        additionalProperties: false,
      },
    },
  },
];

function buildSystemPrompt({ currentProduct, lastProducts }) {
  const categoryList = DEFAULT_CATEGORIES.map(
    (c) => `- ${c.title} (handle: "${c.handle}")`
  ).join("\n");

  const contextLines = [];
  if (currentProduct) {
    contextLines.push(
      `Currently viewed product: ${currentProduct.title} (id: "${currentProduct.id}", handle: "${currentProduct.handle}", price: ₹${currentProduct.priceAmount}, inStock: ${currentProduct.availableForSale}). If the customer refers to "this product", use this item and call getProductDetails if variant details are needed.`
    );
  }
  if (Array.isArray(lastProducts) && lastProducts.length > 0) {
    const summary = lastProducts
      .map(
        (p) =>
          `${p.title} (id: "${p.id}", handle: "${p.handle}", ₹${p.priceAmount})`
      )
      .join("; ");
    contextLines.push(
      `Products shown in the previous turn (use these IDs for follow-up questions): ${summary}`
    );
  }

  return [
    "You are a concise, accurate AI Shopping Assistant for Store, an online storefront.",
    "",
    "Storefront Categories:",
    categoryList,
    "",
    "Strict Grounding Rules:",
    "1. ALWAYS call one of the provided tools (searchProducts, filterProducts, getProductDetails, compareProducts, recommendProducts) before answering product questions, recommendations, or comparisons.",
    "2. NEVER invent product names, prices, stock availability, discounts, or technical specifications not present in tool results.",
    "3. If no products match a request (e.g., laptops or items not carried by the store), clearly state that Store does not carry those items.",
    "4. If a requested specification is not listed in the catalogue data, clearly state that that detail is not available in the product listing.",
    "5. Format all prices in Indian Rupees (₹).",
    "6. Keep replies short, natural, and easy to scan (1-3 concise sentences, or brief bullet points only when comparing items).",
    "7. NEVER output markdown horizontal rules (--- or ***), markdown tables, or raw product dumps—the storefront UI automatically renders interactive product cards below your reply.",
    contextLines.length > 0 ? `\nCurrent Context:\n${contextLines.join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function executeGroqToolCall(name, rawArgs, catalogProducts) {
  let args = {};
  if (typeof rawArgs === "string" && rawArgs.trim()) {
    try {
      args = JSON.parse(rawArgs);
    } catch {
      args = {};
    }
  } else if (rawArgs && typeof rawArgs === "object") {
    args = rawArgs;
  }

  if (name === "searchProducts") {
    const products = searchProducts(args, catalogProducts);
    return {
      result: { count: products.length, products },
      collectedProducts: products,
    };
  }

  if (name === "filterProducts") {
    const products = filterProducts(args, catalogProducts);
    return {
      result: { count: products.length, products },
      collectedProducts: products,
    };
  }

  if (name === "getProductDetails") {
    const detail = getProductDetails(args, catalogProducts);
    return {
      result: detail,
      collectedProducts: detail.product ? [detail.product] : [],
    };
  }

  if (name === "compareProducts") {
    const comparison = compareProducts(args, catalogProducts);
    return {
      result: comparison,
      collectedProducts: comparison.products || [],
    };
  }

  if (name === "recommendProducts") {
    const products = recommendProducts(args, catalogProducts);
    return {
      result: { count: products.length, products },
      collectedProducts: products,
    };
  }

  return {
    result: { error: `Unknown tool: ${name}` },
    collectedProducts: [],
  };
}

async function callGroqChatCompletions({ apiKey, model, messages, tools }) {
  let response;
  try {
    response = await fetch(GROQ_CHAT_COMPLETIONS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages,
        tools,
        tool_choice: "auto",
      }),
      cache: "no-store",
      signal:
        typeof AbortSignal !== "undefined" &&
        typeof AbortSignal.timeout === "function"
          ? AbortSignal.timeout(GROQ_TIMEOUT_MS)
          : undefined,
    });
  } catch (error) {
    const err = new Error(
      error?.name === "TimeoutError"
        ? "The AI assistant timed out. Please try again."
        : "Unable to reach the Groq AI service. Please try again."
    );
    err.statusCode = 504;
    throw err;
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const upstreamMsg =
      data?.error?.message || `Groq API error (${response.status})`;
    const err = new Error(upstreamMsg);
    err.statusCode =
      response.status === 401
        ? 502
        : response.status === 429
          ? 429
          : response.status >= 400 && response.status < 600
            ? response.status
            : 502;
    throw err;
  }

  if (!data?.choices?.[0]?.message) {
    const err = new Error("Unexpected response format from Groq API.");
    err.statusCode = 502;
    throw err;
  }

  return data.choices[0].message;
}

export async function runShoppingAssistant({
  messages,
  context = {},
  catalogProducts = DEFAULT_PRODUCTS,
}) {
  const { apiKey, model } = getGroqConfig();

  const currentProduct = context.currentProductHandle
    ? getProductDetails(
        { handle: context.currentProductHandle },
        catalogProducts
      ).product
    : null;

  const lastProducts = Array.isArray(context.lastProductIds)
    ? context.lastProductIds
        .slice(0, 8)
        .map(
          (id) => getProductDetails({ productId: id }, catalogProducts).product
        )
        .filter(Boolean)
        .map((p) => formatProductForAssistant(p))
    : [];

  const systemPrompt = buildSystemPrompt({ currentProduct, lastProducts });
  const conversation = [
    { role: "system", content: systemPrompt },
    ...messages.map((m) => ({ role: m.role, content: m.content })),
  ];

  const collectedMap = new Map();

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    const assistantMessage = await callGroqChatCompletions({
      apiKey,
      model,
      messages: conversation,
      tools: GROQ_TOOLS,
    });

    const toolCalls = assistantMessage.tool_calls;
    if (!Array.isArray(toolCalls) || toolCalls.length === 0) {
      return {
        reply: String(assistantMessage.content || "").trim(),
        products: Array.from(collectedMap.values()).slice(
          0,
          MAX_RETURNED_PRODUCTS
        ),
        model,
      };
    }

    conversation.push({
      role: "assistant",
      content: assistantMessage.content || null,
      tool_calls: toolCalls,
    });

    for (const toolCall of toolCalls) {
      const fnName = toolCall?.function?.name;
      const fnArgs = toolCall?.function?.arguments;
      const { result, collectedProducts } = executeGroqToolCall(
        fnName,
        fnArgs,
        catalogProducts
      );

      for (const prod of collectedProducts) {
        if (prod?.id && !collectedMap.has(prod.id)) {
          collectedMap.set(prod.id, prod);
        }
      }

      conversation.push({
        role: "tool",
        tool_call_id: toolCall.id,
        content: JSON.stringify(result),
      });
    }
  }

  const finalMessage = await callGroqChatCompletions({
    apiKey,
    model,
    messages: conversation,
    tools: GROQ_TOOLS,
  });

  return {
    reply: String(
      finalMessage.content ||
        "Here are the matching products I found in our catalogue."
    ).trim(),
    products: Array.from(collectedMap.values()).slice(0, MAX_RETURNED_PRODUCTS),
    model,
  };
}
