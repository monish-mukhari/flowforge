import { redirect } from "next/navigation";
export default async function GenerateWorkflowPage({
  searchParams,
}: {
  searchParams: Promise<{ generation?: string }>;
}) {
  const { generation } = await searchParams;
  redirect(
    generation ? `/jona?generation=${encodeURIComponent(generation)}` : "/jona",
  );
}
