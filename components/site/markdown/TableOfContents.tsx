"use client";

import { useEffect, useRef, useState } from "react";
import { List } from "lucide-react";
import type { OutlineItem } from "@/lib/markdown-outline";

type TableOfContentsProps = {
  items: OutlineItem[];
};

export default function TableOfContents({ items }: TableOfContentsProps) {
  const [activeSlug, setActiveSlug] = useState<string>(items[0]?.slug ?? "");
  const [openOnMobile, setOpenOnMobile] = useState(false);
  const listRef = useRef<HTMLOListElement | null>(null);

  useEffect(() => {
    if (items.length === 0) return;

    const headings = items
      .map((item) => document.getElementById(item.slug))
      .filter((element): element is HTMLElement => Boolean(element));

    if (headings.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);

        if (visible[0]?.target.id) {
          setActiveSlug(visible[0].target.id);
        }
      },
      { rootMargin: "-88px 0px -70% 0px", threshold: [0, 1] },
    );

    headings.forEach((heading) => observer.observe(heading));
    return () => observer.disconnect();
  }, [items]);

  // Keep the active entry visible when the contents list itself scrolls.
  useEffect(() => {
    const list = listRef.current;
    const active = list?.querySelector<HTMLElement>('[data-active="true"]');
    if (!list || !active || list.scrollHeight <= list.clientHeight) return;
    const top = active.offsetTop - list.clientHeight / 2;
    list.scrollTo({ top, behavior: "smooth" });
  }, [activeSlug]);

  function jumpTo(event: React.MouseEvent<HTMLAnchorElement>, slug: string) {
    const target = document.getElementById(slug);
    if (!target) return;
    event.preventDefault();
    setOpenOnMobile(false);
    setActiveSlug(slug);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    window.history.replaceState(null, "", `#${slug}`);
    target.classList.remove("md-heading-flash");
    // Restart the highlight so a second click on the same entry flashes again.
    void target.offsetWidth;
    target.classList.add("md-heading-flash");
  }

  if (items.length < 2) return null;

  const activeIndex = items.findIndex((item) => item.slug === activeSlug);

  const minDepth = Math.min(...items.map((item) => item.depth));

  return (
    <nav className="toc" aria-label="Table of contents" data-open={openOnMobile ? "true" : "false"}>
      <button type="button" className="toc-toggle" onClick={() => setOpenOnMobile((open) => !open)}>
        <List size={13} aria-hidden="true" />
        On this page
        <span className="toc-count">{items.length}</span>
      </button>

      <p className="toc-heading">On this page</p>

      <ol className="toc-list" ref={listRef}>
        {items.map((item) => (
          <li
            key={item.slug}
            className="toc-item"
            data-active={activeSlug === item.slug ? "true" : "false"}
            data-read={activeIndex > -1 && items.indexOf(item) < activeIndex ? "true" : "false"}
            style={{ paddingLeft: `${(item.depth - minDepth) * 12}px` }}
          >
            <a href={`#${item.slug}`} onClick={(event) => jumpTo(event, item.slug)}>
              {item.text}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
