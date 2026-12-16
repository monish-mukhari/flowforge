"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { WorkflowPlan } from "@repo/ai/workflow-plan";
import { JonaWorkspace, type JonaSessionState } from "./JonaWorkspace";
import { JonaMark } from "./JonaMark";
import { LoadingDots } from "./LoadingDots";
import { Icon } from "./Icon";
import { jonaText, JONA_HISTORY_UPDATED_EVENT } from "../lib/jona";
import { api, getErrorMessage } from "../lib/api";

type Generation = {
  id: string;
  message: string;
  status: string;
  plan: WorkflowPlan | null;
  errorCode?: string | null;
  draftId: string | null;
};
type Conversation = {
  id: string;
  title: string;
  draftId: string | null;
  generations: Generation[];
  draft: {
    id: string;
    name: string;
    status: string;
    publishedVersion: number | null;
  } | null;
};
const examples = [
  "When a new Gmail email arrives, summarize it with Jona and send the summary to Slack.",
  "When a website enquiry reaches a webhook, add its name and email to Google Sheets and notify sales in Slack.",
  "Every hour, call our reporting API and email a summary to our team.",
];
function requestIdentifier() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 15) | 64;
  bytes[8] = (bytes[8]! & 63) | 128;
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
function generationFailure(code?: string | null) {
  if (code?.includes("429") || code?.includes("CAPACITY"))
    return "The AI provider is at its usage limit. Your credits were refunded. Please try again later.";
  if (code?.includes("TIMEOUT") || code?.includes("NETWORK"))
    return "The AI provider could not respond in time. Your credits were refunded. Please try again.";
  if (code && /PROVIDER_(400|401|403|404)$/.test(code))
    return "The AI provider rejected this request. Your credits were refunded. Ask your administrator to check the model and provider configuration.";
  return "Jona could not complete this request. Your credits were refunded. Please try again.";
}
function chatError(caught: unknown) {
  return caught instanceof Error && !("response" in caught)
    ? caught.message
    : getErrorMessage(caught);
}

export function JonaChat() {
  const search = useSearchParams();
  const router = useRouter();
  const selectedId = search.get("chat") ?? undefined;
  const startNew = search.get("new") === "1";
  const [newChatVersion, setNewChatVersion] = useState(0);
  const [session, setSession] = useState<JonaSessionState>({
    busy: false,
    loading: true,
  });
  return (
    <JonaWorkspace
      activeId={selectedId ?? (!startNew ? session.conversationId : undefined)}
      busy={session.busy}
      loading={session.loading}
      onNewChat={() => {
        if (session.busy || session.loading) return;
        if (startNew && !selectedId)
          setNewChatVersion((version) => version + 1);
        else router.push("/jona?new=1");
      }}
    >
      <ChatSession
        key={`${selectedId ?? (startNew ? "new" : "latest")}:${newChatVersion}`}
        selectedId={selectedId}
        startNew={startNew}
        onStateChange={setSession}
      />
    </JonaWorkspace>
  );
}

function ChatSession({
  selectedId,
  startNew,
  onStateChange,
}: {
  selectedId?: string;
  startNew: boolean;
  onStateChange: (state: JonaSessionState) => void;
}) {
  const router = useRouter();
  const [conversation, setConversation] = useState<Conversation>();
  const [available, setAvailable] = useState(false);
  const [started, setStarted] = useState(false);
  const [pendingMessage, setPendingMessage] = useState<string>();
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const active = useRef(true);
  const inFlight = useRef(false);
  const requestId = useRef<string>();
  useEffect(() => {
    onStateChange({ conversationId: conversation?.id, busy, loading });
  }, [conversation?.id, busy, loading, onStateChange]);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function refreshAgent() {
    const response = await api.get("/api/v1/workflow-generations/agent");
    if (active.current) setAvailable(response.data.available);
  }
  async function loadConversation(id: string) {
    const response = await api.get(
      `/api/v1/workflow-generations/conversations/${id}`,
    );
    if (active.current) setConversation(response.data.conversation);
    return response.data.conversation as Conversation;
  }
  useEffect(() => {
    let live = true;
    setLoading(true);
    setError("");
    (async () => {
      await refreshAgent();
      const id =
        selectedId ??
        (!startNew
          ? (await api.get("/api/v1/workflow-generations/conversation")).data
              .conversation?.id
          : undefined);
      if (id && live) {
        const chat = await loadConversation(id);
        if (live) setStarted(chat.generations.length > 0);
      }
    })()
      .catch((caught) => {
        if (live) setError(getErrorMessage(caught));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [attempt, selectedId, startNew]);
  useEffect(() => {
    const element = input.current;
    if (element) {
      element.style.height = "auto";
      element.style.height = `${Math.min(element.scrollHeight, 200)}px`;
    }
  }, [message]);
  useEffect(() => {
    const element = input.current;
    if (!element) return;
    let previousWidth = 0;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === previousWidth) return;
      previousWidth = element.clientWidth;
      element.style.height = "auto";
      element.style.height = `${Math.min(element.scrollHeight, 200)}px`;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [conversation, busy]);

  async function finishTurn(id: string, chatId: string) {
    const deadline = Date.now() + 130_000;
    let generation: Generation;
    do {
      generation = (await api.get(`/api/v1/workflow-generations/${id}`)).data
        .generation;
      if (generation.status !== "PENDING") break;
      if (Date.now() > deadline)
        throw new Error(
          "Jona is still responding. Reopen this conversation to check again.",
        );
      await new Promise((resolve) => setTimeout(resolve, 1500));
    } while (active.current);
    if (!active.current) return;
    if (generation!.status === "READY" && generation!.plan?.canCreate)
      await api.post(`/api/v1/workflow-generations/${id}/draft`, {});
    if (generation!.status === "FAILED")
      throw new Error(
        "Jona could not complete that request. Your credits were refunded. Please try again.",
      );
    await loadConversation(chatId);
  }
  async function send() {
    if (inFlight.current || !message.trim()) return;
    if (!available) return;
    const text = message.trim();
    setStarted(true);
    setPendingMessage(text);
    setMessage("");
    inFlight.current = true;
    setBusy(true);
    setError("");
    let chatId = conversation?.id;
    const previousTurnId = conversation?.generations.at(-1)?.id;
    try {
      if (!chatId) {
        chatId = (
          await api.post("/api/v1/workflow-generations/conversations", {})
        ).data.conversation.id;
        await loadConversation(chatId!);
      }
      requestId.current ??= requestIdentifier();
      const response = await api.post(
        "/api/v1/workflow-generations",
        {
          requestId: requestId.current,
          prompt: text,
          conversationId: chatId,
        },
        { timeout: 75000 },
      );
      requestId.current = undefined;
      setMessage("");
      await loadConversation(chatId!);
      setPendingMessage(undefined);
      await finishTurn(response.data.generation.id, chatId!);
    } catch (caught) {
      if (active.current) setError(chatError(caught));
      if (
        caught &&
        typeof caught === "object" &&
        "response" in caught &&
        caught.response
      )
        requestId.current = undefined;
      if (chatId) {
        const recovered = await loadConversation(chatId).catch(() => undefined);
        if (!recovered || recovered.generations.at(-1)?.id === previousTurnId)
          setMessage(text);
      } else setMessage(text);
    } finally {
      inFlight.current = false;
      window.dispatchEvent(new Event(JONA_HISTORY_UPDATED_EVENT));
      if (active.current) {
        setBusy(false);
        setPendingMessage(undefined);
        void refreshAgent().catch(() => undefined);
        if (chatId && chatId !== selectedId)
          router.replace(`/jona?chat=${chatId}`);
      }
    }
  }
  async function resumeTurn(generation: Generation, discard = false) {
    if (inFlight.current || !conversation) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      if (discard)
        await api.post(
          `/api/v1/workflow-generations/${generation.id}/discard`,
          {},
        );
      else await finishTurn(generation.id, conversation.id);
      requestId.current = undefined;
      setMessage("");
      await loadConversation(conversation.id);
    } catch (caught) {
      if (active.current) setError(chatError(caught));
    } finally {
      inFlight.current = false;
      window.dispatchEvent(new Event(JONA_HISTORY_UPDATED_EVENT));
      if (active.current) {
        setBusy(false);
        void refreshAgent().catch(() => undefined);
      }
    }
  }
  const last = conversation?.generations.at(-1);
  const unfinished =
    last &&
    (last.status === "PENDING" ||
      (last.status === "READY" && last.plan?.canCreate))
      ? last
      : undefined;
  const locked =
    !!conversation?.draft &&
    (conversation.draft.status !== "DRAFT" ||
      conversation.draft.publishedVersion !== null);
  const canSend =
    !loading &&
    !busy &&
    !unfinished &&
    !locked &&
    available &&
    message.trim().length >= 1;
  return (
    <>
      <div className="jona-chat-messages">
        <div
          className="jona-chat-content"
          data-welcome={!started && !conversation?.generations.length}
        >
          {loading ? (
            <LoadingDots label="Loading chat" />
          ) : !started && !conversation?.generations.length ? (
            <div className="jona-chat-welcome">
              <JonaMark size={48} />
              <h2 className="mt-5 text-3xl font-semibold tracking-tight sm:text-4xl">
                What would you like to automate?
              </h2>
              <p className="mx-auto mt-4 max-w-xl text-sm leading-6 text-secondary">
                Describe your process. Review your unpublished workflow in My
                workflows, then tell me what to change here.
              </p>
              <div className="mt-7 grid gap-3 xl:grid-cols-3">
                {examples.map((example) => (
                  <button
                    key={example}
                    className="border border-border bg-surface p-4 text-left text-sm leading-6 text-secondary transition-colors hover:border-accent-border hover:text-foreground"
                    onClick={() => {
                      setMessage(example);
                      input.current?.focus();
                    }}
                  >
                    {example}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-7">
              {conversation?.generations.map((turn) => (
                <div key={turn.id} className="space-y-5">
                  <div className="jona-user-message">
                    {jonaText(turn.message)}
                  </div>
                  <div className="jona-assistant-message flex items-start gap-3">
                    <div className="flex h-7 shrink-0 items-center">
                      <JonaMark size={26} />
                    </div>
                    <div className="min-w-0 flex-1 space-y-2 text-base leading-7 text-secondary">
                      {turn.status === "PENDING" ? (
                        <LoadingDots label="Jona is responding" />
                      ) : turn.status === "FAILED" ? (
                        <p>{generationFailure(turn.errorCode)}</p>
                      ) : turn.status === "DISCARDED" ? (
                        <p>
                          This reply was discarded. Your workflow is unchanged.
                        </p>
                      ) : (
                        <>
                          {turn.plan?.canCreate && (
                            <p className="whitespace-pre-wrap break-words">
                              {jonaText(turn.plan.description)}
                            </p>
                          )}
                          {turn.plan?.questions.map((item) => (
                            <p key={item}>{jonaText(item)}</p>
                          ))}
                          {turn.plan?.unsupported.map((item) => (
                            <p key={item}>{jonaText(item)}</p>
                          ))}
                          {!turn.plan?.canCreate &&
                            !turn.plan?.questions.length &&
                            !turn.plan?.unsupported.length && (
                              <p>Tell me what you would like to automate.</p>
                            )}
                          {turn.status === "CREATED" && turn.draftId && (
                            <Link
                              href={
                                locked
                                  ? `/zap/${turn.draftId}`
                                  : `/zap/create?edit=${turn.draftId}`
                              }
                              className="inline-flex items-center text-sm font-medium text-accent hover:underline"
                            >
                              Review workflow
                            </Link>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {pendingMessage && (
                <div className="jona-user-message">
                  {jonaText(pendingMessage)}
                </div>
              )}
            </div>
          )}
          {busy &&
            !conversation?.generations.some(
              (turn) => turn.status === "PENDING",
            ) && (
              <div className="mt-5 flex items-center gap-3">
                <JonaMark size={26} />
                <LoadingDots label="Jona is responding" />
              </div>
            )}
          {unfinished && !busy && (
            <div className="mt-5 flex flex-wrap gap-2">
              <button
                className="button button-primary"
                onClick={() => void resumeTurn(unfinished)}
              >
                {unfinished.status === "PENDING"
                  ? "Check response"
                  : "Save changes"}
              </button>
              {unfinished.status === "READY" && (
                <button
                  className="button button-secondary"
                  onClick={() => void resumeTurn(unfinished, true)}
                >
                  Discard reply
                </button>
              )}
            </div>
          )}
          <div ref={end} />
        </div>
      </div>
      <footer className="px-5 pb-5 pt-3 sm:px-8">
        <div className="jona-composer-wrap">
          {error && (
            <div role="alert" className="mb-3 text-sm text-accent">
              {error}
              <button
                className="ml-2 underline"
                disabled={busy}
                onClick={() => setAttempt((value) => value + 1)}
              >
                Refresh
              </button>
            </div>
          )}
          {locked && (
            <p className="mb-3 text-sm text-secondary">
              This workflow has been published. Start a new chat to create
              another draft.
            </p>
          )}
          {!loading && !available && (
            <p className="mb-3 text-sm text-secondary">
              The FlowForge agent is temporarily unavailable. Please try again
              later.
            </p>
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (canSend) void send();
            }}
            className="jona-composer"
          >
            <label htmlFor="jona-message" className="sr-only">
              Message Jona
            </label>
            <textarea
              ref={input}
              id="jona-message"
              rows={1}
              maxLength={4000}
              value={message}
              disabled={busy || loading || locked || !!unfinished}
              onChange={(event) => {
                setMessage(event.target.value);
                requestId.current = undefined;
              }}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  if (canSend) void send();
                }
              }}
              placeholder={
                conversation?.draftId
                  ? "Tell Jona what to change…"
                  : "Describe your workflow…"
              }
            />
            <button
              type="submit"
              aria-label="Send message"
              disabled={!canSend}
              className="button button-primary h-8 w-8 shrink-0 p-0"
            >
              <Icon name="back" size={18} className="rotate-90" />
            </button>
          </form>
        </div>
      </footer>
    </>
  );
}
