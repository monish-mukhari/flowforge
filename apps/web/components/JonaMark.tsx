import Image from "next/image";

export function JonaMark({ size = 36 }: { size?: number }) {
  return (
    <Image
      src="/connectors/jona.svg"
      width={size}
      height={size}
      alt="Jona"
      unoptimized
      className="shrink-0 object-contain"
    />
  );
}
