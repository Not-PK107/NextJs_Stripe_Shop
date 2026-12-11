# Store — Stripe E-Commerce Storefront

A minimal Next.js (App Router) e-commerce storefront with server-side Stripe Checkout Sessions, signed webhook reconciliation, and shadcn/ui.

## Quick Start

```bash
npm install
cp .env.example .env.local
```

Add your Stripe **Test Mode** keys to `.env.local`:

```env
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...
STRIPE_SECRET_KEY=sk_test_...
APP_BASE_URL=your-deployed-URI
```

Forward local webhooks with the [Stripe CLI](https://stripe.com/docs/stripe-cli) and paste the printed `whsec_...` into `STRIPE_WEBHOOK_SECRET`:

```bash
stripe listen --forward-to localhost:3000/api/stripe/webhook
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Architecture & Payment Flow

- **Pages (`src/app/`):** `/` (product grid & search), `/products/[handle]` (variants, gallery, recommendations), `/wishlist`, `/checkout`, and `/order-success`.
- **Authoritative Pricing (`src/lib/catalog.js`, `src/lib/pricing.js`):** Server recalculates all line totals and shipping (`₹99`, free at `₹999+`); client-supplied prices are ignored.
- **Stripe Routes (`src/app/api/stripe/`):**
  - `POST /api/stripe/create-checkout-session`: Validates cart & shipping, creates a Checkout Session, and stores a pending order.
  - `POST /api/stripe/webhook`: Verifies `stripe-signature` against the raw body and idempotently reconciles `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, and `checkout.session.expired`.
  - `GET /api/stripe/session-status`: Confirms `payment_status === "paid"` with Stripe before rendering the verified receipt.
- **Order Store (`src/lib/order-store.js`):** Uses Redis REST (`UPSTASH_REDIS_REST_*` / `KV_REST_API_*`) if configured, or atomic file storage in `.data/stripe-store.json`.

## Scripts & Deployment

### **Deployment on Zoho Catalyst Slate**

The Next.js storefront is deployed using **Zoho Catalyst Slate**, which provides a managed hosting environment for frontend applications. The deployment process uses the Catalyst CLI to connect the local project to the Catalyst console, configure Slate, and publish the application.

**1. Install and authenticate the Catalyst CLI**

Install the CLI and log in using your Catalyst account:

```
npm install -g zcatalyst-cli
catalyst login
```

**2. Link the application to Slate**

Navigate to the project directory and link the existing application:

```
cd your-project-directory
catalyst slate:link
```

Select the application directory and configure the detected framework, installation command, build command, and output path as required.

**3. Initialize Slate if required**

If Slate has not already been initialized for the Catalyst project, run:

```
catalyst init slate
```

Choose **Next.js**, provide an application name, and confirm the installation, build, and output configurations.

**4. Install dependencies and verify the build**

```
npm install
npm run build
```

**5. Test the application locally**

```
catalyst serve --only slate
```

This starts the application locally using the development command configured in the Slate configuration.

**6. Configure environment variables**

Add the required application variables, such as `GEMINI_API_KEY` and `GEMINI_MODEL`, in the Slate environment settings. Keep secret keys server-side and do not expose them through client-side variables.

**7. Deploy the application**

Run the following command from the project directory:

```
catalyst deploy slate -m "Initial Slate deployment"
```

For subsequent deployments, the same command can be used to publish the latest changes. To deploy to production:

```
catalyst deploy slate --production
```

**8. Verify the deployment**

After deployment, access the generated Slate URL and verify the storefront, product browsing, AI shopping assistant, and Stripe checkout functionality.

For additional details, refer to the official [Zoho Catalyst Slate CLI Deployment Guide](https://docs.catalyst.zoho.com/en/slate/help/deploy-from-cli/?utm_source=chatgpt.com).

**Note:** If the project is already linked and Slate is configured, you can skip the initialization and linking steps.
