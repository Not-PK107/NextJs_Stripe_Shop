# Kanso — Stripe E-Commerce Storefront

**A modern Next.js e-commerce storefront with server-verified Stripe Checkout Sessions, signed webhook reconciliation, and shadcn/ui.**

Kanso is a full-stack e-commerce application built with the Next.js App Router, React 19, Tailwind CSS v4, Base UI / shadcn/ui, and the official `stripe` Node.js SDK. It pairs a refreshed, responsive storefront UI with authoritative server-side cart pricing, Stripe Checkout Sessions, and idempotent webhook verification.

---

## Table of Contents

- [Architecture Overview](#architecture-overview)
- [Getting Started](#getting-started)
  - [Prerequisites](#prerequisites)
  - [1. Install Dependencies](#1-install-dependencies)
  - [2. Configure Stripe Credentials](#2-configure-stripe-credentials)
  - [3. Set Up Stripe Webhooks (Local Development)](#3-set-up-stripe-webhooks-local-development)
  - [4. Run the Development Server](#4-run-the-development-server)
- [Key Features](#key-features)
- [Stripe Payment & Security Flow](#stripe-payment--security-flow)
- [Testing & Verification](#testing--verification)
- [Deployment](#deployment)
- [Troubleshooting](#troubleshooting)

---

## Architecture Overview

- **Next.js App Router (`src/app/`):** Renders the storefront pages (`/` home, `/products`, `/products/[handle]`, `/wishlist`, `/checkout`, `/order-success`) and hosts the server-only Stripe API routes (`/api/stripe/create-checkout-session`, `/api/stripe/webhook`, `/api/stripe/session-status`).
- **Catalog & Authoritative Pricing (`src/lib/catalog.js`, `src/lib/pricing.js`):** Defines the seeded INR catalog (8 multi-variant products across 4 categories) and computes line totals, shipping thresholds (`₹99` standard shipping, free at `₹999+`), and payable amounts in paise on both client preview and server.
- **Session & Browser Persistence (`src/components/cart/CartProvider.jsx`, `src/lib/storage.js`):** Manages cart items, slide-over shopping bag (`CartDrawer`), wishlist, sort preferences, and verified order receipts in React context backed by `localStorage`, alongside server-backed verification on `/order-success` via `/api/stripe/session-status`.
- **Stripe Server Integration (`src/lib/stripe.js`, `src/lib/order-store.js`):** Uses `server-only`, the official `stripe` Node.js SDK, raw-body webhook signature verification (`stripe.webhooks.constructEvent`), authoritative Checkout Session retrieval, and a durable order/idempotency store (Redis REST when `UPSTASH_REDIS_REST_*` / `KV_REST_API_*` is configured, or atomic file-backed storage in `.data/stripe-store.json` for local/single-node setups).

---

## Getting Started

### Prerequisites

- **Node.js** `20+` (or `22+`)
- **npm**
- A **Stripe** account (Test Mode keys from **Developers → API keys**)
- **Stripe CLI** (for local webhook forwarding during development)

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Stripe Credentials

Copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

Populate `.env.local` with your Stripe **Test Mode** credentials:

```env
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
APP_BASE_URL=http://localhost:3000
```

> **Security:** Never expose `STRIPE_SECRET_KEY` or `STRIPE_WEBHOOK_SECRET` to client-side code or commit `.env.local`.

### 3. Set Up Stripe Webhooks (Local Development)

1. Install and log in to the [Stripe CLI](https://stripe.com/docs/stripe-cli):
   ```bash
   stripe login
   ```
2. Forward webhook events to your local Next.js server:
   ```bash
   stripe listen --forward-to localhost:3000/api/stripe/webhook
   ```
3. Copy the webhook signing secret (`whsec_...`) printed by `stripe listen` into `STRIPE_WEBHOOK_SECRET` in `.env.local`.
4. Restart `npm run dev` so Next.js picks up the updated environment variables.

### 4. Run the Development Server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Key Features

- **Homepage (`/`):** Refreshed hero section with category quick-links, trust highlights, and `Latest Products` showcase.
- **Product Catalogue (`/products`):** Real-time category filtering (`Audio & Tech`, `Desk & Workspace`, `Carry & Travel`, `Home & Living`), keyword search (`?q=`), sorting (`Newest`, `Best Selling`, `Price: Low to High`, `Price: High to Low`, `Title: A–Z`), and pagination.
- **Product Detail Pages (`/products/[handle]`):** Multi-image gallery (`ProductGallery`), variant/option selector, stock indicators, quantity stepper, wishlist toggle, and `You May Also Like` recommendations.
- **Shopping Bag & Wishlist (`CartDrawer`, `/wishlist`):** Live item counts, quantity steppers (`1–99`), item removal, free-shipping progress (`₹999` threshold), and checkout navigation.
- **Checkout (`/checkout`):** Validated contact & shipping details form, itemized order summary, Stripe Checkout redirect, and cancellation handling (`?cancelled=true`).
- **Order Confirmation (`/order-success`):** Verifies the Checkout Session server-side via `/api/stripe/session-status` before rendering the confirmed receipt, with explicit handling for `pending`, `failed`, and `expired` states.

---

## Stripe Payment & Security Flow

1. Frontend submits `variantId`s, quantities, and validated shipping details to `POST /api/stripe/create-checkout-session`.
2. Server ignores any client-supplied prices/totals, recalculates authoritative line items and shipping in `src/lib/pricing.js`, creates a Stripe Checkout Session, and saves a pending order record.
3. Customer completes payment on Stripe's hosted Checkout page and is redirected to `/order-success?session_id={CHECKOUT_SESSION_ID}` (or `/checkout?cancelled=true` on cancellation).
4. Stripe sends signed webhook events (`checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `payment_intent.payment_failed`) to `POST /api/stripe/webhook`.
5. `POST /api/stripe/webhook` verifies the `stripe-signature` header against the raw request body using `STRIPE_WEBHOOK_SECRET`, enforces idempotency via `acquireDurablePaymentLock`, verifies amount/currency, and marks the order paid.
6. `/order-success` calls `GET /api/stripe/session-status?session_id=...` to confirm `payment_status === "paid"` and `status === "complete"` with Stripe before displaying the receipt.

---

## Testing & Verification

Run the automated test suite, linter, and production build:

```bash
npm run lint
npm test
npm run build
```

You can also trigger test webhook events locally with the Stripe CLI:

```bash
stripe trigger checkout.session.completed
```

---

## Deployment

1. Deploy the Next.js application to your Node.js hosting provider (e.g. Vercel, Zoho Catalyst, or a Node server).
2. In **Stripe Dashboard → Developers → Webhooks**, add an endpoint pointing to:
   `https://<your-domain>/api/stripe/webhook`
3. Subscribe to events:
   - `checkout.session.completed`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.async_payment_failed`
   - `checkout.session.expired`
   - `payment_intent.payment_failed`
4. Set environment variables in your hosting dashboard:
   - `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`
   - `STRIPE_SECRET_KEY`
   - `STRIPE_WEBHOOK_SECRET` *(from the Dashboard webhook endpoint)*
   - `APP_BASE_URL` *(e.g., `https://<your-domain>`)*
   - Optional: `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` for distributed locks and order persistence across serverless instances.

---

## Troubleshooting

- **`503 Payment gateway is not configured on the server`:**
  Ensure `.env.local` exists and contains valid `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` values (not the placeholder strings).
- **`400 Invalid Stripe webhook signature`:**
  Confirm `STRIPE_WEBHOOK_SECRET` matches the signing secret from `stripe listen` (local) or the Stripe Dashboard webhook endpoint (production).
- **Order remains in `pending` state on `/order-success`:**
  Verify that `stripe listen --forward-to localhost:3000/api/stripe/webhook` is running locally or that your Checkout Session was completed in Stripe.
