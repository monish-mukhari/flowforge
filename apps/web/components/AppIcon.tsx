import Image from "next/image";
import type { AppOption } from "../lib/types";
import { Icon, type IconName } from "./Icon";

const providers: Record<string, string> = {
  ai: "/connectors/jona.svg",
  email: "/connectors/gmail.png",
  gmail: "/connectors/gmail.png",
  "google-sheets": "/connectors/googlesheets.png",
  slack: "/connectors/slack-mark.png",
  solana: "/connectors/solana-mark.svg",
};
const builtins: Record<string, IconName> = {
  ai: "spark",
  webhook: "webhook",
  http: "http",
  schedule: "schedule",
  polling: "polling",
  filter: "filter",
  branch: "branch",
  transform: "transform",
  delay: "delay",
  loop: "loop",
};
export function AppIcon({
  app,
  size = "md",
}: {
  app?: (Pick<AppOption, "id" | "name"> & { image?: string }) | null;
  size?: "sm" | "md" | "lg";
}) {
  const id = app?.id || "";
  const pixels = size === "sm" ? 28 : size === "lg" ? 44 : 36;
  const iconSize = size === "sm" ? 16 : size === "lg" ? 24 : 20;
  const source = providers[id];
  return (
    <span
      className={`app-icon ${source ? "app-icon-provider" : ""}`}
      style={{ width: pixels, height: pixels }}
      role="img"
      aria-label={app?.name || "Choose an app"}
    >
      {source ? (
        <Image
          src={source}
          width={32}
          height={32}
          alt=""
          className="h-[72%] w-[72%] object-contain"
        />
      ) : (
        <Icon
          name={builtins[id] || (app ? "layers" : "plus")}
          size={iconSize}
        />
      )}
    </span>
  );
}
