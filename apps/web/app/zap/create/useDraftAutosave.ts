import { useEffect, useState } from "react";
import { api } from "../../../lib/api";
import type { AppOption } from "../../../lib/types";
import { type DraftAction, buildPayload } from "./draft";

export function useDraftAutosave({
  dirty,
  loading,
  editId,
  actions,
  name,
  trigger,
  triggerMetadata,
  valid,
  setDirty,
}: {
  dirty: boolean;
  loading: boolean;
  editId: string | null;
  actions: DraftAction[];
  name: string;
  trigger: AppOption | undefined;
  triggerMetadata: Record<string, string>;
  valid: boolean;
  setDirty: (value: boolean) => void;
}) {
  const [autosaveState, setAutosaveState] = useState<
    "idle" | "saving" | "saved" | "local" | "error"
  >("idle");
  useEffect(() => {
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [dirty]);

  useEffect(() => {
    if (loading) {
      setAutosaveState("idle");
      return;
    }
    if (!dirty) return;
    let active = true;
    const timer = window.setTimeout(() => {
      const localDraft = {
        name,
        triggerId: trigger?.id,
        actions: actions.map((action) => ({
          appId: action.app?.id,
          editor: action.editor,
          metadata: action.metadata,
        })),
      };
      window.localStorage.setItem(
        editId
          ? `flowforge:workflow-draft:${editId}`
          : "flowforge:new-workflow-draft",
        JSON.stringify(localDraft),
      );
      if (!editId || !trigger || !valid) {
        setAutosaveState("local");
        return;
      }
      setAutosaveState("saving");
      void api
        .patch(
          `/api/v1/zap/${editId}`,
          buildPayload(name, trigger, triggerMetadata, actions),
        )
        .then(() => {
          if (!active) return;
          setDirty(false);
          setAutosaveState("saved");
          window.localStorage.removeItem(`flowforge:workflow-draft:${editId}`);
        })
        .catch(() => {
          if (active) setAutosaveState("error");
        });
    }, 800);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    actions,
    dirty,
    editId,
    loading,
    name,
    trigger,
    triggerMetadata,
    valid,
    setDirty,
  ]);
  return autosaveState;
}
