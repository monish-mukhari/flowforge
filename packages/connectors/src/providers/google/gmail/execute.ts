import { createHash } from "node:crypto";
import addressparser from "nodemailer/lib/addressparser";
import { z } from "zod";
import { identifier } from "../../../shared/identifiers";
import { ProviderActionError } from "../../../shared/http-client";
import { GmailClient, messageRecords } from "./client";
function compactMail(
  message: Awaited<ReturnType<GmailClient["message"]>>,
  event: string,
) {
  return {
    ...messageRecords(message, {
      event: "new_email",
      connectionId: "00000000-0000-4000-8000-000000000001",
      labelId: "",
      search: "",
      intervalSeconds: 60,
    })[0]!.data,
    event,
  };
}
function cleanHeader(raw: string) {
  if (/[\r\n\0]/.test(raw))
    throw new ProviderActionError(
      "Email headers cannot contain line breaks.",
      "INVALID_EMAIL_HEADER",
    );
  return raw;
}
const encodedHeader = (raw: string) =>
  `=?UTF-8?B?${Buffer.from(cleanHeader(raw)).toString("base64")}?=`;
function addresses(raw: string) {
  cleanHeader(raw);
  if (!raw.trim()) return "";
  // Respect quoted display names, groups, and bracketed mailboxes when splitting.
  const list = addressparser(raw, { flatten: true }).map(
    (item) => item.address,
  );
  if (
    !list.length ||
    list.some((item) => !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(item))
  )
    throw new ProviderActionError(
      "Enter valid email recipients separated by commas.",
      "INVALID_RECIPIENT",
    );
  return list.join(", ");
}
function labelIds(raw: string) {
  const source = raw.trim().startsWith("[")
    ? JSON.parse(raw)
    : raw
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
  return z
    .array(z.string().regex(/^[A-Za-z0-9_-]{1,200}$/))
    .min(1)
    .max(100)
    .parse(source);
}
export async function executeGmailAction(
  client: GmailClient,
  metadata: Record<string, string>,
  idempotencyKey: string,
): Promise<unknown> {
  const event = metadata.event;
  if (event === "profile") return client.request("profile", "GET");
  const messagePath = () => `messages/${identifier(metadata.messageId!)}`;
  const threadPath = () => `threads/${identifier(metadata.threadId!)}`;
  if (event === "add_label" || event === "remove_label")
    return client.request(`${messagePath()}/modify`, "POST", {
      [event === "add_label" ? "addLabelIds" : "removeLabelIds"]: labelIds(
        metadata.labelIds!,
      ),
    });
  if (event === "remove_thread_label")
    return client.request(`${threadPath()}/modify`, "POST", {
      removeLabelIds: labelIds(metadata.labelIds!),
    });
  if (event === "archive_email")
    return client.request(`${messagePath()}/modify`, "POST", {
      removeLabelIds: ["INBOX"],
    });
  if (event === "delete_email")
    return client.request(`${messagePath()}/trash`, "POST", {});
  if (event === "create_label") {
    const existing = (await client.labels()).find(
      (item) => item.name === metadata.name,
    );
    return (
      existing ??
      client.request("labels", "POST", {
        name: metadata.name,
        labelListVisibility: "labelShow",
        messageListVisibility: "show",
      })
    );
  }
  if (event === "get_conversation") {
    const response = z
      .object({
        id: z.string(),
        messages: z.array(z.object({ id: z.string() })).default([]),
      })
      .parse(
        await client.get(threadPath(), {
          format: "minimal",
          fields: "id,messages.id",
        }),
      );
    if (response.messages.length > 50)
      throw new ProviderActionError(
        "This conversation has more than 50 messages. Select a smaller conversation.",
      );
    const messages = [];
    for (const message of response.messages) {
      messages.push(compactMail(await client.message(message.id), event!));
      if (Buffer.byteLength(JSON.stringify(messages)) > 524288)
        throw new ProviderActionError(
          "Conversation output exceeds 512 KB. Select a smaller conversation.",
        );
    }
    return { threadId: response.id, messages };
  }
  if (event === "get_attachment") {
    const message = await client.message(metadata.messageId!);
    const walk = (part: any): any[] =>
      part ? [part, ...(part.parts ?? []).flatMap(walk)] : [];
    const part = walk(message.payload).find(
      (item) => item.filename === metadata.filename,
    );
    if (!part) return { found: false };
    if (Number(part.body?.size ?? 0) > 262144)
      throw new ProviderActionError(
        "Attachment exceeds the 256 KB action output limit.",
      );
    const attachment = part.body?.attachmentId
      ? z
          .object({ data: z.string(), size: z.number() })
          .parse(
            await client.get(
              `${messagePath()}/attachments/${identifier(part.body.attachmentId)}`,
            ),
          )
      : {
          data: String(part.body?.data ?? ""),
          size: Number(part.body?.size ?? 0),
        };
    if (attachment.data.length > 350000)
      throw new ProviderActionError(
        "Attachment exceeds the 256 KB action output limit.",
      );
    return {
      found: true,
      filename: part.filename,
      mimeType: part.mimeType,
      ...attachment,
    };
  }
  if (event === "find_email" || event === "find_or_send") {
    const result = z
      .object({ messages: z.array(z.object({ id: z.string() })).default([]) })
      .parse(
        await client.get("messages", { q: metadata.query!, maxResults: "1" }),
      );
    if (result.messages[0])
      return {
        found: true,
        message: compactMail(
          await client.message(result.messages[0].id),
          event!,
        ),
      };
    if (event === "find_email") return { found: false };
  }
  const profile = z
    .object({ emailAddress: z.string().email() })
    .parse(await client.get("profile"));
  const reply = ["reply_to_email", "create_draft_reply"].includes(event!);
  const forward = event === "forward_email";
  let subject = metadata.subject || "",
    to = metadata.to || "",
    inReplyTo = "",
    references = "",
    replyThreadId = metadata.threadId || "",
    originalRaw = "";
  if (reply) {
    const data = metadata.messageId
      ? { messages: [{ id: metadata.messageId }] }
      : z
          .object({ messages: z.array(z.object({ id: z.string() })).min(1) })
          .parse(
            await client.get(threadPath(), {
              format: "minimal",
              fields: "messages.id",
            }),
          );
    const messages = await Promise.all(
      data.messages.slice(-10).map((item) => client.message(item.id)),
    );
    const last =
      [...messages]
        .reverse()
        .find((message) => !message.labelIds.includes("SENT")) ??
      messages.at(-1)!;
    replyThreadId = last.threadId;
    const header = (key: string) =>
      last.payload?.headers?.find((item) => item.name.toLowerCase() === key)
        ?.value || "";
    subject ||= /^re:/i.test(header("subject"))
      ? header("subject")
      : `Re: ${header("subject")}`;
    to ||= header("reply-to") || header("from");
    inReplyTo = cleanHeader(header("message-id"));
    references = cleanHeader(
      [header("references"), inReplyTo].filter(Boolean).join(" "),
    );
    if (!inReplyTo)
      throw new ProviderActionError(
        "The conversation has no Message-ID to form a valid reply.",
      );
  }
  if (forward) {
    const original = await client.message(metadata.messageId!);
    const header =
      original.payload?.headers?.find(
        (item) => item.name.toLowerCase() === "subject",
      )?.value ?? "";
    subject = /^fwd:/i.test(header) ? header : `Fwd: ${header}`;
    originalRaw = z
      .object({ raw: z.string() })
      .parse(
        await client.get(messagePath(), { format: "raw", fields: "raw" }),
      ).raw;
  }
  const recipientHeaders = [
    ["To", addresses(to)],
    ["Cc", addresses(metadata.cc || "")],
    ["Bcc", addresses(metadata.bcc || "")],
  ].filter(([, value]) => value);
  const draft = ["create_draft", "create_draft_reply"].includes(event!);
  if (!draft && !recipientHeaders.length)
    throw new ProviderActionError("A sent email requires a recipient.");
  const stableId = `${createHash("sha256").update(idempotencyKey).digest("hex")}@flowforge.local`;
  if (!draft) {
    const previous = z
      .object({
        messages: z
          .array(z.object({ id: z.string(), threadId: z.string().optional() }))
          .default([]),
      })
      .parse(
        await client.get("messages", {
          q: `in:sent rfc822msgid:${stableId}`,
          maxResults: "1",
        }),
      );
    if (previous.messages[0])
      return { ...previous.messages[0], recovered: true };
  }
  const headers = [
    `From: ${metadata.fromName ? `${encodedHeader(metadata.fromName)} ` : ""}<${profile.emailAddress}>`,
    ...recipientHeaders.map(([key, value]) => `${key}: ${value}`),
    `Subject: ${encodedHeader(subject)}`,
    `Message-ID: <${stableId}>`,
    "MIME-Version: 1.0",
    ...(metadata.replyTo ? [`Reply-To: ${addresses(metadata.replyTo)}`] : []),
    ...(reply
      ? [`In-Reply-To: ${inReplyTo}`, `References: ${references}`]
      : []),
  ];
  const textBody =
    Buffer.from(metadata.body || "")
      .toString("base64")
      .match(/.{1,76}/g)
      ?.join("\r\n") || "";
  let mime: string;
  if (forward) {
    const boundary = `flowforge_${createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 24)}`;
    // Attach the original RFC822 message, preserving its complete original attachments.
    const original =
      Buffer.from(originalRaw, "base64url")
        .toString("base64")
        .match(/.{1,76}/g)
        ?.join("\r\n") || "";
    mime = [
      ...headers,
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      textBody,
      `--${boundary}`,
      'Content-Type: message/rfc822; name="forwarded-email.eml"',
      'Content-Disposition: attachment; filename="forwarded-email.eml"',
      "Content-Transfer-Encoding: base64",
      "",
      original,
      `--${boundary}--`,
      "",
    ].join("\r\n");
  } else
    mime = [
      ...headers,
      `Content-Type: ${metadata.bodyType === "html" ? "text/html" : "text/plain"}; charset=UTF-8`,
      "Content-Transfer-Encoding: base64",
      "",
      textBody,
      "",
    ].join("\r\n");
  const message = {
    raw: Buffer.from(mime).toString("base64url"),
    ...(reply ? { threadId: identifier(replyThreadId) } : {}),
  };
  return client.request(
    draft ? "drafts" : "messages/send",
    "POST",
    draft ? { message } : message,
  );
}
