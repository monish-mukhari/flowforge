"use client";
import { connectorDefinition, actionEvent } from "@repo/connectors/catalog";
import { SimpleField } from "../connectors/fields/SimpleField";
import { fieldWidgets } from "../connectors/fields/registry";
import { AccountConnection } from "./AccountConnection";
import { ConnectionResourceField } from "./ConnectionResourceField";
import type { AppConnection } from "../lib/types";

export function ConnectorEventConfiguration({
  app,
  phase,
  metadata,
  connections,
  onUpdated,
  onChange,
}: {
  app: string;
  phase: "setup" | "configure";
  metadata: Record<string, string>;
  connections: AppConnection[];
  onUpdated: (values: AppConnection[]) => void;
  onChange: (value: Record<string, string>) => void;
}) {
  const event = actionEvent(app, metadata);
  function change(key: string, value: string) {
    const next = { ...metadata, [key]: value };
    const dependent = connectorDefinition(app)?.dependencies ?? {};
    if (metadata[key] !== value)
      for (const field of dependent[key] ?? []) delete next[field];
    onChange(next);
  }
  if (phase === "setup" && connectorDefinition(app)?.authType !== "OAUTH2")
    return (
      <p className="text-xs text-secondary">
        {event?.description || "Choose an action event."}
      </p>
    );
  if (phase === "setup")
    return (
      <AccountConnection
        provider={app}
        requiredScopes={event?.scopes ?? []}
        connections={connections}
        value={metadata.connectionId || ""}
        onUpdated={onUpdated}
        onChange={(connectionId) => {
          if (connectionId === metadata.connectionId) return;
          const next: Record<string, string> = { ...metadata, connectionId };
          for (const key of connectorDefinition(app)?.accountFields ?? [])
            delete next[key];
          onChange(next);
        }}
      />
    );
  if (!event)
    return (
      <p className="text-xs text-secondary">Choose an action event in Setup.</p>
    );
  return (
    <div className="space-y-6">
      {event.fields.map((field) => {
        const Widget = field.widget ? fieldWidgets[field.widget] : undefined;
        return (
          <div key={field.key} className="space-y-2">
            {Widget ? (
              <Widget metadata={metadata} onChange={onChange} />
            ) : field.resource ? (
              <>
                <ConnectionResourceField
                  key={`${field.key}:${metadata.connectionId}:${metadata.spreadsheetId}:${metadata.sheetId}:${metadata.channel}`}
                  label={field.label}
                  required={field.required}
                  resource={field.resource}
                  connectionId={metadata.connectionId}
                  spreadsheetId={metadata.spreadsheetId}
                  sheetId={metadata.sheetId}
                  channel={metadata.channel}
                  value={metadata[field.key] || ""}
                  placeholder={
                    field.placeholder ||
                    `Enter or map ${field.label.toLowerCase()}`
                  }
                  onChange={(value) => change(field.key, value)}
                />
              </>
            ) : (
              <SimpleField
                field={field}
                value={metadata[field.key] || ""}
                onChange={(value) => change(field.key, value)}
              />
            )}
            {field.help && (
              <p className="text-xs leading-5 text-subtle">{field.help}</p>
            )}
          </div>
        );
      })}
    </div>
  );
}
