import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { releasedFilter } from "@/lib/publishing";

export const dynamic = "force-dynamic";

const REACTIONS = ["helpful", "learned", "more"] as const;
type Reaction = (typeof REACTIONS)[number];

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COOKIE_PREFIX = "rx_";

// Best-effort brake on scripted clicking. Per instance only, which is enough
// for a portfolio; the per-browser cookie below is the real one-vote rule.
const recentByIp = new Map<string, number[]>();
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 12;

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const hits = (recentByIp.get(ip) ?? []).filter((stamp) => now - stamp < WINDOW_MS);
  hits.push(now);
  recentByIp.set(ip, hits);
  if (recentByIp.size > 5000) recentByIp.clear();
  return hits.length > MAX_PER_WINDOW;
}

/** Missing table or function: the SQL migration has not been run yet. */
function isMissingSchema(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return ["42P01", "42883", "PGRST202", "PGRST205"].includes(error.code ?? "") || /does not exist|schema cache/i.test(error.message ?? "");
}

async function readCounts(postId: string) {
  const supabase = createAdminClient();
  // The table is not in the generated types until the migration runs.
  const { data, error } = await (supabase as unknown as {
    from: (table: string) => {
      select: (columns: string) => { eq: (column: string, value: string) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }> };
    };
  })
    .from("post_reactions")
    .select("reaction,count")
    .eq("post_id", postId);

  if (error) return { enabled: !isMissingSchema(error), counts: null };

  const counts: Record<Reaction, number> = { helpful: 0, learned: 0, more: 0 };
  for (const row of (data as { reaction: string; count: number }[] | null) ?? []) {
    if ((REACTIONS as readonly string[]).includes(row.reaction)) counts[row.reaction as Reaction] = row.count;
  }
  return { enabled: true, counts };
}

export async function GET(request: Request) {
  const postId = new URL(request.url).searchParams.get("postId") ?? "";
  if (!UUID_PATTERN.test(postId)) return NextResponse.json({ error: "Invalid post" }, { status: 400 });

  const { enabled, counts } = await readCounts(postId);
  const mine = cookies().get(`${COOKIE_PREFIX}${postId}`)?.value ?? null;

  return NextResponse.json(
    { enabled, counts, mine },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { postId?: string; reaction?: string };
  const postId = String(body.postId ?? "");
  const reaction = String(body.reaction ?? "") as Reaction;

  if (!UUID_PATTERN.test(postId) || !REACTIONS.includes(reaction)) {
    return NextResponse.json({ error: "Invalid reaction" }, { status: 400 });
  }

  const cookieName = `${COOKIE_PREFIX}${postId}`;
  if (cookies().get(cookieName)) {
    return NextResponse.json({ error: "You already reacted to this post" }, { status: 409 });
  }

  const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  if (rateLimited(ip)) {
    return NextResponse.json({ error: "Too many reactions, try again in a minute" }, { status: 429 });
  }

  const supabase = createAdminClient();

  // Only live posts can collect reactions.
  const { data: post } = await supabase
    .from("blog_posts")
    .select("id")
    .eq("id", postId)
    .eq("status", "published")
    .or(releasedFilter())
    .maybeSingle();
  if (!post) return NextResponse.json({ error: "Post not found" }, { status: 404 });

  const { error } = await (supabase as unknown as {
    rpc: (fn: string, args: Record<string, string>) => Promise<{ error: { code?: string; message?: string } | null }>;
  }).rpc("increment_post_reaction", { p_post_id: postId, p_reaction: reaction });

  if (error) {
    return NextResponse.json(
      { error: isMissingSchema(error) ? "Reactions are not set up yet" : "Could not save the reaction" },
      { status: isMissingSchema(error) ? 503 : 500 },
    );
  }

  const { counts } = await readCounts(postId);
  const response = NextResponse.json({ enabled: true, counts, mine: reaction });
  response.cookies.set(cookieName, reaction, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
  });
  return response;
}
