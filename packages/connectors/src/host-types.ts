export type SmtpOptions = {
  subject?: string;
  from?: string;
  transport?: {
    host: string;
    port: number;
    secure: boolean;
    username?: string;
    password?: string;
  };
};
export type HostActionContext = {
  actionMetadata: Record<string, unknown>;
  runMetadata: Record<string, unknown>;
  idempotencyKey: string;
  signal?: AbortSignal;
  parse: (raw: string, metadata: Record<string, unknown>) => string;
  connectionCredentials: (
    connectionId: string,
    connectorKey: string,
  ) => Promise<Record<string, unknown>>;
  sendEmail: (
    to: string,
    body: string,
    idempotencyKey?: string,
    options?: SmtpOptions,
  ) => Promise<{ messageId: string; accepted: unknown[] }>;
  solanaWallet: () => Promise<{
    encryptedSecretKey: string;
    network: string;
  } | null>;
  sendSol: (
    address: string,
    amount: string,
    encryptedSecretKey: string,
  ) => Promise<Record<string, unknown>>;
};
export type HostActionRuntime = {
  key: string;
  versions: Record<number, (context: HostActionContext) => Promise<unknown>>;
};
