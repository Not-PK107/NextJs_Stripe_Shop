import {
  DEFAULT_CATEGORIES,
  DEFAULT_PRODUCTS,
  STORE_CURRENCY,
  getRecommendationsForProduct,
} from "@/lib/catalog";

const MAX_SEARCH_LIMIT = 8;
const MAX_CLIENT_CATALOG_ITEMS = 50;

function getVariantPrices(product) {
  const prices = (product.variants || [])
    .map((v) => Number(v?.price?.amount))
    .filter((n) => Number.isFinite(n));
  if (prices.length > 0) return prices;
  const fallback = Number(product.priceRange?.minVariantPrice?.amount);
  return Number.isFinite(fallback) ? [fallback] : [0];
}

function getCompareAtPrice(product) {
  const amount = Number(product.compareAtPriceRange?.minVariantPrice?.amount);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

/**
 * Validate and sanitize an optional catalog array sent from browser LocalStorage,
 * falling back to DEFAULT_PRODUCTS when absent or invalid.
 */
export function sanitizeCatalogProducts(rawCatalog) {
  if (!Array.isArray(rawCatalog) || rawCatalog.length === 0) {
    return DEFAULT_PRODUCTS;
  }

  const sanitized = [];
  const seenIds = new Set();

  for (const item of rawCatalog.slice(0, MAX_CLIENT_CATALOG_ITEMS)) {
    if (!item || typeof item !== "object") continue;
    const id = typeof item.id === "string" ? item.id.trim().slice(0, 80) : "";
    const handle =
      typeof item.handle === "string" ? item.handle.trim().slice(0, 120) : "";
    const title =
      typeof item.title === "string" ? item.title.trim().slice(0, 160) : "";
    if (!id || !handle || !title || seenIds.has(id)) continue;

    seenIds.add(id);

    const variants = Array.isArray(item.variants)
      ? item.variants
          .slice(0, 20)
          .filter((v) => v && typeof v === "object" && typeof v.id === "string")
          .map((v) => ({
            id: v.id.trim().slice(0, 80),
            title: String(v.title || "Default").trim().slice(0, 80),
            availableForSale: Boolean(v.availableForSale),
            selectedOptions: Array.isArray(v.selectedOptions)
              ? v.selectedOptions.slice(0, 5)
              : [],
            price: {
              amount: String(
                Number.isFinite(Number(v.price?.amount))
                  ? Number(v.price.amount)
                  : 0
              ),
              currencyCode: String(
                v.price?.currencyCode || STORE_CURRENCY
              ).slice(0, 10),
            },
          }))
      : [];

    const minAmount = Number(item.priceRange?.minVariantPrice?.amount);
    const maxAmount = Number(item.priceRange?.maxVariantPrice?.amount);
    const safeMin = Number.isFinite(minAmount) ? minAmount : 0;
    const safeMax = Number.isFinite(maxAmount) ? maxAmount : safeMin;

    sanitized.push({
      id,
      handle,
      title,
      description: String(item.description || "").slice(0, 1000),
      availableForSale: Boolean(item.availableForSale),
      productType: String(item.productType || "").slice(0, 80),
      vendor: String(item.vendor || "").slice(0, 80),
      tags: Array.isArray(item.tags)
        ? item.tags.filter((t) => typeof t === "string").slice(0, 15)
        : [],
      categoryHandles: Array.isArray(item.categoryHandles)
        ? item.categoryHandles.filter((c) => typeof c === "string").slice(0, 10)
        : [],
      createdAt: String(item.createdAt || ""),
      bestsellerScore: Number.isFinite(Number(item.bestsellerScore))
        ? Number(item.bestsellerScore)
        : 0,
      featuredImage:
        item.featuredImage && typeof item.featuredImage.url === "string"
          ? {
              url: item.featuredImage.url.slice(0, 300),
              altText: String(item.featuredImage.altText || title).slice(0, 160),
            }
          : null,
      images: Array.isArray(item.images) ? item.images.slice(0, 5) : [],
      options: Array.isArray(item.options) ? item.options.slice(0, 5) : [],
      priceRange: {
        minVariantPrice: { amount: String(safeMin), currencyCode: STORE_CURRENCY },
        maxVariantPrice: { amount: String(safeMax), currencyCode: STORE_CURRENCY },
      },
      compareAtPriceRange: item.compareAtPriceRange || null,
      variants,
    });
  }

  return sanitized.length > 0 ? sanitized : DEFAULT_PRODUCTS;
}

export function formatProductForAssistant(
  product,
  { includeFullDetails = false } = {}
) {
  if (!product) return null;
  const variants = product.variants || [];
  const inStockVariants = variants.filter((v) => v.availableForSale);
  const prices = getVariantPrices(product);
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const compareAtPrice = getCompareAtPrice(product);
  const primaryImage = product.featuredImage || product.images?.[0] || null;
  const defaultVariant = inStockVariants[0] || variants[0] || null;

  const base = {
    id: product.id,
    handle: product.handle,
    defaultVariantId: defaultVariant?.id || null,
    title: product.title,
    description: product.description,
    vendor: product.vendor || null,
    productType: product.productType || null,
    categories: (product.categoryHandles || []).map((handle) => {
      const cat = DEFAULT_CATEGORIES.find((c) => c.handle === handle);
      return cat ? cat.title : handle;
    }),
    tags: product.tags || [],
    availableForSale: Boolean(
      product.availableForSale &&
        (variants.length === 0 || inStockVariants.length > 0)
    ),
    inStockVariantCount: inStockVariants.length,
    totalVariantCount: variants.length,
    priceAmount: minPrice,
    maxPriceAmount: maxPrice,
    compareAtPriceAmount: compareAtPrice,
    currencyCode:
      product.priceRange?.minVariantPrice?.currencyCode || STORE_CURRENCY,
    image: primaryImage
      ? {
          url: primaryImage.url,
          altText: primaryImage.altText || product.title,
        }
      : null,
  };

  if (!includeFullDetails) {
    return base;
  }

  return {
    ...base,
    options: product.options || [],
    variants: variants.map((v) => ({
      id: v.id,
      title: v.title,
      availableForSale: Boolean(v.availableForSale),
      priceAmount: Number(v.price?.amount || minPrice),
      currencyCode: v.price?.currencyCode || STORE_CURRENCY,
      selectedOptions: v.selectedOptions || [],
    })),
  };
}

function matchesCategory(product, categoryInput) {
  if (!categoryInput || typeof categoryInput !== "string") return true;
  const normalized = categoryInput.trim().toLowerCase();
  if (!normalized || normalized === "all") return true;

  const matchingCategoryHandles = new Set(
    DEFAULT_CATEGORIES.filter(
      (cat) =>
        cat.handle.toLowerCase() === normalized ||
        cat.title.toLowerCase().includes(normalized) ||
        normalized.includes(cat.handle.toLowerCase())
    ).map((cat) => cat.handle.toLowerCase())
  );

  return (product.categoryHandles || []).some((handle) => {
    const h = handle.toLowerCase();
    return (
      h === normalized ||
      h.includes(normalized) ||
      matchingCategoryHandles.has(h)
    );
  });
}

function matchesPriceRange(product, minPrice, maxPrice) {
  const hasMin = typeof minPrice === "number" && Number.isFinite(minPrice);
  const hasMax = typeof maxPrice === "number" && Number.isFinite(maxPrice);
  if (!hasMin && !hasMax) return true;

  const prices = getVariantPrices(product);
  return prices.some((price) => {
    if (hasMin && price < minPrice) return false;
    if (hasMax && price > maxPrice) return false;
    return true;
  });
}

function matchesQuery(product, queryInput) {
  if (!queryInput || typeof queryInput !== "string") return true;
  const normalized = queryInput.trim().toLowerCase();
  if (!normalized) return true;

  const tokens = normalized.split(/\s+/).filter(Boolean);
  const categoryTitles = (product.categoryHandles || [])
    .map((h) => DEFAULT_CATEGORIES.find((c) => c.handle === h)?.title || h)
    .join(" ");
  const variantText = (product.variants || []).map((v) => v.title).join(" ");

  const haystack = [
    product.title,
    product.description,
    product.vendor,
    product.productType,
    categoryTitles,
    variantText,
    ...(product.tags || []),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return tokens.every((token) => haystack.includes(token));
}

function sortProducts(list, sort) {
  if (sort === "PRICE_ASC") {
    return [...list].sort(
      (a, b) =>
        Math.min(...getVariantPrices(a)) - Math.min(...getVariantPrices(b))
    );
  }
  if (sort === "PRICE_DESC") {
    return [...list].sort(
      (a, b) =>
        Math.min(...getVariantPrices(b)) - Math.min(...getVariantPrices(a))
    );
  }
  if (sort === "NEWEST") {
    return [...list].sort(
      (a, b) =>
        new Date(b.createdAt || 0).getTime() -
        new Date(a.createdAt || 0).getTime()
    );
  }
  return [...list].sort(
    (a, b) => (b.bestsellerScore || 0) - (a.bestsellerScore || 0)
  );
}

/**
 * Tool 1: Search products by keywords, features, and sort order.
 */
export function searchProducts(
  { query = "", sort = "BEST_SELLING", limit = 6 } = {},
  products = DEFAULT_PRODUCTS
) {
  const safeLimit = Math.max(
    1,
    Math.min(MAX_SEARCH_LIMIT, Math.trunc(Number(limit) || 6))
  );
  const matched = products.filter((p) => matchesQuery(p, query));
  return sortProducts(matched, sort)
    .slice(0, safeLimit)
    .map((p) => formatProductForAssistant(p, { includeFullDetails: false }));
}

/**
 * Tool 2: Filter products by category, price range, brand, stock, and optional keywords.
 */
export function filterProducts(
  {
    query = "",
    category = "",
    minPrice = null,
    maxPrice = null,
    brand = "",
    inStockOnly = false,
    sort = "BEST_SELLING",
    limit = 6,
  } = {},
  products = DEFAULT_PRODUCTS
) {
  const parsedMin =
    minPrice !== null && minPrice !== undefined && minPrice !== ""
      ? Number(minPrice)
      : null;
  const parsedMax =
    maxPrice !== null && maxPrice !== undefined && maxPrice !== ""
      ? Number(maxPrice)
      : null;
  const normalizedBrand =
    typeof brand === "string" ? brand.trim().toLowerCase() : "";
  const safeLimit = Math.max(
    1,
    Math.min(MAX_SEARCH_LIMIT, Math.trunc(Number(limit) || 6))
  );

  const matched = products.filter((product) => {
    if (!matchesCategory(product, category)) return false;
    if (!matchesPriceRange(product, parsedMin, parsedMax)) return false;
    if (
      normalizedBrand &&
      !(product.vendor || "").toLowerCase().includes(normalizedBrand)
    ) {
      return false;
    }
    if (inStockOnly) {
      const variants = product.variants || [];
      const hasStock =
        Boolean(product.availableForSale) &&
        (variants.length === 0 || variants.some((v) => v.availableForSale));
      if (!hasStock) return false;
    }
    if (!matchesQuery(product, query)) return false;
    return true;
  });

  return sortProducts(matched, sort)
    .slice(0, safeLimit)
    .map((p) => formatProductForAssistant(p, { includeFullDetails: false }));
}

function resolveProduct(
  { productId = "", handle = "", title = "" } = {},
  products = DEFAULT_PRODUCTS
) {
  const normId = String(productId || "").trim().toLowerCase();
  const normHandle = String(handle || "").trim().toLowerCase();
  const normTitle = String(title || "").trim().toLowerCase();

  if (normId) {
    const byId = products.find((p) => p.id.toLowerCase() === normId);
    if (byId) return byId;
  }
  if (normHandle) {
    const byHandle = products.find((p) => p.handle.toLowerCase() === normHandle);
    if (byHandle) return byHandle;
  }
  if (normTitle) {
    const exactTitle = products.find(
      (p) => p.title.toLowerCase() === normTitle
    );
    if (exactTitle) return exactTitle;
    const partialTitle = products.find((p) =>
      p.title.toLowerCase().includes(normTitle)
    );
    if (partialTitle) return partialTitle;
  }
  return null;
}

/**
 * Tool 3: Retrieve full authoritative details for a single product.
 */
export function getProductDetails(
  identifier = {},
  products = DEFAULT_PRODUCTS
) {
  const product = resolveProduct(identifier, products);
  if (!product) {
    return { found: false, product: null };
  }
  return {
    found: true,
    product: formatProductForAssistant(product, { includeFullDetails: true }),
  };
}

/**
 * Tool 4: Compare 2 to 4 products side-by-side.
 */
export function compareProducts(
  { productIds = [], handles = [], titles = [] } = {},
  products = DEFAULT_PRODUCTS
) {
  const seenIds = new Set();
  const resolved = [];

  const addIfResolved = (candidate) => {
    if (candidate && !seenIds.has(candidate.id) && resolved.length < 4) {
      seenIds.add(candidate.id);
      resolved.push(
        formatProductForAssistant(candidate, { includeFullDetails: true })
      );
    }
  };

  if (Array.isArray(productIds)) {
    for (const id of productIds) {
      addIfResolved(resolveProduct({ productId: id }, products));
    }
  }
  if (Array.isArray(handles)) {
    for (const handle of handles) {
      addIfResolved(resolveProduct({ handle }, products));
    }
  }
  if (Array.isArray(titles)) {
    for (const title of titles) {
      addIfResolved(resolveProduct({ title }, products));
    }
  }

  return {
    count: resolved.length,
    products: resolved,
  };
}

/**
 * Tool 5: Recommend products or cheaper alternatives.
 */
export function recommendProducts(
  { productId = "", handle = "", maxPrice = null, category = "", limit = 4 } = {},
  products = DEFAULT_PRODUCTS
) {
  const safeLimit = Math.max(
    1,
    Math.min(MAX_SEARCH_LIMIT, Math.trunc(Number(limit) || 4))
  );
  const anchor =
    productId || handle ? resolveProduct({ productId, handle }, products) : null;

  if (anchor) {
    const anchorMinPrice = Math.min(...getVariantPrices(anchor));
    let recs = getRecommendationsForProduct(anchor, products, products.length);
    if (maxPrice !== null && maxPrice !== undefined && Number.isFinite(Number(maxPrice))) {
      recs = recs.filter((p) => matchesPriceRange(p, null, Number(maxPrice)));
    } else if (
      recs.some((p) => Math.min(...getVariantPrices(p)) < anchorMinPrice)
    ) {
      // Prioritize cheaper or similar items when no explicit maxPrice is set
      recs = [...recs].sort(
        (a, b) =>
          Math.min(...getVariantPrices(a)) - Math.min(...getVariantPrices(b))
      );
    }
    return recs
      .slice(0, safeLimit)
      .map((p) => formatProductForAssistant(p, { includeFullDetails: false }));
  }

  return filterProducts(
    { category, maxPrice, inStockOnly: true, sort: "BEST_SELLING", limit: safeLimit },
    products
  );
}
