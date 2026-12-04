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
