"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useOrders } from "@/components/cart/CartProvider";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { STORE_CURRENCY } from "@/lib/catalog";
import { formatMoney } from "@/lib/format";
import { STORAGE_KEYS, removeStorage } from "@/lib/storage";

function OrderSuccessSkeleton() {
  return (
    <div className="storefront-container storefront-section max-w-3xl space-y-6">
      <Skeleton className="h-28 w-full rounded-4xl" />
      <Skeleton className="h-72 w-full rounded-4xl" />
    </div>
  );
}

function OrderSuccessContent() {
  const searchParams = useSearchParams();
  const sessionId = searchParams.get("session_id") || "";
  const orderId = searchParams.get("orderId") || "";
  const lookupId = sessionId || orderId;

  const { isHydrated, orders, recordVerifiedOrder } = useOrders();
  const [serverOrder, setServerOrder] = useState(null);
  const [sessionState, setSessionState] = useState(null); // "pending" | "failed" | "expired" | null
  const [stateReason, setStateReason] = useState(null);
  const [isFetchingServerOrder, setIsFetchingServerOrder] = useState(false);

  const localOrder = lookupId
    ? orders.find(
        (entry) =>
          entry.id === lookupId ||
          entry.stripeSessionId === lookupId ||
          entry.orderNumber === lookupId
      )
    : null;

  const fetchSessionStatus = useCallback(
    async (signal) => {
      if (!sessionId) return;
      setIsFetchingServerOrder(true);
      setSessionState(null);
      setStateReason(null);

      try {
        const res = await fetch(
          `/api/stripe/session-status?session_id=${encodeURIComponent(sessionId)}`,
          {
            credentials: "same-origin",
            signal,
          }
        );
        const data = await res.json().catch(() => null);
        if (signal?.aborted) return;

        if (res.ok && data?.ok && data.status === "paid" && data.order) {
          setServerOrder(data.order);
          recordVerifiedOrder(data.order, { clearCart: true });
          removeStorage(STORAGE_KEYS.PENDING_VERIFICATION);
        } else if (
          res.ok &&
          data?.ok &&
          (data.status === "pending" ||
            data.status === "failed" ||
            data.status === "expired")
        ) {
          setSessionState(data.status);
          setStateReason(data.reason || null);
        } else if (data?.error) {
          setStateReason(data.error);
        }
      } catch {
        // Ignore abort / network errors
      } finally {
        if (!signal?.aborted) {
          setIsFetchingServerOrder(false);
        }
      }
    },
    [sessionId, recordVerifiedOrder]
  );

  useEffect(() => {
    if (!isHydrated || !sessionId || localOrder) return;
    const controller = new AbortController();
    fetchSessionStatus(controller.signal);
    return () => {
      controller.abort();
    };
  }, [isHydrated, sessionId, localOrder, fetchSessionStatus]);

  const order = localOrder || serverOrder;

  if (!isHydrated || (isFetchingServerOrder && !order && !sessionState)) {
    return <OrderSuccessSkeleton />;
  }

  if (!order && sessionState === "pending") {
    return (
      <div className="storefront-container storefront-section max-w-2xl">
        <Empty className="border py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Clock />
            </EmptyMedia>
            <EmptyTitle>Payment is still processing</EmptyTitle>
            <EmptyDescription>
              Stripe has not confirmed payment completion for this session yet.
              If you used an asynchronous payment method, it may take a moment to
              settle.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex-row gap-3">
            <Button
              type="button"
              onClick={() => fetchSessionStatus()}
              disabled={isFetchingServerOrder}
              className="gap-2"
            >
              <RefreshCw className="size-4" />
              Refresh Status
            </Button>
            <Link
              href="/checkout"
              className={buttonVariants({ variant: "outline" })}
            >
              Return to Checkout
            </Link>
          </EmptyContent>
        </Empty>
      </div>
    );
  }

  if (!order && (sessionState === "failed" || sessionState === "expired")) {
    return (
      <div className="storefront-container storefront-section max-w-2xl">
        <Empty className="border py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <AlertCircle />
            </EmptyMedia>
            <EmptyTitle>
              {sessionState === "expired"
                ? "Checkout session expired"
                : "Payment was not completed"}
            </EmptyTitle>
            <EmptyDescription>
              {stateReason ||
                "No charge was completed. Your shopping bag is preserved so you can try again."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex-row gap-3">
            <Link href="/checkout" className={buttonVariants()}>
              Try Checkout Again
              <ArrowRight className="size-4" />
            </Link>
            <Link
              href="/"
              className={buttonVariants({ variant: "outline" })}
            >
              Continue Shopping
            </Link>
          </EmptyContent>
        </Empty>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="storefront-container storefront-section max-w-2xl">
        <Empty className="border py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <PackageCheck />
            </EmptyMedia>
            <EmptyTitle>Verified order not found</EmptyTitle>
            <EmptyDescription>
              {stateReason ||
                "We couldn't locate a verified paid order for this session."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex-row gap-3">
            <Link href="/" className={buttonVariants()}>
              Continue Shopping
              <ArrowRight className="size-4" />
            </Link>
            <Link
              href="/"
              className={buttonVariants({ variant: "outline" })}
            >
              Return Home
            </Link>
          </EmptyContent>
        </Empty>
      </div>
    );
  }

  const currency = order.currencyCode || STORE_CURRENCY;

  return (
    <div className="storefront-container storefront-section max-w-3xl space-y-8">
      <Card className="storefront-surface-hero shadow-(--storefront-shadow-card)">
        <CardContent className="flex flex-col gap-4 py-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
              <CheckCircle2 className="size-6" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="storefront-kicker">Order Confirmed</p>
                <Badge>Paid &amp; Verified</Badge>
              </div>
              <h1 className="storefront-heading text-2xl font-semibold sm:text-3xl">
                Thank you, {order.customer?.fullName || "Customer"}
              </h1>
              <p className="text-sm text-muted-foreground">
                Order{" "}
                <span className="font-medium text-foreground">
                  {order.orderNumber}
                </span>{" "}
                has been verified via Stripe.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="shadow-(--storefront-shadow-card)">
        <CardHeader className="border-b">
          <CardTitle>Order &amp; Payment Details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6 pt-2">
          <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
            <div className="space-y-1">
              <p className="storefront-kicker">Stripe Checkout Session ID</p>
              <p className="font-mono text-xs break-all text-foreground">
                {order.stripeSessionId}
              </p>
            </div>
            <div className="space-y-1">
              <p className="storefront-kicker">Stripe Payment Intent ID</p>
              <p className="font-mono text-xs break-all text-foreground">
                {order.stripePaymentIntentId || "Confirmed via Checkout Session"}
              </p>
            </div>
            <div className="space-y-1 sm:col-span-2">
              <p className="storefront-kicker">Shipping Address</p>
              <p className="text-muted-foreground">
                {order.customer?.fullName} &bull; {order.customer?.phone} &bull;{" "}
                {order.customer?.email}
              </p>
              <p className="text-muted-foreground">
                {[
                  order.customer?.addressLine1,
                  order.customer?.addressLine2,
                  order.customer?.city,
                  order.customer?.state,
                  order.customer?.postalCode,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </p>
            </div>
          </div>

          <Separator />

          <ul className="divide-y divide-border">
            {order.items?.map((item) => (
              <li
                key={item.variantId}
                className="flex items-center gap-4 py-3 first:pt-0 last:pb-0"
              >
                <div className="relative size-14 shrink-0 overflow-hidden rounded-(--storefront-radius-control) border border-border bg-(--storefront-surface-media)">
                  {item.image?.url && (
                    <Image
                      src={item.image.url}
                      alt={item.image.altText || item.title}
                      fill
                      sizes="56px"
                      className="object-cover"
                    />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/products/${item.handle}`}
                    className="line-clamp-1 text-sm font-medium hover:underline"
                  >
                    {item.title}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {item.variantTitle} &times; {item.quantity}
                  </p>
                </div>
                <span className="text-sm font-medium tabular-nums">
                  {formatMoney({
                    amount: item.lineTotal,
                    currencyCode: currency,
                  })}
                </span>
              </li>
            ))}
          </ul>

          <Separator />

          <div className="space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Subtotal</span>
              <span className="tabular-nums">
                {formatMoney({
                  amount: order.subtotalAmount,
                  currencyCode: currency,
                })}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Shipping</span>
              <span className="tabular-nums">
                {Number(order.shippingAmount) === 0
                  ? "Free"
                  : formatMoney({
                      amount: order.shippingAmount,
                      currencyCode: currency,
                    })}
              </span>
            </div>
            <div className="flex items-center justify-between pt-1 text-base font-semibold">
              <span>Total Paid</span>
              <span className="tabular-nums">
                {formatMoney({
                  amount: order.totalAmount,
                  currencyCode: currency,
                })}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <ShieldCheck className="size-4 text-foreground" />
              <span>Payment verified on server via Stripe</span>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/"
                className={buttonVariants({ variant: "outline" })}
              >
                Return Home
              </Link>
              <Link href="/" className={buttonVariants()}>
                Continue Shopping
                <ArrowRight className="size-4" />
              </Link>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function OrderSuccessPage() {
  return (
    <Suspense fallback={<OrderSuccessSkeleton />}>
      <OrderSuccessContent />
    </Suspense>
  );
}
