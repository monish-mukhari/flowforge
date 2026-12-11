export type JonaCatalog = {
  balance: number;
  starterCredits: number;
  tiers: Array<{
    id: string;
    name: string;
    credits: number;
    description: string;
    available: boolean;
  }>;
  models: Array<{
    id: string;
    name: string;
    provider: string;
    tier: string;
    managed: boolean;
  }>;
  usage: Array<{
    id: string;
    runId: string;
    workflowId: string;
    tier: string;
    model: string;
    credits: number;
    status: string;
    createdAt: string;
  }>;
};

export const JONA_HISTORY_UPDATED_EVENT = "flowforge:jona-history-updated";

/** Model replies are plain text; decode escaped spaces without rendering HTML. */
export function jonaText(text: string) {
  return text.replace(
    /&#(x[0-9a-f]+|\d+);|&(nbsp|amp|quot|apos|lt|gt);/gi,
    (entity, numeric: string | undefined, named: string | undefined) => {
      if (numeric) {
        const code = numeric.toLowerCase().startsWith("x")
          ? parseInt(numeric.slice(1), 16)
          : Number(numeric);
        return code > 0 &&
          code <= 0x10ffff &&
          !(code >= 0xd800 && code <= 0xdfff)
          ? String.fromCodePoint(code)
          : entity;
      }
      return (
        (
          {
            nbsp: " ",
            amp: "&",
            quot: '"',
            apos: "'",
            lt: "<",
            gt: ">",
          } as Record<string, string>
        )[named!.toLowerCase()] ?? entity
      );
    },
  );
}
