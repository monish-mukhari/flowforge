export function shopDomain() {
  const host = process.env.SHOPIFY_SHOP?.toLowerCase();
  if (!host || !/^[a-z0-9][a-z0-9-]{0,62}\.myshopify\.com$/.test(host))
    throw new Error("Configure SHOPIFY_SHOP.");
  return host;
}
export function wooOrigin() {
  const url = new URL(process.env.WOOCOMMERCE_STORE_URL ?? "");
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("Configure an HTTPS WooCommerce origin.");
  return url.origin;
}
export function storeBase(key: "shopify" | "woocommerce") {
  return key === "shopify"
    ? "https://" + shopDomain() + "/admin/api/2026-04/"
    : wooOrigin() + "/wp-json/wc/v3/";
}
