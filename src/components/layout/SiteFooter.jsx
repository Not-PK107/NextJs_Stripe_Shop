import Link from "next/link";

export function SiteFooter({ shopName = "Store" }) {
  return (
    <footer className="storefront-surface-footer border-t border-border">
      <div className="storefront-container flex flex-col items-start justify-between gap-4 py-6 text-xs text-muted-foreground sm:flex-row sm:items-center">
        <p>
          &copy; {new Date().getFullYear()} {shopName}. Powered by Stripe.
        </p>
        <nav aria-label="Footer" className="flex items-center gap-5">
          <Link href="/" className="transition-colors hover:text-foreground">
            Products
          </Link>
          <Link
            href="/wishlist"
            className="transition-colors hover:text-foreground"
          >
            Wishlist
          </Link>
          <Link
            href="/checkout"
            className="transition-colors hover:text-foreground"
          >
            Checkout
          </Link>
        </nav>
      </div>
    </footer>
  );
}
