"use client";

import { createClient } from "@/lib/supabase/client";

export type UploadResult = { url: string; fileName: string; size: number };

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

async function postJson<T>(body: unknown): Promise<T> {
  const response = await fetch("/api/admin/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => null)) as (T & { error?: string }) | null;

  if (response.status === 401) {
    throw new Error("Your admin session expired. Log in again in a new tab, then retry the upload.");
  }
  if (!response.ok || !payload) {
    throw new Error(payload?.error ?? `Upload failed (${response.status})`);
  }
  return payload;
}

/**
 * Uploads straight from the browser to Supabase Storage through a signed URL.
 *
 * Sending the file through a Next.js route meant every byte crossed a Vercel
 * function, which rejects request bodies over 4.5 MB, so large screenshots
 * failed only in production. The server now just signs the upload and records
 * the finished file in the media library.
 */
export async function uploadFile(file: File, bucket = "media"): Promise<UploadResult> {
  if (file.size === 0) throw new Error(`${file.name} is empty.`);
  if (file.size > MAX_UPLOAD_BYTES) throw new Error(`${file.name} is larger than 50 MB.`);

  const signed = await postJson<{ path: string; token: string }>({
    step: "sign",
    bucket,
    fileName: file.name,
    size: file.size,
    contentType: file.type,
  });

  const supabase = createClient();
  const { error } = await supabase.storage
    .from(bucket)
    .uploadToSignedUrl(signed.path, signed.token, file, { contentType: file.type || undefined, cacheControl: "3600" });

  if (error) throw new Error(error.message);

  return postJson<UploadResult>({
    step: "complete",
    bucket,
    path: signed.path,
    fileName: file.name,
    size: file.size,
    contentType: file.type,
  });
}
