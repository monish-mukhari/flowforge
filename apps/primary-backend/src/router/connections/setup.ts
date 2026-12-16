import { storeBase } from "@repo/connectors/providers/business/stores";
import { HttpError } from "../../errors";

// Only return setup instructions. Never include private hostnames or credentials.
export function setupIssue(key: string): string | undefined {
  switch (key) {
    case "shopify":
    case "woocommerce":
      try {
        storeBase(key);
      } catch {
        return key === "shopify"
          ? "Ask your administrator to configure the Shopify shop domain."
          : "Ask your administrator to configure the WooCommerce store URL.";
      }
      break;
    case "postgresql":
      if (!process.env.POSTGRES_CONNECTOR_HOST)
        return "Ask your administrator to configure the PostgreSQL host.";
      break;
    case "mysql":
      if (!process.env.MYSQL_CONNECTOR_HOST)
        return "Ask your administrator to configure the MySQL host.";
      break;
    case "qdrant":
      if (!process.env.QDRANT_CLOUD_URL)
        return "Ask your administrator to configure the Qdrant cluster.";
      break;
  }
}
export function requireSetup(key: string) {
  const issue = setupIssue(key);
  if (issue) throw new HttpError(503, "CONNECTOR_NOT_CONFIGURED", issue);
}
