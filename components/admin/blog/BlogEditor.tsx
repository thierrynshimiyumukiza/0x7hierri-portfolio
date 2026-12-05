"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  CircleAlert,
  CloudOff,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Save,
  Search,
  Send,
  Settings2,
  Star,
} from "lucide-react";
import RichEditor from "@/components/admin/RichEditor";
import MediaPickerField from "@/components/admin/MediaPickerField";
import TagField from "@/components/admin/TagField";
import { saveBlogPost } from "@/actions/blog";
import { generateSlug } from "@/lib/utils";
import { countWords } from "@/lib/markdown-outline";

type EntryStatus = "draft" | "published" | "archived";

export type BlogEditorValues = {
  id?: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  thumbnail_url: string;
  cover_image_url: string;
  og_image_url: string;
  meta_title: string;
  meta_description: string;
  tags: string[];
  status: EntryStatus;
  featured: boolean;
  published_at: string;
};

type BlogEditorProps = {
  mode: "create" | "edit";
  initial: BlogEditorValues;
  knownTags: string[];
  siteUrl: string;
};

type PanelId = "content" | "media" | "seo" | "settings";

type SaveState =
  | { kind: "idle" }
  | { kind: "saving"; auto: boolean }
  | { kind: "saved"; at: string; status: EntryStatus }
  | { kind: "error"; message: string };

const PANELS: { id: PanelId; label: string; icon: React.ReactNode }[] = [
  { id: "content", label: "Content", icon: <FileText size={13} aria-hidden="true" /> },
  { id: "media", label: "Media", icon: <ImageIcon size={13} aria-hidden="true" /> },
  { id: "seo", label: "SEO", icon: <Search size={13} aria-hidden="true" /> },
  { id: "settings", label: "Settings", icon: <Settings2 size={13} aria-hidden="true" /> },
];

/** Drafts are pushed to the server after this much quiet time. */
const SERVER_AUTOSAVE_MS = 20_000;

function meterState(length: number, min: number, max: number): "low" | "good" | "high" {
  if (length < min) return "low";
  if (length > max) return "high";
  return "good";
}

/** datetime-local gives "2026-09-09T10:30" in the admin's own timezone. */
function toIsoTimestamp(value: string): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/** The fields that matter for "unsaved changes", in a stable order. */
function fingerprint(values: BlogEditorValues): string {
  // id and status are tracked separately; everything else is the content.
  return JSON.stringify({ ...values, id: undefined, status: undefined });
}

export default function BlogEditor({ mode, initial, knownTags, siteUrl }: BlogEditorProps) {
  const [title, setTitle] = useState(initial.title);
  const [slug, setSlug] = useState(initial.slug);
  const [slugLocked, setSlugLocked] = useState(Boolean(initial.slug));
  const [excerpt, setExcerpt] = useState(initial.excerpt);
  const [content, setContent] = useState(initial.content);
  const [thumbnail, setThumbnail] = useState(initial.thumbnail_url);
  const [cover, setCover] = useState(initial.cover_image_url);
  const [ogImage, setOgImage] = useState(initial.og_image_url);
  const [metaTitle, setMetaTitle] = useState(initial.meta_title);
  const [metaDescription, setMetaDescription] = useState(initial.meta_description);
  const [tags, setTags] = useState<string[]>(initial.tags);
  const [status, setStatus] = useState<EntryStatus>(initial.status);
  const [featured, setFeatured] = useState(initial.featured);
  const [publishedAt, setPublishedAt] = useState(initial.published_at);

  const [panel, setPanel] = useState<PanelId>("content");
  const [restorable, setRestorable] = useState<BlogEditorValues | null>(null);
  const [localSavedAt, setLocalSavedAt] = useState<string>("");

  // What the server holds right now. A new post has no id until its first save.
  const [postId, setPostId] = useState<string | null>(initial.id ?? null);
  const [serverStatus, setServerStatus] = useState<EntryStatus | null>(initial.id ? initial.status : null);
  const [serverSlug, setServerSlug] = useState(initial.slug);
  const [saveState, setSaveState] = useState<SaveState>({ kind: "idle" });

  const titleRef = useRef<HTMLInputElement | null>(null);
  const savingRef = useRef(false);
  // The local backup key follows the post: "new" until the first save creates it.
  const storageKeyRef = useRef(`cms:blog:${initial.id ?? "new"}`);
  // Compare against the slug the editor would show, or an untouched new post
  // reads as "changed" because its empty slug displays as "post".
  const savedFingerprintRef = useRef<string>(
    fingerprint({ ...initial, slug: initial.slug || generateSlug(initial.title) || "post" }),
  );

  const words = useMemo(() => countWords(content), [content]);
  const readingTime = Math.max(1, Math.ceil(words / 200));

  const effectiveSlug = slug || generateSlug(title) || "post";

  useEffect(() => {
    if (slugLocked) return;
    setSlug(generateSlug(title));
  }, [title, slugLocked]);

  // Offer a local backup left behind by a crash, refresh, failed save or closed tab.
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(storageKeyRef.current);
      if (!stored) return;

      const parsed = JSON.parse(stored) as BlogEditorValues & { savedAt?: string };
      if (fingerprint({ ...initial, ...parsed }) !== savedFingerprintRef.current) setRestorable(parsed);
    } catch {
      // A corrupt entry is not worth surfacing; the editor still works.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const snapshot = useMemo<BlogEditorValues>(
    () => ({
      id: postId ?? undefined,
      title,
      slug: effectiveSlug,
      excerpt,
      content,
      thumbnail_url: thumbnail,
      cover_image_url: cover,
      og_image_url: ogImage,
      meta_title: metaTitle,
      meta_description: metaDescription,
      tags,
      status,
      featured,
      published_at: publishedAt,
    }),
    [
      postId, title, effectiveSlug, excerpt, content, thumbnail, cover, ogImage,
      metaTitle, metaDescription, tags, status, featured, publishedAt,
    ],
  );

  const currentFingerprint = useMemo(() => fingerprint(snapshot), [snapshot]);
  const dirty = currentFingerprint !== savedFingerprintRef.current || status !== (serverStatus ?? "draft");

  const writeLocalBackup = useCallback((values: BlogEditorValues) => {
    try {
      window.localStorage.setItem(storageKeyRef.current, JSON.stringify({ ...values, savedAt: new Date().toISOString() }));
      setLocalSavedAt(new Date().toLocaleTimeString());
    } catch {
      // Storage can be full or blocked; the server save is the real safety net.
    }
  }, []);

  // Local backup on every pause in typing. It is only removed once the server
  // confirms a save, so a failed publish can never take the writing with it.
  useEffect(() => {
    if (!dirty) return;
    const timer = window.setTimeout(() => writeLocalBackup(snapshot), 700);
    return () => window.clearTimeout(timer);
  }, [snapshot, dirty, writeLocalBackup]);

  // Leaving with unsaved work asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const save = useCallback(
    async (nextStatus: EntryStatus, options: { auto?: boolean } = {}) => {
      if (savingRef.current) return false;

      if (!title.trim()) {
        if (options.auto) return false;
        setPanel("content");
        setSaveState({ kind: "error", message: "Add a title before saving." });
        window.setTimeout(() => titleRef.current?.focus(), 0);
        return false;
      }

      const values: BlogEditorValues = { ...snapshot, status: nextStatus };
      writeLocalBackup(values);

      savingRef.current = true;
      setSaveState({ kind: "saving", auto: Boolean(options.auto) });

      try {
        const result = await saveBlogPost(postId, {
          title: values.title.trim(),
          slug: values.slug.trim(),
          excerpt: values.excerpt.trim(),
          content: values.content,
          thumbnail_url: values.thumbnail_url.trim(),
          cover_image_url: values.cover_image_url.trim(),
          og_image_url: values.og_image_url.trim(),
          meta_title: values.meta_title.trim(),
          meta_description: values.meta_description.trim(),
          tags: values.tags.map((tag) => tag.trim()).filter(Boolean),
          status: nextStatus,
          featured: values.featured,
          published_at: toIsoTimestamp(values.published_at),
        });

        if (!result.ok) {
          setSaveState({ kind: "error", message: result.error });
          return false;
        }

        // Only now is it safe to drop the local backup.
        try {
          window.localStorage.removeItem(storageKeyRef.current);
          window.localStorage.removeItem("cms:blog:new");
        } catch {
          // Nothing to clean up if storage is unavailable.
        }

        if (!postId) {
          setPostId(result.id);
          storageKeyRef.current = `cms:blog:${result.id}`;
          // Later saves must update this post, not create another one.
          window.history.replaceState(null, "", `/admin/blog/${result.id}`);
        }

        setStatus(nextStatus);
        setServerStatus(nextStatus);
        setServerSlug(result.slug);
        if (result.slug !== values.slug) {
          setSlug(result.slug);
          setSlugLocked(true);
        }
        savedFingerprintRef.current = fingerprint({ ...values, slug: result.slug });
        setSaveState({ kind: "saved", at: new Date(result.savedAt).toLocaleTimeString(), status: nextStatus });
        return true;
      } catch {
        // Network failure, an expired session (401 from middleware) or a body
        // the server refused. The writing stays on screen and in the backup.
        setSaveState({
          kind: "error",
          message:
            "Could not reach the server, or your session expired. Nothing was lost: your post is still here and backed up in this browser. Check your connection or log in again in a new tab, then retry.",
        });
        return false;
      } finally {
        savingRef.current = false;
      }
    },
    [postId, snapshot, title, writeLocalBackup],
  );

  // Drafts also autosave to the server, so a closed laptop does not cost a day
  // of writing. Published posts are never autosaved: edits go live only on Update.
  useEffect(() => {
    if (!dirty || status !== "draft" || (serverStatus !== null && serverStatus !== "draft")) return;
    if (!title.trim() || saveState.kind === "error") return;

    const timer = window.setTimeout(() => void save("draft", { auto: true }), SERVER_AUTOSAVE_MS);
    return () => window.clearTimeout(timer);
  }, [dirty, status, serverStatus, title, save, saveState.kind, currentFingerprint]);

  // Ctrl/Cmd + S saves without changing the status.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void save(status);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save, status]);

  const checks = useMemo(() => {
    const list: { label: string; ok: boolean }[] = [
      { label: "Title", ok: title.trim().length >= 3 },
      { label: "Summary", ok: excerpt.trim().length >= 20 },
      { label: "Body content", ok: words >= 30 },
      { label: "Thumbnail", ok: thumbnail.trim().length > 0 },
      { label: "Meta description", ok: metaDescription.trim().length >= 50 },
    ];
    return list;
  }, [title, excerpt, words, thumbnail, metaDescription]);

  const failedChecks = checks.filter((check) => !check.ok);
  const isLive = serverStatus === "published";
  const blockedFromPublishing = !isLive && failedChecks.length > 0;
  const saving = saveState.kind === "saving";

  function restoreDraft() {
    if (!restorable) return;
    setTitle(restorable.title ?? "");
    setSlug(restorable.slug ?? "");
    setSlugLocked(true);
    setExcerpt(restorable.excerpt ?? "");
    setContent(restorable.content ?? "");
    setThumbnail(restorable.thumbnail_url ?? "");
    setCover(restorable.cover_image_url ?? "");
    setOgImage(restorable.og_image_url ?? "");
    setMetaTitle(restorable.meta_title ?? "");
    setMetaDescription(restorable.meta_description ?? "");
    setTags(restorable.tags ?? []);
    setFeatured(Boolean(restorable.featured));
    setPublishedAt(restorable.published_at ?? "");
    setRestorable(null);
  }

  const serpTitle = (metaTitle || title || "Untitled post").slice(0, 70);
  const serpDescription = (metaDescription || excerpt || "No description yet.").slice(0, 165);
  const titleState = meterState(serpTitle.length, 20, 60);
  const descriptionState = meterState(serpDescription.length, 50, 160);

  return (
    <form
      className="cms-editor"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save(isLive ? "published" : status);
      }}
    >
      <header className="cms-topbar">
        <div className="cms-topbar-left">
          <Link href="/admin/blog" className="admin-button admin-button-ghost">
            <ArrowLeft size={13} aria-hidden="true" />
            <span className="cms-hide-sm">Posts</span>
          </Link>

          <div className="cms-topbar-title">
            <p>{mode === "create" && !postId ? "New post" : "Editing"}</p>
            <strong>{title || "Untitled post"}</strong>
          </div>
        </div>

        <div className="cms-topbar-right">
          <span className={`status-pill status-pill-${serverStatus ?? "draft"}`}>
            {serverStatus ?? "not saved yet"}
          </span>

          <span className="cms-autosave" aria-live="polite">
            {saving
              ? saveState.auto
                ? "Autosaving…"
                : "Saving…"
              : saveState.kind === "error"
                ? "Not saved"
                : dirty
                  ? localSavedAt
                    ? `Unsaved changes · backed up ${localSavedAt}`
                    : "Unsaved changes"
                  : saveState.kind === "saved"
                    ? `Saved ${saveState.at}`
                    : "All changes saved"}
          </span>

          {isLive ? (
            <a
              href={`${siteUrl}/blog/${serverSlug}`}
              target="_blank"
              rel="noreferrer"
              className="admin-button admin-button-ghost"
            >
              <ExternalLink size={13} aria-hidden="true" />
              <span className="cms-hide-sm">View</span>
            </a>
          ) : null}

          {isLive ? (
            <button
              type="button"
              className="admin-button admin-button-ghost"
              disabled={saving}
              onClick={() => {
                if (window.confirm("Unpublish this post? It will disappear from the site until you publish it again.")) {
                  void save("draft");
                }
              }}
            >
              Unpublish
            </button>
          ) : (
            <button type="button" className="admin-button admin-button-ghost" disabled={saving} onClick={() => void save("draft")}>
              <Save size={13} aria-hidden="true" />
              Save draft
            </button>
          )}

          <button
            type="button"
            className="admin-button admin-button-primary"
            disabled={saving}
            onClick={() => void save("published")}
            title={isLive ? "Push your edits to the live post" : "Publish this post on the site"}
          >
            {saving && !saveState.auto ? (
              <Loader2 size={13} className="editor-spin" aria-hidden="true" />
            ) : (
              <Send size={13} aria-hidden="true" />
            )}
            {saving && !saveState.auto ? "Saving…" : isLive ? "Update" : "Publish"}
          </button>
        </div>
      </header>

      {saveState.kind === "error" ? (
        <div className="cms-banner cms-banner-error" role="alert">
          <CloudOff size={14} aria-hidden="true" />
          <span>{saveState.message}</span>
          <button type="button" onClick={() => void save(status)}>
            <RotateCcw size={12} aria-hidden="true" /> Retry
          </button>
        </div>
      ) : null}

      {saveState.kind === "saved" && !dirty ? (
        <div className="cms-banner cms-banner-success" role="status">
          <Check size={14} aria-hidden="true" />
          <span>
            {saveState.status === "published"
              ? "Published. The post is live on the site."
              : saveState.status === "archived"
                ? "Saved as archived."
                : "Draft saved to the server."}
          </span>
          {saveState.status === "published" ? (
            <a href={`${siteUrl}/blog/${serverSlug}`} target="_blank" rel="noreferrer">
              Open post
            </a>
          ) : null}
        </div>
      ) : null}

      {restorable ? (
        <div className="cms-banner">
          <CircleAlert size={14} aria-hidden="true" />
          <span>
            A newer copy of this post was found in this browser
            {restorable && (restorable as { savedAt?: string }).savedAt
              ? ` (from ${new Date((restorable as { savedAt?: string }).savedAt as string).toLocaleString()})`
              : ""}
            . It was never saved to the server.
          </span>
          <button type="button" onClick={restoreDraft}>
            Restore it
          </button>
          <button
            type="button"
            onClick={() => {
              if (!window.confirm("Discard the browser copy? This cannot be undone.")) return;
              try {
                window.localStorage.removeItem(storageKeyRef.current);
              } catch {
                // Ignore.
              }
              setRestorable(null);
            }}
          >
            Discard
          </button>
        </div>
      ) : null}

      {blockedFromPublishing ? (
        <div className="cms-banner cms-banner-warning">
          <CircleAlert size={14} aria-hidden="true" />
          <span>
            Before publishing, consider: {failedChecks.map((check) => check.label).join(", ")}. You can still publish,
            but the post will look unfinished.
          </span>
        </div>
      ) : null}

      <nav className="cms-panel-tabs" role="tablist">
        {PANELS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={panel === item.id}
            data-active={panel === item.id ? "true" : "false"}
            onClick={() => setPanel(item.id)}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </nav>

      <div className="cms-grid">
        <div className="cms-main" data-panel={panel}>
          <section className="cms-card cms-section-content">
            <label className="admin-field">
              <span className="admin-label">Title</span>
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                name="title"
                ref={titleRef}
                placeholder="A clear, specific headline"
                className="admin-input admin-input-title"
              />
            </label>

            <div className="cms-slug-row">
              <label className="admin-field">
                <span className="admin-label">Slug</span>
                <input
                  value={slug}
                  onChange={(event) => {
                    setSlugLocked(true);
                    setSlug(event.target.value);
                  }}
                  name="slug"
                  placeholder="auto-generated-from-title"
                  className="admin-input"
                />
              </label>

              <button
                type="button"
                className="admin-button admin-button-ghost"
                onClick={() => {
                  setSlugLocked(false);
                  setSlug(generateSlug(title));
                }}
                title="Regenerate the slug from the title"
              >
                Reset
              </button>
            </div>

            <p className="cms-permalink">
              {siteUrl}/blog/<strong>{effectiveSlug}</strong>
            </p>

            <label className="admin-field">
              <span className="admin-label">
                Summary
                <span className="admin-counter" data-state={excerpt.length > 220 ? "high" : "good"}>
                  {excerpt.length}/220
                </span>
              </span>
              <textarea
                value={excerpt}
                onChange={(event) => setExcerpt(event.target.value)}
                name="excerpt"
                rows={3}
                placeholder="One or two sentences shown on cards and in search results."
                className="admin-input"
              />
            </label>
          </section>

          <section className="cms-card cms-section-content cms-card-flush">
            <div className="cms-card-head">
              <span className="admin-label">Body</span>
              <span className="admin-hint">
                {words} words · about {readingTime} min
              </span>
            </div>

            <RichEditor value={content} onChange={setContent} mediaBucket="media" />
            <input type="hidden" name="content" value={content} />
          </section>

          <section className="cms-card cms-section-media">
            <MediaPickerField
              name="thumbnail_url"
              label="Card thumbnail"
              hint="Shown on the blog index and recommendation cards. 16:9 works best."
              value={thumbnail}
              onValueChange={setThumbnail}
            />
          </section>

          <section className="cms-card cms-section-media">
            <MediaPickerField
              name="cover_image_url"
              label="Cover image"
              hint="Shown at the top of the post, cropped to 16:9. Falls back to the thumbnail."
              value={cover}
              onValueChange={setCover}
            />
          </section>

          <section className="cms-card cms-section-seo">
            <div className="cms-card-head">
              <span className="admin-label">Search and social</span>
            </div>

            <label className="admin-field">
              <span className="admin-label">
                Meta title
                <span className="admin-counter" data-state={titleState}>
                  {serpTitle.length}/60
                </span>
              </span>
              <input
                value={metaTitle}
                onChange={(event) => setMetaTitle(event.target.value)}
                name="meta_title"
                placeholder={title || "Defaults to the post title"}
                className="admin-input"
              />
            </label>

            <label className="admin-field">
              <span className="admin-label">
                Meta description
                <span className="admin-counter" data-state={descriptionState}>
                  {metaDescription.length}/160
                </span>
              </span>
              <textarea
                value={metaDescription}
                onChange={(event) => setMetaDescription(event.target.value)}
                name="meta_description"
                rows={3}
                placeholder="What someone sees under the link in search results."
                className="admin-input"
              />
            </label>

            <div className="serp-preview" aria-label="Search result preview">
              <p className="serp-url">
                {siteUrl.replace(/^https?:\/\//, "")} › blog › {effectiveSlug}
              </p>
              <p className="serp-title">{serpTitle}</p>
              <p className="serp-description">{serpDescription}</p>
            </div>

            <MediaPickerField
              name="og_image_url"
              label="Social share image"
              hint="Used by link previews. 1200×630 is the safe size."
              value={ogImage}
              onValueChange={setOgImage}
            />
          </section>
        </div>

        <aside className="cms-side" data-panel={panel}>
          <section className="cms-card cms-section-settings">
            <div className="cms-card-head">
              <span className="admin-label">Publishing</span>
            </div>

            <div className="admin-field">
              <span className="admin-label">Status</span>
              <div className="cms-status-row">
                <span className={`status-pill status-pill-${serverStatus ?? "draft"}`}>
                  {serverStatus ?? "not saved yet"}
                </span>
                {serverStatus === "archived" ? null : (
                  <button
                    type="button"
                    className="admin-button admin-button-ghost"
                    disabled={saving || !postId}
                    onClick={() => {
                      if (window.confirm("Archive this post? It will be hidden from the site.")) void save("archived");
                    }}
                  >
                    Archive
                  </button>
                )}
              </div>
              <span className="admin-hint">
                Use <strong>Publish</strong> / <strong>Save draft</strong> at the top. Ctrl+S saves without changing the
                status. Drafts autosave to the server every 20 seconds while you write.
              </span>
            </div>

            <label className="admin-field">
              <span className="admin-label">Publish date</span>
              <input
                type="datetime-local"
                value={publishedAt}
                onChange={(event) => setPublishedAt(event.target.value)}
                name="published_at"
                className="admin-input"
              />
              <span className="admin-hint">
                {publishedAt && new Date(publishedAt).getTime() > Date.now()
                  ? "Scheduled: the post stays hidden until this date, even when published."
                  : "Leave empty to stamp the moment you publish. A future date schedules the post."}
              </span>
            </label>

            <label className="admin-switch">
              <input
                type="checkbox"
                name="featured"
                checked={featured}
                onChange={(event) => setFeatured(event.target.checked)}
              />
              <span>
                <Star size={12} aria-hidden="true" /> Feature this post
              </span>
            </label>
          </section>

          <section className="cms-card cms-section-settings">
            <div className="cms-card-head">
              <span className="admin-label">Pre-publish checks</span>
            </div>

            <ul className="cms-checklist">
              {checks.map((check) => (
                <li key={check.label} data-ok={check.ok ? "true" : "false"}>
                  {check.ok ? <Check size={12} aria-hidden="true" /> : <CircleAlert size={12} aria-hidden="true" />}
                  {check.label}
                </li>
              ))}
            </ul>
          </section>

          <section className="cms-card cms-section-settings">
            <TagField name="tags" label="Tags" value={tags} onChange={setTags} suggestions={knownTags} />
          </section>
        </aside>
      </div>
    </form>
  );
}
