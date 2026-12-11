import { NextResponse } from "next/server";
import { runShoppingAssistant } from "@/lib/assistant";
import { sanitizeCatalogProducts } from "@/lib/assistant-search";
import { enforceRateLimit } from "@/lib/rate-limit";
import { parseJsonObjectBody } from "@/lib/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ASSISTANT_BODY_BYTES = 64 * 1024;
const MAX_HISTORY_MESSAGES = 12;
const MAX_MESSAGE_CHARS = 1000;

function validateAssistantPayload(body) {
  if (!Array.isArray(body?.messages) || body.messages.length === 0) {
    return {
      ok: false,
      error: "Please provide at least one message for the assistant.",
    };
  }

  const trimmedMessages = body.messages.slice(-MAX_HISTORY_MESSAGES);
  const normalizedMessages = [];

  for (const msg of trimmedMessages) {
    if (!msg || typeof msg !== "object") {
      return { ok: false, error: "Invalid message format." };
    }
    const role =
      msg.role === "assistant"
        ? "assistant"
        : msg.role === "user"
          ? "user"
          : null;
    if (!role) {
      return {
        ok: false,
        error: "Each message must have role 'user' or 'assistant'.",
      };
    }
    const content = typeof msg.content === "string" ? msg.content.trim() : "";
    if (!content) {
      return { ok: false, error: "Message content cannot be empty." };
    }
    normalizedMessages.push({
      role,
      content: content.slice(0, MAX_MESSAGE_CHARS),
    });
  }

  if (normalizedMessages[normalizedMessages.length - 1]?.role !== "user") {
    return {
      ok: false,
      error: "The latest message must be from the user.",
    };
  }

  const rawContext =
    body.context &&
    typeof body.context === "object" &&
    !Array.isArray(body.context)
      ? body.context
      : {};

  const currentProductHandle =
    typeof rawContext.currentProductHandle === "string"
      ? rawContext.currentProductHandle.trim().slice(0, 120)
      : "";

  const lastProductIds = Array.isArray(rawContext.lastProductIds)
    ? rawContext.lastProductIds
        .filter((id) => typeof id === "string" && id.trim())
        .map((id) => id.trim().slice(0, 80))
        .slice(0, 8)
    : [];

  const catalogProducts = sanitizeCatalogProducts(body.catalogProducts);

  return {
    ok: true,
    messages: normalizedMessages,
    context: {
      currentProductHandle,
      lastProductIds,
    },
    catalogProducts,
  };
}

export async function POST(request) {
  try {
    const rateCheck = enforceRateLimit(request, {
      keyPrefix: "assistant",
      limit: 20,
      windowMs: 60 * 1000,
    });
    if (!rateCheck.ok) return rateCheck.response;

    const parsed = await parseJsonObjectBody(request, {
      maxBytes: MAX_ASSISTANT_BODY_BYTES,
    });
    if (!parsed.ok) return parsed.response;

    const validated = validateAssistantPayload(parsed.body);
    if (!validated.ok) {
      return NextResponse.json(
        { ok: false, error: validated.error },
        { status: 400 }
      );
    }

    const result = await runShoppingAssistant({
      messages: validated.messages,
      context: validated.context,
      catalogProducts: validated.catalogProducts,
    });

    return NextResponse.json(
      {
        ok: true,
        reply: result.reply,
        products: result.products,
        model: result.model,
      },
      { status: 200 }
    );
  } catch (error) {
    const statusCode =
      typeof error?.statusCode === "number" &&
      error.statusCode >= 400 &&
      error.statusCode < 600
        ? error.statusCode
        : 500;

    console.error("[Groq Assistant]", {
      statusCode,
      message: error?.message,
    });

    const publicMessage =
      statusCode === 503
        ? "AI shopping assistant is not configured on the server."
        : statusCode === 429
          ? "AI assistant is temporarily busy. Please try again in a moment."
          : "Unable to process your shopping request right now. Please try again.";

    return NextResponse.json(
      { ok: false, error: publicMessage },
      { status: statusCode }
    );
  }
}
