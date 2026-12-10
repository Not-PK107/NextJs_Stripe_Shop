import Link from "next/link";
import { Package } from "lucide-react";
import {
  DEFAULT_PRODUCTS,
  SHOP_INFO,
  filterAndSortProducts,
} from "@/lib/catalog";
import { buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { ProductCard } from "@/components/product/ProductCard";

export default async function HomePage({ searchParams }) {
  const resolvedParams = searchParams ? await searchParams : {};
  const query = typeof resolvedParams?.q === "string" ? resolvedParams.q : "";
  const products = filterAndSortProducts(DEFAULT_PRODUCTS, {
    query,
    sort: "CREATED_AT",
  });

  return (
    <div className="storefront-container storefront-section">
      <div className="mb-8 flex flex-col justify-between gap-4 border-b border-border pb-6 sm:flex-row sm:items-end">
        <div className="space-y-1.5">
          <h1 className="storefront-heading text-2xl font-semibold sm:text-3xl">
            {SHOP_INFO.name}
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            {query.trim()
              ? `Showing results for "${query.trim()}"`
              : SHOP_INFO.description}
          </p>
        </div>
        {query.trim() && (
          <Link
            href="/"
            className={buttonVariants({
              variant: "outline",
              size: "sm",
              className: "self-start sm:self-auto",
            })}
          >
            Clear Search
          </Link>
        )}
      </div>

      {products.length > 0 ? (
        <div className="grid grid-cols-2 gap-4 sm:gap-6 md:grid-cols-3 lg:grid-cols-4">
          {products.map((product, index) => (
            <ProductCard
              key={product.id}
              product={product}
              eager={index < 4}
            />
          ))}
        </div>
      ) : (
        <Empty className="border py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Package />
            </EmptyMedia>
            <EmptyTitle>No products found</EmptyTitle>
            <EmptyDescription>
              {query.trim()
                ? "Try a different search term or clear your search."
                : "Check back shortly for newly added catalog items."}
            </EmptyDescription>
          </EmptyHeader>
          {query.trim() && (
            <EmptyContent>
              <Link href="/" className={buttonVariants({ variant: "outline" })}>
                Show All Products
              </Link>
            </EmptyContent>
          )}
        </Empty>
      )}
    </div>
  );
}
