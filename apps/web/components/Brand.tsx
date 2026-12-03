import Link from "next/link";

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
      <span className="brand-mark" aria-hidden="true">
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3" y="3" width="6" height="6" rx="1.5" />
          <rect x="15" y="15" width="6" height="6" rx="1.5" />
          <path d="M9 6h5a4 4 0 0 1 4 4v5M6 9v9h9" />
        </svg>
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
