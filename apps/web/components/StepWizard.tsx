"use client";
import type { ReactNode } from "react";
import { Icon } from "./Icon";
import {
  wizardProgress,
  type WizardRecord,
  type WizardStage,
} from "../lib/step-wizard";

export function StepWizard({
  record,
  onChange,
  setupSignature,
  configureSignature,
  setupErrors,
  configureErrors,
  setup,
  configure,
  test,
  needsConfigure = true,
}: {
  record: WizardRecord;
  onChange: (value: WizardRecord) => void;
  setupSignature: string;
  configureSignature: string;
  setupErrors: string[];
  configureErrors: string[];
  setup: ReactNode;
  configure: ReactNode;
  test: (
    complete: (
      outcome: "passed" | "skipped",
      output?: unknown,
      runId?: string,
    ) => void,
  ) => ReactNode;
  needsConfigure?: boolean;
}) {
  const progress = wizardProgress(
    record,
    setupSignature,
    configureSignature,
    setupErrors,
    configureErrors,
    needsConfigure,
  );
  const stages: WizardStage[] = needsConfigure
    ? ["setup", "configure", "test"]
    : ["setup", "test"];
  const errors = progress.stage === "setup" ? setupErrors : configureErrors;
  return (
    <div className="flex flex-1 flex-col">
      <nav
        aria-label="Step configuration sections"
        className="sticky top-0 z-20 flex border-b border-border bg-surface px-5"
      >
        {stages.map((stage, index) => {
          const enabled =
            stage === "setup" ||
            (stage === "configure"
              ? progress.setupDone
              : progress.configureDone);
          const done =
            stage === "setup"
              ? progress.setupDone
              : stage === "configure"
                ? progress.configureDone
                : progress.complete;
          return (
            <div className="flex items-center" key={stage}>
              <button
                type="button"
                disabled={!enabled}
                aria-current={progress.stage === stage ? "step" : undefined}
                onClick={() => onChange({ ...record, stage })}
                className={`flex items-center gap-2 border-b-2 px-3 py-4 text-xs font-medium capitalize disabled:cursor-not-allowed disabled:opacity-40 ${progress.stage === stage ? "border-accent text-accent" : "border-transparent text-secondary"}`}
              >
                {stage}
                {stage === "test" &&
                  progress.complete &&
                  record.outcome === "skipped" &&
                  " · Skipped"}
                {done ? (
                  stage === "test" && record.outcome === "skipped" ? (
                    <span aria-label="Skipped">—</span>
                  ) : (
                    <Icon name="check" size={13} />
                  )
                ) : (
                  <span
                    aria-hidden="true"
                    className="h-3 w-3 rounded-full border border-current"
                  />
                )}
              </button>
              {index < stages.length - 1 && <Icon name="next" size={13} />}
            </div>
          );
        })}
      </nav>
      <div className="flex flex-1 flex-col p-6">
        {progress.stage === "setup" && setup}
        {progress.stage === "configure" && configure}
        {progress.stage === "test" &&
          test((outcome, output, runId) =>
            onChange({
              ...record,
              stage: "test",
              reviewed: configureSignature,
              outcome,
              output,
              runId,
            }),
          )}
        {progress.stage !== "test" && (
          <div className="sticky bottom-0 mt-auto border-t border-border bg-surface py-4">
            {errors.length > 0 && (
              <ul
                className="mb-4 space-y-1 text-xs text-secondary"
                aria-label="Required fields"
              >
                {errors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            )}
            <button
              type="button"
              disabled={errors.length > 0}
              className="button button-primary w-full disabled:cursor-not-allowed disabled:opacity-40"
              onClick={() =>
                onChange(
                  progress.stage === "setup"
                    ? {
                        ...record,
                        setup: setupSignature,
                        ...(record.setup !== setupSignature
                          ? {
                              reviewed: undefined,
                              outcome: undefined,
                              output: undefined,
                              runId: undefined,
                            }
                          : {}),
                        stage: needsConfigure ? "configure" : "test",
                      }
                    : {
                        ...record,
                        configure: configureSignature,
                        ...(record.configure !== configureSignature
                          ? {
                              reviewed: undefined,
                              outcome: undefined,
                              output: undefined,
                              runId: undefined,
                            }
                          : {}),
                        stage: "test",
                      },
                )
              }
            >
              {errors.length
                ? progress.stage === "setup" &&
                  errors.some((error) => /account|connection/i.test(error))
                  ? "Add account to continue"
                  : "Complete required fields to continue"
                : "Continue"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
