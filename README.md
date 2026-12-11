# Store — Stripe & Groq AI E-Commerce Storefront

A minimal Next.js (App Router) e-commerce storefront with server-side Stripe Checkout Sessions, signed webhook reconciliation, a Groq-powered AI Shopping Assistant, and shadcn/ui.

## Quick Start

```bash
npm install
cp .env.example .env.local
```

Add your Stripe **Test Mode** and **Groq** keys to `.env.local`:

```env
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
APP_BASE_URL=http://localhost:3000
GROQ_API_KEY=gsk_...
GROQ_MODEL=llama-3.3-70b-versatile
```

Forward local webhooks with the [Stripe CLI](https://stripe.com/docs/stripe-cli) and start the dev server:

```bash
stripe listen --forward-to localhost:3000/api/stripe/webhook
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Architecture & APIs

- **Pages (`src/app/`):** `/` (product grid & search), `/products/[handle]` (variants, gallery, recommendations), `/wishlist`, `/checkout`, and `/order-success`.
- **AI Shopping Assistant (`POST /api/assistant`, `src/lib/assistant.js`, `src/lib/assistant-search.js`):** Uses Groq (`llama-3.3-70b-versatile`) with function calling (`searchProducts`, `filterProducts`, `getProductDetails`, `compareProducts`, `recommendProducts`) backed deterministically by `src/lib/catalog.js` (and optional validated browser `localStorage` catalog data).
- **Stripe Routes (`src/app/api/stripe/`):**
  - `POST /api/stripe/create-checkout-session`: Validates cart & shipping, creates a Checkout Session, and stores a pending order.
  - `POST /api/stripe/webhook`: Verifies `stripe-signature` against the raw body and idempotently reconciles Stripe checkout events.
  - `GET /api/stripe/session-status`: Confirms `payment_status === "paid"` with Stripe before rendering the verified receipt.
- **Order Store (`src/lib/order-store.js`):** Uses Redis REST (`UPSTASH_REDIS_REST_*` / `KV_REST_API_*`) if configured, or atomic file storage in `.data/stripe-store.json`.

## Scripts & Deployment

```bash
npm run lint    # ESLint
npm test        # Unit, API, and SSR tests
npm run build   # Production build
```

For production, deploy as a Node.js Next.js app, point a Stripe Dashboard webhook to `https://<your-domain>/api/stripe/webhook`, and set `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `APP_BASE_URL`, `GROQ_API_KEY`, and `GROQ_MODEL`.
