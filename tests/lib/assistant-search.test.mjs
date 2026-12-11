import test from "node:test";
import assert from "node:assert/strict";
import {
  compareProducts,
  filterProducts,
  getProductDetails,
  recommendProducts,
  sanitizeCatalogProducts,
  searchProducts,
} from "../../src/lib/assistant-search.js";

test("searchProducts matches keywords and features deterministically", () => {
  const usbResults = searchProducts({ query: "usb-c" });
  assert.equal(usbResults.length, 1);
  assert.equal(usbResults[0].id, "prod_gan_charging_station");

  const missing = searchProducts({ query: "espresso machine" });
  assert.deepEqual(missing, []);
});

test("filterProducts filters by maxPrice, price range, category, brand, and availability", () => {
  const under5000 = filterProducts({ maxPrice: 5000, sort: "PRICE_ASC" });
  assert.ok(under5000.length > 0);
  assert.ok(under5000.every((p) => p.priceAmount <= 5000));

  const range = filterProducts({
    minPrice: 2000,
    maxPrice: 6000,
    sort: "PRICE_ASC",
  });
  assert.ok(range.length > 0);
  assert.ok(
    range.every((p) => p.maxPriceAmount >= 2000 && p.priceAmount <= 6000)
  );
  assert.ok(!range.some((p) => p.id === "prod_stoneware_carafe"));
  assert.ok(!range.some((p) => p.id === "prod_arc_desk_lamp"));

  const byCategory = filterProducts({ category: "lighting-power" });
  assert.equal(byCategory.length, 2);

  const byBrand = filterProducts({ brand: "Foundry Works" });
  assert.equal(byBrand.length, 1);
  assert.equal(byBrand[0].id, "prod_machined_pen");

  const inStock = filterProducts({ inStockOnly: true, limit: 8 });
  assert.equal(inStock.length, 8);
});

test("getProductDetails, compareProducts, and recommendProducts return authoritative catalog records", () => {
  const detail = getProductDetails({ handle: "arc-led-task-lamp" });
  assert.equal(detail.found, true);
  assert.equal(detail.product.priceAmount, 6499);
  assert.equal(detail.product.variants.length, 2);

  const notFound = getProductDetails({ title: "Nonexistent Product" });
  assert.equal(notFound.found, false);
  assert.equal(notFound.product, null);

  const compared = compareProducts({
    handles: ["arc-led-task-lamp", "compact-gan-charging-hub"],
  });
  assert.equal(compared.count, 2);
  assert.equal(compared.products[0].id, "prod_arc_desk_lamp");
  assert.equal(compared.products[1].id, "prod_gan_charging_station");

  const cheaperAlts = recommendProducts({
    handle: "arc-led-task-lamp",
    maxPrice: 5000,
  });
  assert.ok(cheaperAlts.length > 0);
  assert.ok(cheaperAlts.every((p) => p.priceAmount <= 5000));
});

test("sanitizeCatalogProducts validates browser-supplied catalog data and falls back safely", () => {
  const custom = sanitizeCatalogProducts([
    {
      id: "prod_local_laptop",
      handle: "local-laptop",
      title: "Ultrabook Laptop 14",
      description: "Lightweight laptop under 40,000",
      availableForSale: true,
      categoryHandles: ["electronics"],
      priceRange: { minVariantPrice: { amount: "38999", currencyCode: "INR" } },
      variants: [
        {
          id: "var_laptop_1",
          title: "8GB / 512GB",
          availableForSale: true,
          price: { amount: "38999", currencyCode: "INR" },
        },
      ],
    },
  ]);

  assert.equal(custom.length, 1);
  assert.equal(custom[0].id, "prod_local_laptop");

  const found = filterProducts({ query: "laptop", maxPrice: 40000 }, custom);
  assert.equal(found.length, 1);
  assert.equal(found[0].priceAmount, 38999);

  // Invalid/empty array falls back to DEFAULT_PRODUCTS
  const fallback = sanitizeCatalogProducts([]);
  assert.equal(fallback.length, 8);
});
