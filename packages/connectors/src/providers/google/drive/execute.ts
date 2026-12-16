import { randomUUID } from "node:crypto";
import { ProviderActionError } from "../../../shared/http-client";
import type { OAuthActionContext } from "../../../runtime-types";

const base = "https://www.googleapis.com/drive/v3/";
const fields = "id,name,mimeType,size,webViewLink,parents";
async function request(
  url: URL,
  token: string,
  signal: AbortSignal | undefined,
  body?: string,
  contentType?: string,
  binary = false,
) {
  const write = body !== undefined;
  try {
    const response = await fetch(url, {
      method: write ? "POST" : "GET",
      body,
      redirect: "error",
      headers: {
        authorization: `Bearer ${token}`,
        ...(contentType ? { "content-type": contentType } : {}),
      },
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(12000)])
        : AbortSignal.timeout(12000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (write && response.status >= 500) throw new Error();
      throw new ProviderActionError(
        response.status === 401
          ? "Reconnect Google Drive in Setup."
          : response.status === 403
            ? "Check file access and reconnect Google Drive with the required permissions."
            : `Google Drive rejected this request (HTTP ${response.status}).`,
        response.status === 401
          ? "CONNECTION_RECONNECT_REQUIRED"
          : response.status === 403
            ? "CONNECTION_PERMISSIONS_REQUIRED"
            : response.status === 429
              ? "PROVIDER_RATE_LIMITED"
              : "PROVIDER_ACTION_FAILED",
      );
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.length;
      if (size > (binary ? 32768 : 2097152)) {
        await reader.cancel();
        throw new ProviderActionError(
          "Google Drive response exceeds the supported size.",
          "PROVIDER_RESPONSE_TOO_LARGE",
        );
      }
      chunks.push(chunk.value);
    }
    return Buffer.concat(chunks);
  } catch (error) {
    if (error instanceof ProviderActionError) throw error;
    throw new ProviderActionError(
      write
        ? "Google Drive write outcome unknown. Check Drive before replaying."
        : "Google Drive could not return a valid response.",
      write ? "PROVIDER_WRITE_UNCERTAIN" : "PROVIDER_UNAVAILABLE",
    );
  }
}
function file(data: any) {
  if (
    !data ||
    typeof data.id !== "string" ||
    typeof data.name !== "string" ||
    typeof data.mimeType !== "string"
  )
    throw new Error("Invalid Drive file response.");
  return {
    fileId: data.id,
    name: data.name,
    mimeType: data.mimeType,
    size: data.size ?? null,
    url: data.webViewLink ?? "",
    parents: data.parents ?? [],
  };
}
export async function executeDrive({
  token,
  metadata: input,
  signal,
}: OAuthActionContext) {
  if (input.event === "quota") {
    const buffer = await request(
      new URL("about?fields=storageQuota", base),
      token,
      signal,
    );
    const data = JSON.parse(buffer.toString("utf8"));
    if (!data.storageQuota)
      throw new Error("Drive did not return storage details.");
    return { storageQuota: data.storageQuota };
  }
  let url = new URL(
    input.event === "find_files"
      ? "files"
      : "files/" + encodeURIComponent(input.fileId!),
    base,
  );
  let body: string | undefined, contentType: string | undefined;
  if (input.event === "find_files") {
    url.search = new URLSearchParams({
      q: input.query
        ? `trashed = false and (${input.query})`
        : "trashed = false",
      pageSize: "100",
      fields: `nextPageToken,files(${fields})`,
      ...(input.pageToken ? { pageToken: input.pageToken } : {}),
    }).toString();
  } else if (input.event === "download_file")
    url.searchParams.set("alt", "media");
  else url.searchParams.set("fields", fields);
  if (input.event === "upload_file") {
    const raw = input.content ?? "";
    if (
      input.encoding === "base64" &&
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
        raw,
      )
    )
      throw new ProviderActionError("Enter valid padded Base64 content.");
    const data = Buffer.from(
      raw,
      input.encoding === "base64" ? "base64" : "utf8",
    );
    if (data.length > 32768)
      throw new ProviderActionError("File content exceeds 32 KiB.");
    const boundary = "flowforge_" + randomUUID();
    const mimeType = input.mimeType || "text/plain";
    // Base64 transfer encoding keeps arbitrary bytes out of multipart delimiters.
    body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: input.name, mimeType, ...(input.parentId ? { parents: [input.parentId] } : {}) })}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\nContent-Transfer-Encoding: base64\r\n\r\n${data.toString("base64")}\r\n--${boundary}--`;
    contentType = `multipart/related; boundary=${boundary}`;
    url = new URL("https://www.googleapis.com/upload/drive/v3/files");
    url.search = new URLSearchParams({
      uploadType: "multipart",
      fields,
    }).toString();
  }
  const buffer = await request(
    url,
    token,
    signal,
    body,
    contentType,
    input.event === "download_file",
  );
  if (input.event === "download_file")
    return {
      fileId: input.fileId,
      content: buffer.toString("base64"),
      encoding: "base64",
      size: buffer.length,
    };
  try {
    const data = JSON.parse(buffer.toString("utf8"));
    const result =
      input.event === "find_files"
        ? {
            items:
              Array.isArray(data.files) && data.files.length <= 100
                ? data.files.map(file)
                : (() => {
                    throw new Error();
                  })(),
            nextPageToken:
              typeof data.nextPageToken === "string"
                ? data.nextPageToken
                : null,
          }
        : file(data);
    if (JSON.stringify(result).length > 64000) throw new Error();
    return result;
  } catch {
    throw new ProviderActionError(
      input.event === "upload_file"
        ? "Google Drive write outcome unknown. Check Drive before replaying."
        : "Google Drive returned an invalid or oversized response.",
      input.event === "upload_file"
        ? "PROVIDER_WRITE_UNCERTAIN"
        : "PROVIDER_UNAVAILABLE",
    );
  }
}
