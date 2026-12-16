import { connectorDefinitions } from "@repo/connectors/catalog";
import { AppIcon } from "./AppIcon";

// Use the catalog so the landing page stays in sync with supported apps.
const apps = connectorDefinitions
  .filter((app) => app.provider !== "builtin" && app.icon?.src)
  .map((app) => ({ id: app.key, name: app.name }));

export function IntegrationMarquee() {
  return (
    <div className="integration-marquee" aria-label="Available integrations">
      <div
        className="integration-marquee-track"
        style={{ animationDuration: Math.max(40, apps.length * 2.5) + "s" }}
      >
        {[false, true].map((copy) => (
          <ul
            key={String(copy)}
            className={
              "integration-marquee-group" +
              (copy ? " integration-marquee-copy" : "")
            }
            aria-hidden={copy || undefined}
          >
            {apps.map((app) => (
              <li key={app.id} className="integration-marquee-app">
                <span aria-hidden="true">
                  <AppIcon app={app} size="sm" />
                </span>
                <span>{app.name}</span>
              </li>
            ))}
          </ul>
        ))}
      </div>
    </div>
  );
}
