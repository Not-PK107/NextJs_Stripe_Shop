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
STRIPE_SECRET_KEY=your-stripe-sec-key
STRIPE_WEBHOOK_SECRET=stripe-webhk-key
APP_BASE_URL=http://localhost:3000
GROQ_API_KEY=grq-api-key
GROQ_MODEL=anymodel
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

### **Deployment on Zoho Catalyst Slate**

The Next.js application is deployed using **Zoho Catalyst Slate**, which provides a managed hosting environment for frontend applications.

The deployment process involves the following steps:

1. **Create a Catalyst Project:** Log in to the Zoho Catalyst Console and create a new project.
2. **Connect the Repository:** Integrate the GitHub repository containing the application with Catalyst Slate.
3. **Configure the Application:** Select Next.js as the framework and configure the application root directory, Node.js runtime, dependency installation command, and build command.
4. **Configure Environment Variables:** Add the required environment variables, such as the Gemini API key and other application configurations, through Slate's environment settings.
5. **Deploy the Application:** Initiate the deployment. Slate automatically installs dependencies, builds the application, and hosts it on the Catalyst platform.
6. **Verify Deployment:** Once deployment is successful, access the generated Slate URL and test the application's functionality.

With deployment completed, the storefront becomes accessible through a public URL. Slate also supports deployment previews, deployment history, and custom domain mapping.

**References:** [Catalyst Slate Documentation](https://docs.catalyst.zoho.com/en/slate/?utm_source=chatgpt.com) · [Git Repository Deployment Guide](https://docs.catalyst.zoho.com/en/slate/help/git-integration/deploy-from-public-repository/?utm_source=chatgpt.com).
