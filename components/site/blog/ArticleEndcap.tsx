"use client";

import { useEffect, useState } from "react";
import { Check, Flame, Lightbulb, Link2, Rss, ThumbsUp } from "lucide-react";

type Reaction = "helpful" | "learned" | "more";
type Counts = Record<Reaction, number>;

const REACTIONS: { id: Reaction; label: string; icon: React.ReactNode }[] = [
  { id: "helpful", label: "Helpful", icon: <ThumbsUp size={15} aria-hidden="true" /> },
  { id: "learned", label: "Learned something", icon: <Lightbulb size={15} aria-hidden="true" /> },
  { id: "more", label: "Want more like this", icon: <Flame size={15} aria-hidden="true" /> },
];

type ArticleEndcapProps = {
  postId: string;
  title: string;
};

/** The end of an article: a one-click reaction, share links and RSS. */
export default function ArticleEndcap({ postId, title }: ArticleEndcapProps) {
  const [enabled, setEnabled] = useState(false);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [mine, setMine] = useState<Reaction | null>(null);
  const [pending, setPending] = useState<Reaction | null>(null);
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const [pageUrl, setPageUrl] = useState("");

  useEffect(() => {
    setPageUrl(window.location.href.split("#")[0]);
    let cancelled = false;
    fetch(`/api/reactions?postId=${encodeURIComponent(postId)}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { enabled?: boolean; counts?: Counts | null; mine?: Reaction | null } | null) => {
        if (cancelled || !payload) return;
        setEnabled(Boolean(payload.enabled && payload.counts));
        setCounts(payload.counts ?? null);
        setMine(payload.mine ?? null);
      })
      .catch(() => {
        // Reactions are optional; the rest of the endcap still works.
      });
    return () => {
      cancelled = true;
    };
  }, [postId]);

  async function react(reaction: Reaction) {
    if (mine || pending) return;
    setPending(reaction);
    setMessage("");
    // Optimistic: the count ticks up immediately and rolls back on failure.
    setCounts((current) => (current ? { ...current, [reaction]: current[reaction] + 1 } : current));
    setMine(reaction);

    try {
      const response = await fetch("/api/reactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId, reaction }),
      });
      const payload = (await response.json().catch(() => null)) as { counts?: Counts; error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Could not save your reaction");
      if (payload?.counts) setCounts(payload.counts);
      setMessage("Thanks for the feedback!");
    } catch (error) {
      setCounts((current) => (current ? { ...current, [reaction]: Math.max(0, current[reaction] - 1) } : current));
      setMine(null);
      setMessage(error instanceof Error ? error.message : "Could not save your reaction");
    } finally {
      setPending(null);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(pageUrl || window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  const encodedUrl = encodeURIComponent(pageUrl);
  const encodedTitle = encodeURIComponent(title);

  return (
    <section className="article-endcap" aria-label="Feedback and sharing">
      {enabled && counts ? (
        <div className="endcap-block">
          <p className="endcap-heading">Was this useful?</p>
          <div className="endcap-reactions">
            {REACTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="endcap-reaction"
                data-mine={mine === item.id ? "true" : "false"}
                data-pending={pending === item.id ? "true" : "false"}
                disabled={Boolean(mine) && mine !== item.id}
                aria-pressed={mine === item.id}
                onClick={() => void react(item.id)}
              >
                <span className="endcap-reaction-icon">{item.icon}</span>
                {item.label}
                <span className="endcap-reaction-count">{counts[item.id]}</span>
              </button>
            ))}
          </div>
          <p className="endcap-message" aria-live="polite">
            {message}
          </p>
        </div>
      ) : null}

      <div className="endcap-block endcap-row">
        <div>
          <p className="endcap-heading">Share this post</p>
          <div className="endcap-share">
            <button type="button" className="endcap-chip" onClick={() => void copyLink()}>
              {copied ? <Check size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
              {copied ? "Copied" : "Copy link"}
            </button>
            <a
              className="endcap-chip"
              href={`https://twitter.com/intent/tweet?text=${encodedTitle}&url=${encodedUrl}`}
              target="_blank"
              rel="noreferrer noopener"
            >
              X / Twitter
            </a>
            <a
              className="endcap-chip"
              href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`}
              target="_blank"
              rel="noreferrer noopener"
            >
              LinkedIn
            </a>
            <a
              className="endcap-chip"
              href={`https://www.reddit.com/submit?url=${encodedUrl}&title=${encodedTitle}`}
              target="_blank"
              rel="noreferrer noopener"
            >
              Reddit
            </a>
          </div>
        </div>

        <a className="endcap-rss" href="/blog/rss.xml">
          <Rss size={15} aria-hidden="true" />
          <span>
            <strong>Follow new writeups</strong>
            <span>Subscribe with any RSS reader</span>
          </span>
        </a>
      </div>
    </section>
  );
}
