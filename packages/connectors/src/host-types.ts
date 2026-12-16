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
export type ActionContext = {
  actionMetadata: Record<string, unknown>;
  runMetadata: Record<string, unknown>;
  idempotencyKey: string;
  signal?: AbortSignal;
  parse: (raw: string, metadata: Record<string, unknown>) => string;
};
export type CredentialContext = ActionContext & {
  connectionCredentials: (
    connectionId: string,
    connectorKey: string,
  ) => Promise<Record<string, unknown>>;
};
export type EmailContext = CredentialContext & {
  sendEmail: (
    to: string,
    body: string,
    idempotencyKey?: string,
    options?: SmtpOptions,
  ) => Promise<{ messageId: string; accepted: unknown[] }>;
};
export type WalletContext = ActionContext & {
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
export type DataStoreCommand = {
  op: "get" | "set" | "delete" | "increment";
  sourceId?: string;
  ttlMinutes?: number;
  expiresAt?: string | null;
  namespace: string;
  key: string;
  value?: unknown;
  amount?: number;
};
export type HostActionContext = EmailContext &
  WalletContext & {
    dataStore?: (command: DataStoreCommand) => Promise<Record<string, unknown>>;
  };
export type HostActionRuntime = {
  key: string;
  versions: Record<number, (context: HostActionContext) => Promise<unknown>>;
};
