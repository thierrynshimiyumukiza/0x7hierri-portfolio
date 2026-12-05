import { ImageResponse } from "next/og";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { releasedFilter } from "@/lib/publishing";
import { displayTag } from "@/lib/utils";

// Edge: @vercel/og's bundled font fails to load under the Node runtime on
// Windows (Next 14), and the edge runtime is faster to cold-start anyway.
export const runtime = "edge";
export const revalidate = 3600;

const WIDTH = 1200;
const HEIGHT = 630;

/** Fetches Inter for the card; falls back to the built-in font if offline. */
async function loadInter(weight: 400 | 700): Promise<ArrayBuffer | null> {
  try {
    const css = await fetch(`https://fonts.googleapis.com/css2?family=Inter:wght@${weight}&display=swap`, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; og-image)" },
      next: { revalidate: 60 * 60 * 24 * 7 },
    }).then((response) => response.text());
    const url = /src:\s*url\(([^)]+)\)\s*format\('(?:truetype|opentype|woff)'\)/.exec(css)?.[1];
    if (!url) return null;
    return await fetch(url, { next: { revalidate: 60 * 60 * 24 * 7 } }).then((response) => response.arrayBuffer());
  } catch {
    return null;
  }
}

/**
 * Social card for a post: title, tags, reading time and the site name, in the
 * site's dark palette. Used whenever the author has not set a share image.
 */
export async function GET(_request: Request, { params }: { params: { slug: string } }) {
  const slug = decodeURIComponent(params.slug);
  // Public data only, so the anon key (and its read-only RLS policies) is enough.
  const supabase = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data } = await supabase
    .from("blog_posts")
    .select("title,tags,reading_time,published_at")
    .eq("status", "published")
    .or(releasedFilter())
    .eq("slug", slug)
    .maybeSingle();

  const post = data as { title: string; tags: string[] | null; reading_time: number | null; published_at: string | null } | null;
  const siteName = process.env.NEXT_PUBLIC_SITE_NAME ?? "0x7hierri";
  const title = post?.title ?? siteName;
  const tags = (post?.tags ?? []).filter((tag) => !/^series:/i.test(tag)).slice(0, 4);
  const date = post?.published_at
    ? new Date(post.published_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    : "";
  const titleSize = title.length > 90 ? 50 : title.length > 60 ? 58 : 68;

  const [regular, bold] = await Promise.all([loadInter(400), loadInter(700)]);
  const fonts = [
    ...(regular ? [{ name: "Inter", data: regular, weight: 400 as const, style: "normal" as const }] : []),
    ...(bold ? [{ name: "Inter", data: bold, weight: 700 as const, style: "normal" as const }] : []),
  ];

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background: "linear-gradient(135deg, #0b0f14 0%, #0f1722 55%, #13202f 100%)",
          color: "#e6edf3",
          fontFamily: fonts.length ? "Inter" : undefined,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 26, color: "#8b98a5" }}>
          <div style={{ width: 14, height: 14, borderRadius: 999, background: "#3fb950", display: "flex" }} />
          <span style={{ color: "#e6edf3", fontWeight: 700 }}>~/{siteName}</span>
          <span>/ blog</span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
          <div
            style={{
              display: "flex",
              fontSize: titleSize,
              fontWeight: 700,
              lineHeight: 1.12,
              letterSpacing: "-0.02em",
              maxWidth: 1040,
            }}
          >
            {title}
          </div>
          {tags.length > 0 ? (
            <div style={{ display: "flex", gap: 12 }}>
              {tags.map((tag) => (
                <div
                  key={tag}
                  style={{
                    display: "flex",
                    padding: "8px 18px",
                    borderRadius: 999,
                    border: "1px solid #1e3a5c",
                    background: "#13202f",
                    color: "#8cc4ff",
                    fontSize: 24,
                  }}
                >
                  #{displayTag(tag)}
                </div>
              ))}
            </div>
          ) : null}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 24, color: "#8b98a5" }}>
          <span>{[date, post?.reading_time ? `${post.reading_time} min read` : ""].filter(Boolean).join("  ·  ")}</span>
          <div style={{ display: "flex", width: 220, height: 6, borderRadius: 999, background: "#5aa9ff" }} />
        </div>
      </div>
    ),
    { width: WIDTH, height: HEIGHT, fonts: fonts.length ? fonts : undefined },
  );
}
