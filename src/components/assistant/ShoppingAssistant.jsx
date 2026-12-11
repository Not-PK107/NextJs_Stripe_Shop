"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Loader2,
  MessageSquare,
  Plus,
  RotateCcw,
  Send,
  ShoppingBag,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useCartActions } from "@/components/cart/CartProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatMoney } from "@/lib/format";
import { readStorage } from "@/lib/storage";

const MAX_CLIENT_HISTORY = 12;

const DEFAULT_SUGGESTIONS = [
  "Show me products under ₹5,000",
  "What lighting or desk gear do you have?",
  "Compare Arc LED Task Lamp and Compact GaN Charging Hub",
  "Show me in-stock travel bags",
];

function extractCurrentProductHandle(pathname) {
  if (typeof pathname !== "string") return "";
  const match = pathname.match(/^\/products\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]) : "";
}

function renderInlineBold(text) {
  const parts = String(text || "").split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part;
  });
}

function FormattedMessage({ content }) {
  const lines = String(content || "")
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => !/^[-*_]{3,}$/.test(line.trim()));

  const blocks = [];
  let listItems = [];

  const flushList = () => {
    if (listItems.length > 0) {
      blocks.push({ type: "list", items: listItems });
      listItems = [];
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      continue;
    }
    const bulletMatch = trimmed.match(/^(?:[-*•]|\d+\.)\s+(.+)$/);
    if (bulletMatch) {
      listItems.push(bulletMatch[1]);
    } else {
      flushList();
      blocks.push({ type: "text", text: trimmed });
    }
  }
  flushList();

  if (blocks.length === 0) {
    return <span>{content}</span>;
  }

  return (
    <div className="space-y-1.5">
      {blocks.map((block, idx) =>
        block.type === "list" ? (
          <ul key={idx} className="list-disc space-y-1 pl-4">
            {block.items.map((item, itemIdx) => (
              <li key={itemIdx}>{renderInlineBold(item)}</li>
            ))}
          </ul>
        ) : (
          <p key={idx}>{renderInlineBold(block.text)}</p>
        )
      )}
    </div>
  );
}

function AssistantProductCard({ product, onNavigate }) {
  const { addItem } = useCartActions();
  const [justAdded, setJustAdded] = useState(false);

  if (!product) return null;

  const priceText = formatMoney({
    amount: String(product.priceAmount ?? 0),
    currencyCode: product.currencyCode || "INR",
  });

  function handleQuickAdd() {
    if (!product.defaultVariantId || !product.availableForSale) return;
    addItem(product.defaultVariantId, 1);
    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 1500);
  }

  return (
    <div className="flex gap-3 rounded-lg border border-border bg-background p-2.5 text-left">
      <div className="relative size-16 shrink-0 overflow-hidden rounded-md border border-border bg-(--storefront-surface-media)">
        {product.image?.url ? (
          <Image
            src={product.image.url}
            alt={product.image.altText || product.title}
            fill
            sizes="64px"
            className="object-cover"
          />
        ) : (
          <div className="flex size-full items-center justify-center text-muted-foreground">
            <ShoppingBag className="size-4 opacity-50" />
          </div>
        )}
      </div>

      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <p className="line-clamp-1 text-xs font-semibold text-foreground">
            {product.title}
          </p>
          <span className="shrink-0 text-xs font-semibold tabular-nums text-foreground">
            {priceText}
          </span>
        </div>

        <p className="line-clamp-1 text-[11px] text-muted-foreground">
          {product.description}
        </p>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <Badge
            variant={product.availableForSale ? "secondary" : "outline"}
            className="h-5 px-1.5 text-[10px]"
          >
            {product.availableForSale ? "In Stock" : "Out of Stock"}
          </Badge>

          <div className="flex items-center gap-2">
            {product.availableForSale && product.defaultVariantId && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={handleQuickAdd}
                className="h-6 gap-1 px-2 text-[11px]"
              >
                {justAdded ? (
                  <>
                    <Check className="size-3" />
                    Added
                  </>
                ) : (
                  <>
                    <Plus className="size-3" />
                    Add
                  </>
                )}
              </Button>
            )}
            <Link
              href={`/products/${product.handle}`}
              onClick={onNavigate}
              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-foreground underline-offset-4 hover:underline"
            >
              View
              <ArrowUpRight className="size-3" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ShoppingAssistant() {
  const pathname = usePathname();
  const currentProductHandle = useMemo(
    () => extractCurrentProductHandle(pathname),
    [pathname]
  );

  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [failedInput, setFailedInput] = useState("");

  const scrollEndRef = useRef(null);
  const inputRef = useRef(null);

  const suggestions = useMemo(() => {
    if (currentProductHandle) {
      return [
        "Tell me more about this product",
        "Show me cheaper alternatives",
        ...DEFAULT_SUGGESTIONS.slice(0, 2),
      ];
    }
    return DEFAULT_SUGGESTIONS;
  }, [currentProductHandle]);

  const lastProductIds = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const msg = messages[i];
      if (
        msg.role === "assistant" &&
        Array.isArray(msg.products) &&
        msg.products.length > 0
      ) {
        return msg.products.map((p) => p.id);
      }
    }
    return [];
  }, [messages]);

  useEffect(() => {
    if (isOpen) {
      scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isLoading, isOpen]);

  useEffect(() => {
    if (isOpen) {
      inputRef.current?.focus();
    }
  }, [isOpen]);

  async function sendMessage(rawText, { isRetry = false } = {}) {
    const trimmed = String(rawText || "").trim();
    if (!trimmed || isLoading) return;

    setError(null);
    setFailedInput("");

    const nextHistory = isRetry
      ? messages
      : [
          ...messages,
          { id: `user_${Date.now()}`, role: "user", content: trimmed },
        ].slice(-MAX_CLIENT_HISTORY);

    if (!isRetry) {
      setMessages(nextHistory);
      setInput("");
    }

    setIsLoading(true);

    try {
      const payloadMessages = nextHistory.map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const storedCatalog = readStorage("shop_store_products_v1", null);

      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: payloadMessages,
          context: {
            currentProductHandle,
            lastProductIds,
          },
          ...(Array.isArray(storedCatalog) && storedCatalog.length > 0
            ? { catalogProducts: storedCatalog }
            : {}),
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(
          data?.error || "Unable to get a response from the assistant."
        );
      }

      setMessages((prev) =>
        [
          ...prev,
          {
            id: `assistant_${Date.now()}`,
            role: "assistant",
            content: data.reply,
            products: Array.isArray(data.products) ? data.products : [],
          },
        ].slice(-MAX_CLIENT_HISTORY)
      );
    } catch (err) {
      setError(err?.message || "Something went wrong. Please try again.");
      setFailedInput(trimmed);
    } finally {
      setIsLoading(false);
    }
  }

  function handleFormSubmit(event) {
    event.preventDefault();
    sendMessage(input);
  }

  function handleClearChat() {
    setMessages([]);
    setError(null);
    setFailedInput("");
  }

  return (
    <div className="fixed right-4 bottom-4 z-50 sm:right-6 sm:bottom-6">
      {isOpen && (
        <section
          aria-label="Shopping Assistant"
          className="mb-3 flex h-[75vh] max-h-[560px] w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-xl sm:w-[400px]"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
                <Sparkles className="size-3.5" />
              </span>
              <div>
                <h2 className="text-sm font-semibold leading-none">
                  Shopping Assistant
                </h2>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Ask about products, prices &amp; comparisons
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {messages.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={handleClearChat}
                  aria-label="Clear conversation"
                  title="Clear conversation"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setIsOpen(false)}
                aria-label="Close shopping assistant"
              >
                <X className="size-4" />
              </Button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {messages.length === 0 ? (
              <div className="space-y-4">
                <div className="rounded-lg bg-muted p-3 text-xs leading-relaxed text-foreground">
                  Hi! Ask me to find products by budget, category, or features,
                  compare items, or check stock.
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
                    Suggested questions
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {suggestions.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => sendMessage(q)}
                        className="rounded-lg border border-border bg-background px-3 py-2 text-left text-xs text-foreground transition-colors hover:bg-muted"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === "user";
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col gap-2 ${isUser ? "items-end" : "items-start"}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-lg px-3 py-2 text-xs leading-relaxed ${
                        isUser
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-foreground"
                      }`}
                    >
                      {isUser ? (
                        msg.content
                      ) : (
                        <FormattedMessage content={msg.content} />
                      )}
                    </div>

                    {!isUser &&
                      Array.isArray(msg.products) &&
                      msg.products.length > 0 && (
                        <div className="w-full space-y-2">
                          {msg.products.map((product) => (
                            <AssistantProductCard
                              key={product.id}
                              product={product}
                              onNavigate={() => setIsOpen(false)}
                            />
                          ))}
                        </div>
                      )}
                  </div>
                );
              })
            )}

            {isLoading && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                <span>Searching catalogue...</span>
              </div>
            )}

            {error && (
              <div className="flex items-start justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                  <span>{error}</span>
                </div>
                {failedInput && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => sendMessage(failedInput, { isRetry: true })}
                    className="shrink-0 gap-1"
                  >
                    <RotateCcw className="size-3" />
                    Retry
                  </Button>
                )}
              </div>
            )}

            <div ref={scrollEndRef} />
          </div>

          {/* Input */}
          <form
            onSubmit={handleFormSubmit}
            className="flex items-center gap-2 border-t border-border bg-background p-3"
          >
            <Input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about products or prices..."
              disabled={isLoading}
              aria-label="Ask shopping assistant"
              className="h-9 text-xs"
            />
            <Button
              type="submit"
              size="icon-sm"
              disabled={isLoading || !input.trim()}
              aria-label="Send message"
            >
              <Send className="size-3.5" />
            </Button>
          </form>
        </section>
      )}

      {/* Floating Toggle Button */}
      <div className="flex justify-end">
        <Button
          type="button"
          size="lg"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-expanded={isOpen}
          aria-label={
            isOpen ? "Close shopping assistant" : "Open shopping assistant"
          }
          className="h-11 gap-2 rounded-full px-4 shadow-lg"
        >
          {isOpen ? (
            <>
              <X className="size-4" />
              <span className="text-xs font-medium">Close</span>
            </>
          ) : (
            <>
              <MessageSquare className="size-4" />
              <span className="text-xs font-medium">Assistant</span>
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
