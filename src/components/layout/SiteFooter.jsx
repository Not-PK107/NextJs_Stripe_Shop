import Link from "next/link";
import { Separator } from "@/components/ui/separator";

export function SiteFooter({
  shopName = "Kanso",
  shopDescription = "",
}) {
  return (
    <footer className="storefront-surface-footer border-t border-border">
      <div className="storefront-container py-12 lg:py-16">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
          <div className="space-y-3 md:col-span-6">
            <Link
              href="/"
              className="font-heading inline-flex items-center gap-2.5 text-base font-semibold tracking-tight"
            >
              <span className="flex size-7 items-center justify-center rounded-(--storefront-radius-badge) bg-primary text-xs font-bold text-primary-foreground shadow-xs">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  className="size-4"
                  aria-hidden="true"
                >
                  <path d="M12 3L4 9l8 6 8-6-8-6z" />
                  <path d="M4 15l8 6 8-6" />
                </svg>
              </span>
              <span>{shopName}</span>
            </Link>
            <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
              {shopDescription ||
                `Official online storefront for ${shopName}, powered by Next.js and Stripe.`}
            </p>
          </div>

          <div className="space-y-3 md:col-span-3">
            <h3 className="storefront-kicker">Store</h3>
            <ul className="space-y-2 text-sm">
              <li>
                <Link
                  href="/"
                  className="text-muted-foreground transition-colors hover:text-foreground"
                >
                  Home
                </Link>
              </li>
              <li>
                <Link
                  href="/wishlist"
                  className="text-muted-foreground transition-colors hover:text-foreground"
                >
                  Wishlist
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-3 md:col-span-3">
            <h3 className="storefront-kicker">Checkout</h3>
            <ul className="space-y-2 text-sm">
              <li>
                <Link
                  href="/checkout"
                  className="text-muted-foreground transition-colors hover:text-foreground"
                >
                  Shopping Bag &amp; Checkout
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <Separator className="my-8" />

        <div className="flex flex-col items-start justify-between gap-4 text-xs text-muted-foreground sm:flex-row sm:items-center">
          <p>
            &copy; {new Date().getFullYear()} {shopName}. All rights reserved.
          </p>
          <p>Secure checkout powered by Stripe.</p>
        </div>
      </div>
    </footer>
  );
}
