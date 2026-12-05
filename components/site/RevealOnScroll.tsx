"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/** Blocks that fade up as they enter the viewport. */
const TARGETS = [
  ".ui-section > *",
  ".ui-card",
  ".article-cover",
  ".markdown-body > *",
  ".article-pager",
  ".article-related-card",
  ".article-endcap",
  ".series-box",
].join(", ");

const KEYFRAMES: Keyframe[] = [
  { opacity: 0, transform: "translateY(14px)" },
  { opacity: 1, transform: "none" },
];

/**
 * Gentle reveal for content below the fold.
 *
 * It uses the Web Animations API instead of classes or inline styles: nothing
 * about the server-rendered markup changes, so React hydration never sees a
 * mismatch, and if JavaScript fails the content is simply visible. Elements on
 * screen at load are left alone, and the effect is skipped entirely when the
 * reader prefers reduced motion or turned motion off in the site settings.
 */
export default function RevealOnScroll() {
  const pathname = usePathname();

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (document.documentElement.dataset.motion === "off") return;
    if (!("IntersectionObserver" in window) || typeof Element.prototype.animate !== "function") return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const element = entry.target as HTMLElement;
          observer.unobserve(element);

          // Siblings entering together are staggered slightly.
          const index = element.parentElement
            ? Array.prototype.indexOf.call(element.parentElement.children, element)
            : 0;
          element.animate(KEYFRAMES, {
            duration: 520,
            delay: (index % 4) * 60,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
            fill: "backwards",
          });
        });
      },
      // Start just before the block scrolls in, so the first visible frame is
      // already part of the fade.
      { rootMargin: "0px 0px 40px 0px", threshold: 0 },
    );

    const timer = window.setTimeout(() => {
      const viewportBottom = window.innerHeight;
      document.querySelectorAll<HTMLElement>(TARGETS).forEach((element) => {
        if (element.getBoundingClientRect().top < viewportBottom) return;
        observer.observe(element);
      });
    }, 120);

    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [pathname]);

  return null;
}
