"use client";

import { getAccessToken, getApiBaseUrl, refreshAccessToken } from "@/lib/api/client";
import { createPresignedMediaUrl } from "@/lib/api/media";
import { prepareChecklistPhoto } from "@/lib/utils/mediaUpload";
import { isAppKnownOffline } from "@/lib/utils/networkStatus";

/** The API's multipart limit is 10 MB; bigger files (videos) go straight to storage. */
const SERVER_MAX_BYTES = 9.5 * 1024 * 1024;
const TIMEOUT_MS = 120_000;

export const SUPPORT_UPLOAD_FAILED = "Couldn't send. Check your internet and tap to try again.";

class UploadError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

type Progress = (percent: number) => void;

/** Photos are shrunk on the phone first (a few hundred KB instead of several MB). */
export const prepareSupportFile = async (file: File): Promise<File> => {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  try {
    const blob = await prepareChecklistPhoto(file, 1600);
    return new File([blob], "photo.jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
};

const viaServer = (file: File, onProgress?: Progress) => {
  const send = (token?: string) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      const form = new FormData();
      form.append("file", file, file.name || "file");
      form.append("category", "SUPPORT_CHAT");
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${getApiBaseUrl()}/media/upload`);
      if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
      xhr.onload = () => resolve({ status: xhr.status, body: xhr.responseText });
      xhr.onerror = () => reject(new UploadError(SUPPORT_UPLOAD_FAILED));
      xhr.ontimeout = () => reject(new UploadError(SUPPORT_UPLOAD_FAILED, 408));
      xhr.timeout = TIMEOUT_MS;
      xhr.send(form);
    });
  return (async () => {
    let res = await send(getAccessToken());
    if (res.status === 401) {
      const token = await refreshAccessToken();
      if (token) res = await send(token);
    }
    if (res.status < 200 || res.status >= 300) throw new UploadError(SUPPORT_UPLOAD_FAILED, res.status);
    const data = (JSON.parse(res.body) as { data?: { fileUrl?: string } }).data;
    if (!data?.fileUrl) throw new UploadError(SUPPORT_UPLOAD_FAILED);
    return data.fileUrl;
  })();
};

const direct = async (file: File, onProgress?: Progress) => {
  const ext = (file.name.split(".").pop() || "bin").slice(0, 4);
  const presigned = await createPresignedMediaUrl({
    category: "SUPPORT_CHAT",
    contentType: file.type,
    fileName: `sup.${ext}`,
  });
  const data = presigned.data;
  if (!data?.uploadUrl || !data.fileUrl) throw new UploadError(SUPPORT_UPLOAD_FAILED);
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", data.uploadUrl);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new UploadError(SUPPORT_UPLOAD_FAILED, xhr.status)));
    xhr.onerror = () => reject(new UploadError(SUPPORT_UPLOAD_FAILED));
    xhr.ontimeout = () => reject(new UploadError(SUPPORT_UPLOAD_FAILED, 408));
    xhr.timeout = TIMEOUT_MS * 3;
    xhr.send(file);
  });
  return data.fileUrl;
};

/** Uploads a chat photo, video or voice note and returns its URL. Tries the other route once if one fails. */
export const uploadSupportFile = async (file: File, onProgress?: Progress): Promise<string> => {
  if (isAppKnownOffline()) throw new UploadError(SUPPORT_UPLOAD_FAILED);
  const first = file.size <= SERVER_MAX_BYTES ? viaServer : direct;
  const second = first === viaServer ? direct : file.size <= SERVER_MAX_BYTES ? viaServer : null;
  try {
    return await first(file, onProgress);
  } catch (error) {
    const status = error instanceof UploadError ? error.status : undefined;
    // A refusal (wrong type, too big) won't be fixed by the other route.
    const final = typeof status === "number" && status >= 400 && status < 500 && ![404, 405, 408, 429].includes(status);
    if (final || !second) throw error;
    return second(file, onProgress);
  }
};
