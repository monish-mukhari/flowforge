import type { Logger } from "pino";
import { metadataSchema } from "./dispatch-action";
import { executionErrorMessage } from "./execution-policy";

async function withTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
) {
  let timer: NodeJS.Timeout | undefined;
  const controller = new AbortController();
  try {
    return await Promise.race([
      operation(controller.signal),
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error("ACTION_TIMEOUT"));
          controller.abort();
        }, timeoutMs);
        timer.unref();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

type Step = {
  id: string;
  actionType: string;
  attemptCount: number;
  input: unknown;
};
type Output = Record<string, unknown>;
type Lifecycle<S extends Step> = {
  claim: (runId: string, stage: number) => Promise<S | null>;
  renew: (step: S) => Promise<void>;
  execute: (step: S, signal: AbortSignal) => Promise<Output>;
  complete: (step: S, output: Output) => Promise<void>;
  fail: (step: S, error: unknown) => Promise<void>;
  logger: Pick<Logger, "debug" | "info" | "warn" | "error">;
  leaseMs: number;
  timeoutMs: number;
};
export function createStepProcessor<S extends Step>({
  claim,
  renew,
  execute,
  complete,
  fail,
  logger,
  leaseMs,
  timeoutMs,
}: Lifecycle<S>) {
  return async function processEvent(zapRunId: string, stage: number) {
    const step = await claim(zapRunId, stage);
    if (!step) {
      logger.debug(
        { zapRunId, stage },
        "duplicate, early, or completed event ignored",
      );
      return;
    }
    const context = {
      zapRunId,
      stage,
      actionType: step.actionType,
      attempt: step.attemptCount,
    };
    const heartbeat = setInterval(
      () => {
        void renew(step).catch(() =>
          logger.error(context, "worker lease renewal failed"),
        );
      },
      Math.max(1000, Math.floor(leaseMs / 3)),
    );
    heartbeat.unref();
    try {
      let output: Output;
      try {
        output = await withTimeout(
          (signal) => execute(step, signal),
          timeoutMs,
        );
      } catch (error) {
        if (metadataSchema.safeParse(step.input).data?.onError !== "continue") {
          await fail(step, error);
          return;
        }
        await complete(step, {
          error: executionErrorMessage(error),
          continued: true,
        });
        logger.warn(context, "workflow step failed and continued by policy");
        return;
      }
      // A failed commit must reach the queue consumer, never the action's onError policy.
      await complete(step, output);
      logger.info(context, "workflow step completed");
    } finally {
      clearInterval(heartbeat);
    }
  };
}
