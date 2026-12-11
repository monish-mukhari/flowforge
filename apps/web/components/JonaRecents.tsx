"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Icon } from "./Icon";
import { DeleteJonaChatDialog } from "./DeleteJonaChatDialog";
import { api } from "../lib/api";
import { jonaText, JONA_HISTORY_UPDATED_EVENT } from "../lib/jona";

type RecentChat = { id: string; title: string };
export function JonaRecents({ activeId }: { activeId?: string }) {
  const router = useRouter();
  const [pendingDelete, setPendingDelete] = useState<RecentChat>();
  const contentId = useId();
  const [expanded, setExpanded] = useState(true);
  const [chats, setChats] = useState<RecentChat[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const request = useRef({ version: 0 });
  const load = useCallback(async (after?: string) => {
    const version = ++request.current.version;
    setLoading(true);
    setFailed(false);
    try {
      const response = await api.get(
        "/api/v1/workflow-generations/conversations",
        { params: { cursor: after } },
      );
      if (version !== request.current.version) return;
      setChats((previous) =>
        after
          ? [
              ...new Map(
                [...previous, ...response.data.conversations].map(
                  (chat: RecentChat) => [chat.id, chat],
                ),
              ).values(),
            ]
          : response.data.conversations,
      );
      setCursor(response.data.nextCursor);
    } catch {
      if (version === request.current.version) setFailed(true);
    } finally {
      if (version === request.current.version) setLoading(false);
    }
  }, []);
  useEffect(() => {
    setExpanded(
      window.localStorage.getItem("flowforge-jona-recents-expanded") !==
        "false",
    );
    const requests = request.current;
    const refresh = () => {
      void load();
    };
    refresh();
    window.addEventListener(JONA_HISTORY_UPDATED_EVENT, refresh);
    return () => {
      ++requests.version;
      window.removeEventListener(JONA_HISTORY_UPDATED_EVENT, refresh);
    };
  }, [load]);
  async function deleteChat(chat: RecentChat) {
    await api.delete(`/api/v1/workflow-generations/conversations/${chat.id}`);
    ++request.current.version;
    setChats((previous) => previous.filter((item) => item.id !== chat.id));
    setPendingDelete(undefined);
    window.dispatchEvent(new Event(JONA_HISTORY_UPDATED_EVENT));
    const search = new URLSearchParams(window.location.search);
    if (
      chat.id === activeId ||
      search.get("chat") === chat.id ||
      (!activeId && !search.has("chat") && search.get("new") !== "1")
    )
      router.replace("/jona?new=1");
  }
  return (
    <section aria-label="Recent Jona chats" className="jona-recents">
      <h2 className="mb-2 text-sm font-medium text-secondary">
        <button
          type="button"
          className="inline-flex items-center gap-1 px-2.5 py-1 leading-5"
          aria-expanded={expanded}
          aria-controls={contentId}
          onClick={() => {
            const next = !expanded;
            setExpanded(next);
            window.localStorage.setItem(
              "flowforge-jona-recents-expanded",
              String(next),
            );
          }}
        >
          Recents
          <Icon
            name="chevron"
            size={14}
            className={expanded ? "" : "-rotate-90"}
          />
        </button>
      </h2>
      <div id={contentId} hidden={!expanded}>
        <nav aria-label="Recent conversations" className="space-y-1">
          {chats.map((chat) => (
            <div key={chat.id} className="jona-recent-row">
              <Link
                href={`/jona?chat=${chat.id}`}
                aria-current={chat.id === activeId ? "page" : undefined}
                className="jona-recent-link"
                title={jonaText(chat.title)}
              >
                <span className="min-w-0 truncate">{jonaText(chat.title)}</span>
              </Link>
              <button
                type="button"
                className="jona-chat-delete"
                aria-label={`Delete chat: ${jonaText(chat.title)}`}
                title="Delete chat"
                onClick={() => setPendingDelete(chat)}
              >
                <Icon name="trash" size={15} />
              </button>
            </div>
          ))}
        </nav>
        {!loading && !failed && !chats.length && (
          <p className="px-2.5 text-sm leading-5 text-subtle">
            Your conversations will appear here.
          </p>
        )}
        {failed ? (
          <button
            type="button"
            className="px-2.5 py-2 text-sm text-secondary underline"
            onClick={() => void load(cursor ?? undefined)}
          >
            Could not load chats. Retry
          </button>
        ) : cursor ? (
          <button
            type="button"
            disabled={loading}
            className="px-2.5 py-2 text-sm text-secondary hover:text-foreground"
            onClick={() => void load(cursor)}
          >
            {loading ? "Loading…" : "Show more"}
          </button>
        ) : loading ? (
          <p className="px-2.5 text-sm text-subtle">Loading chats…</p>
        ) : null}
      </div>
      {pendingDelete && (
        <DeleteJonaChatDialog
          title={pendingDelete.title}
          onCancel={() => setPendingDelete(undefined)}
          onDelete={() => deleteChat(pendingDelete)}
        />
      )}
    </section>
  );
}
