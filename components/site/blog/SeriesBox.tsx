import Link from "next/link";
import { Layers } from "lucide-react";

type SeriesPart = { id: string; slug: string; title: string };

type SeriesBoxProps = {
  name: string;
  parts: SeriesPart[];
  currentId: string;
};

/**
 * Posts that share a "series:<name>" tag read as one numbered series, oldest
 * first. The box shows where this post sits and links the other parts.
 */
export default function SeriesBox({ name, parts, currentId }: SeriesBoxProps) {
  const position = parts.findIndex((part) => part.id === currentId);
  if (parts.length < 2 || position < 0) return null;

  return (
    <details className="series-box" open={parts.length <= 6}>
      <summary className="series-box-head">
        <Layers size={14} aria-hidden="true" />
        <span>
          Part {position + 1} of {parts.length} in <strong>{name}</strong>
        </span>
      </summary>
      <ol className="series-box-list">
        {parts.map((part, index) => (
          <li key={part.id} data-current={part.id === currentId ? "true" : "false"}>
            <span className="series-box-index">{index + 1}</span>
            {part.id === currentId ? (
              <span aria-current="page">{part.title}</span>
            ) : (
              <Link href={`/blog/${encodeURIComponent(part.slug)}`}>{part.title}</Link>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}
