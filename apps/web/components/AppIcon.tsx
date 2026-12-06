import { connectorDefinition } from "@repo/connectors/catalog";
import Image from "next/image";
import type { AppOption } from "../lib/types";
import { Icon, type IconName } from "./Icon";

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
  const branding = connectorDefinition(id)?.icon;
  const source = branding?.src;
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
          name={(branding?.name as IconName) || (app ? "layers" : "plus")}
          size={iconSize}
        />
      )}
    </span>
  );
}
