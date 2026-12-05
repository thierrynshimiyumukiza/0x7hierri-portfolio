import type { ReactNode } from "react";

/**
 * A template (unlike a layout) re-mounts on every navigation, which replays the
 * short fade-in defined by .page-enter in site.css.
 */
export default function SiteTemplate({ children }: { children: ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
