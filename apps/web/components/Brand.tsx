import Link from "next/link";
import { JonaMark } from "./JonaMark";

export function Brand({
  compact = false,
  href = "/",
}: {
  compact?: boolean;
  href?: string;
  inverse?: boolean;
}) {
  return (
    <Link href={href} className="brand" aria-label="FlowForge home">
      <span
        className="inline-flex items-center justify-center"
        aria-hidden="true"
      >
        <JonaMark size={30} />
      </span>
      <span
        className={`brand-wordmark ${compact ? "brand-wordmark-compact" : ""}`}
      >
        flow<span className="brand-forge">forge</span>
        <span className="brand-dot" aria-hidden="true" />
      </span>
    </Link>
  );
}
