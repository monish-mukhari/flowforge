"use client";
import { useEffect, useRef, useState } from "react";
import { api, getErrorMessage } from "../lib/api";
import { isAxiosError } from "axios";
import { HOOKS_URL } from "../app/config";
import { Select } from "./Select";

type Capture = {
  id: string;
  payload: Record<string, unknown>;
  createdAt: string;
};
type Session = { id: string; expiresAt: string };
export function TriggerTest({
  triggerId,
  configuration,
  workflowId,
  name,
  onDraft,
  onSelect,
}: {
  triggerId: "webhook" | "polling" | "gmail" | "google-sheets";
  configuration: Record<string, string>;
  workflowId?: string;
  name: string;
  onDraft: (id: string) => void;
  onSelect: (sample: Record<string, unknown>) => void;
}) {
  const [session, setSession] = useState<Session>();
  const [savedId, setSavedId] = useState(workflowId);
  const [url, setUrl] = useState("");
  const [signed, setSigned] = useState(false);
  const [captures, setCaptures] = useState<Capture[]>([]);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const [sample, setSample] = useState("{}");
  const draftId = useRef(crypto.randomUUID());
  const initialRequest = useRef(crypto.randomUUID());
  const lifetime = useRef(0);
  const draftCallback = useRef(onDraft);
  draftCallback.current = onDraft;
  const sheets = triggerId === "google-sheets";
  const gmail = triggerId === "gmail";
  const polling = triggerId !== "webhook";
  async function start(requestId = crypto.randomUUID()) {
    const active = lifetime.current;
    setBusy(true);
    setError("");
    setCaptures([]);
    setSelected("");
    try {
      let id = savedId;
      if (!id) {
        const response = await api.post("/api/v1/zap/trigger-test-draft", {
          draftId: draftId.current,
          name: name.trim() || "Untitled workflow",
          triggerId,
          configuration,
        });
        id = String(response.data.zapId);
        if (active !== lifetime.current) return;
        setSavedId(id);
        draftCallback.current(id);
      }
      const response = await api.post(
        `/api/v1/zap/${id}/trigger-test-sessions`,
        { requestId, triggerId, configuration },
      );
      if (active !== lifetime.current) return;
      setSession(response.data.session);
      setSigned(response.data.requireSignature);
      setCaptures(response.data.captures);
      setSelected(response.data.captures[0]?.id ?? "");
      if (!polling)
        setUrl(
          `${HOOKS_URL.replace(/\/hooks\/catch\/?$/, "/hooks/test")}/${id}/${response.data.webhookToken}?session=${response.data.session.id}`,
        );
      if (polling && !response.data.captures.length)
        setError(
          sheets
            ? "No spreadsheet records were found. Add a data row or worksheet and test again."
            : gmail
              ? "No matching Gmail records were found. Check your mailbox and search query, or try again after receiving matching mail."
              : "The endpoint returned no records. Check the Key field or try again when a record exists.",
        );
    } catch (caught) {
      if (active === lifetime.current) setError(getErrorMessage(caught));
    } finally {
      if (active === lifetime.current) setBusy(false);
    }
  }
  useEffect(() => {
    const active = ++lifetime.current;
    if (!polling) void start(initialRequest.current);
    return () => {
      lifetime.current = active + 1;
    };
    // Configuration changes remount this component with a new test session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!listening || !session || !savedId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const response = await api.get(
          `/api/v1/zap/${savedId}/trigger-test-sessions/${session!.id}`,
        );
        if (!active) return;
        if (response.data.captures.length) {
          setCaptures(response.data.captures);
          setSelected(response.data.captures[0].id);
          setListening(false);
          return;
        }
      } catch (caught) {
        if (active) {
          setError(getErrorMessage(caught));
          setListening(false);
          if (isAxiosError(caught) && caught.response?.status === 410) {
            setSession(undefined);
            setUrl("");
          }
        }
        return;
      }
      if (active) timer = setTimeout(refresh, 2000);
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [listening, session, savedId]);
  const record = captures.find((item) => item.id === selected);
  return (
    <div className="flex flex-1 flex-col gap-5">
      {!polling && (
        <section className="rounded-lg border border-border bg-surface-strong p-4">
          <h3 className="text-xs font-semibold">Your test webhook URL</h3>
          <p className="mt-1 text-xs leading-5 text-secondary">
            Send a GET, POST, or PUT request to capture a sample. Test requests
            never run workflow actions.
          </p>
          <div className="mt-3 flex gap-2">
            <input
              aria-label="Test webhook URL"
              readOnly
              value={url}
              placeholder={
                busy ? "Generating URL…" : "Start a test to generate the URL"
              }
              className="min-w-0 flex-1 rounded border border-border bg-surface p-2 text-xs"
            />
            <button
              type="button"
              disabled={!url}
              className="rounded border border-border bg-surface px-2 text-xs disabled:opacity-40"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
                  setCopied(true);
                } catch {
                  setError("Select and copy the URL manually.");
                }
              }}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          {signed && (
            <p className="mt-3 text-xs text-warning">
              This workflow requires a valid X-FlowForge-Signature header from
              your sending integration.
            </p>
          )}
          <p className="mt-2 text-xs text-subtle">
            This URL expires after ten minutes. The published workflow uses its
            separate live webhook URL.
          </p>
        </section>
      )}
      <div>
        <h3 className="text-sm font-semibold">
          {polling
            ? sheets
              ? "Test your Google Sheets trigger"
              : gmail
                ? "Test your Gmail trigger"
                : "Test your polling trigger"
            : listening
              ? "We’re listening!"
              : captures.length
                ? "We found a request"
                : "Test your trigger"}
        </h3>
        <p className="mt-2 text-xs leading-5 text-secondary">
          {polling
            ? sheets
              ? "Read sample rows, worksheets, or spreadsheets from the connected account. No actions run and the published polling checkpoint is unchanged."
              : gmail
                ? "Find recent matching records in your connected Gmail account. Testing only reads sample data and does not run actions or advance the published polling checkpoint."
                : "Fetch the configured URL once and inspect the selected JSON records. No actions will run."
            : listening
              ? "Send a request from your app to the test URL above. We’ll look for its records here."
              : "Use a real request to check the event and child-key configuration before continuing."}
        </p>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded border border-danger-border bg-danger-soft p-3 text-xs leading-5 text-danger"
        >
          {error}
        </p>
      )}
      {captures.length > 0 && (
        <section className="space-y-3">
          <span className="block text-xs font-medium">
            Choose a sample record
          </span>
          <Select
            label="Captured trigger record"
            value={selected}
            onChange={setSelected}
            className="w-full"
            options={captures.map((item, index) => ({
              value: item.id,
              label: `Record ${index + 1} · ${new Date(item.createdAt).toLocaleTimeString()}`,
            }))}
          />
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded border border-border p-3 text-xs">
            {JSON.stringify(record?.payload, null, 2)}
          </pre>
          <button
            type="button"
            className="button button-primary w-full"
            disabled={!record}
            onClick={() => record && onSelect(record.payload)}
          >
            Continue with selected record
          </button>
        </section>
      )}
      <div className="mt-auto space-y-3 border-t border-border pt-4">
        <button
          type="button"
          disabled={busy || (!polling && !session && !error)}
          className="button button-primary w-full disabled:opacity-40"
          onClick={() => {
            setCopied(false);
            if (
              polling ||
              !session ||
              Date.parse(session.expiresAt) <= Date.now()
            )
              void start();
            else {
              setError("");
              setListening((value) => !value);
            }
          }}
        >
          {busy
            ? polling
              ? "Fetching records…"
              : "Preparing test…"
            : polling
              ? "Test trigger"
              : listening
                ? "Stop listening"
                : session
                  ? "Test trigger"
                  : "Start new test"}
        </button>
        <button
          type="button"
          className="w-full text-xs text-secondary underline"
          onClick={() => setManual((value) => !value)}
        >
          {manual ? "Hide manual sample" : "Use a manual sample instead"}
        </button>
        {manual && (
          <div className="space-y-3">
            <p className="text-xs leading-5 text-secondary">
              A manual sample prepares field mappings; it does not verify
              delivery from your app.
            </p>
            <label className="block text-xs">
              Trigger sample (JSON object)
              <textarea
                aria-label="Trigger sample (JSON object)"
                value={sample}
                maxLength={64000}
                onChange={(event) => setSample(event.target.value)}
                rows={6}
                className="mt-2 w-full rounded border border-border-strong bg-surface p-3 text-xs"
              />
            </label>
            <button
              type="button"
              className="button button-secondary w-full"
              onClick={() => {
                try {
                  const parsed = JSON.parse(sample);
                  if (
                    !parsed ||
                    typeof parsed !== "object" ||
                    Array.isArray(parsed)
                  )
                    throw new Error();
                  onSelect(parsed);
                } catch {
                  setError("Enter a valid JSON object for your manual sample.");
                }
              }}
            >
              Continue with manual sample
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
