import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { getAdminUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/types/database";

type MediaType = Database["public"]["Enums"]["media_type"];

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

function sanitizeFileName(name: string) {
  const collapsed = name.replace(/\s+/g, "-").replace(/[^a-zA-Z0-9._-]/g, "");
  return collapsed || "upload.bin";
}

function mediaTypeFor(mimeType: string, fileName: string): MediaType {
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType.startsWith("video/")) return "video";
  if (mimeType === "application/pdf" || fileName.toLowerCase().endsWith(".pdf")) return "pdf";
  return "attachment";
}

async function ensureBucketExists(bucket: string) {
  const supabaseAdmin = createAdminClient();
  const { data: existing } = await supabaseAdmin.storage.getBucket(bucket);

  if (existing) {
    if (!existing.public) {
      await supabaseAdmin.storage.updateBucket(bucket, { public: true, fileSizeLimit: "50MB" });
    }
    return;
  }

  const { error } = await supabaseAdmin.storage.createBucket(bucket, { public: true, fileSizeLimit: "50MB" });

  if (error && !error.message.toLowerCase().includes("already")) {
    throw error;
  }
}

type SignedUploadRequest = {
  step?: "sign" | "complete";
  bucket?: string;
  fileName?: string;
  size?: number;
  contentType?: string;
  path?: string;
};

const BUCKET_PATTERN = /^[a-z0-9][a-z0-9_-]{0,62}$/;
// Matches the names this route hands out in the "sign" step and nothing else.
const SIGNED_PATH_PATTERN = /^\d{13}-[0-9a-f-]{36}-[a-zA-Z0-9._-]+$/;

/**
 * Two-step upload used by the admin UI: "sign" returns a one-time upload token
 * so the browser sends the file directly to Supabase Storage (avoiding Vercel's
 * 4.5 MB function body limit), and "complete" records it in the media library.
 */
async function handleSignedUpload(body: SignedUploadRequest) {
  const bucket = String(body.bucket ?? "media").trim() || "media";
  if (!BUCKET_PATTERN.test(bucket)) {
    return NextResponse.json({ error: "Invalid bucket name" }, { status: 400 });
  }

  const fileName = String(body.fileName ?? "").slice(0, 200) || "upload.bin";
  const size = Number(body.size ?? 0);
  const contentType = String(body.contentType ?? "");
  const supabaseAdmin = createAdminClient();

  if (body.step === "sign") {
    if (!Number.isFinite(size) || size <= 0) {
      return NextResponse.json({ error: "That file is empty" }, { status: 400 });
    }
    if (size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: "Files must be 50MB or smaller" }, { status: 413 });
    }

    try {
      await ensureBucketExists(bucket);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Storage bucket is unavailable";
      return NextResponse.json({ error: message }, { status: 500 });
    }

    const path = `${Date.now()}-${randomUUID()}-${sanitizeFileName(fileName)}`;
    const { data, error } = await supabaseAdmin.storage.from(bucket).createSignedUploadUrl(path);
    if (error || !data) {
      return NextResponse.json({ error: error?.message ?? "Could not prepare the upload" }, { status: 500 });
    }

    return NextResponse.json({ path: data.path, token: data.token });
  }

  if (body.step === "complete") {
    const path = String(body.path ?? "");
    if (!SIGNED_PATH_PATTERN.test(path)) {
      return NextResponse.json({ error: "Invalid upload path" }, { status: 400 });
    }

    const { data } = supabaseAdmin.storage.from(bucket).getPublicUrl(path);

    await supabaseAdmin.from("media_library").insert({
      url: data.publicUrl,
      bucket,
      file_name: fileName,
      file_size: Number.isFinite(size) ? size : null,
      media_type: mediaTypeFor(contentType, fileName),
      is_url_mode: false,
    });

    return NextResponse.json({ url: data.publicUrl, fileName, size });
  }

  return NextResponse.json({ error: "Unknown upload step" }, { status: 400 });
}

export async function POST(request: Request) {
  if (!(await getAdminUser())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if ((request.headers.get("content-type") ?? "").includes("application/json")) {
    const body = (await request.json().catch(() => ({}))) as SignedUploadRequest;
    return handleSignedUpload(body);
  }

  // Legacy path: the file travels through this function. Fine locally, but
  // limited to 4.5 MB on Vercel; the admin UI uses the signed flow above.
  const formData = await request.formData();
  const file = formData.get("file");
  const bucket = String(formData.get("bucket") ?? "media").trim() || "media";

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing file" }, { status: 400 });
  }

  if (file.size === 0) {
    return NextResponse.json({ error: "That file is empty" }, { status: 400 });
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: "Files must be 50MB or smaller" }, { status: 413 });
  }

  const safeName = sanitizeFileName(file.name);
  const filePath = `${Date.now()}-${randomUUID()}-${safeName}`;
  const supabaseAdmin = createAdminClient();

  try {
    await ensureBucketExists(bucket);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Storage bucket is unavailable";
    return NextResponse.json({ error: message }, { status: 500 });
  }

  const { error: uploadError } = await supabaseAdmin.storage.from(bucket).upload(filePath, file, {
    cacheControl: "3600",
    upsert: true,
    contentType: file.type || undefined,
  });

  if (uploadError) {
    return NextResponse.json({ error: uploadError.message }, { status: 400 });
  }

  const { data } = supabaseAdmin.storage.from(bucket).getPublicUrl(filePath);

  // Recording the upload is what makes it show up in the media picker later.
  await supabaseAdmin.from("media_library").insert({
    url: data.publicUrl,
    bucket,
    file_name: file.name,
    file_size: file.size,
    media_type: mediaTypeFor(file.type ?? "", file.name),
    is_url_mode: false,
  });

  return NextResponse.json({ url: data.publicUrl, fileName: file.name, size: file.size });
}
