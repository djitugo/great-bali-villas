import Link from "next/link";
import { Fragment, type ReactNode } from "react";

const INLINE = /\[([^\]]+)\]\(((?:https?:\/\/|\/|mailto:)[^\s)]+)\)|\*\*([^*]+)\*\*/g;

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    out.push(text.slice(last, m.index));
    const cls = "text-ink underline underline-offset-4";
    if (m[3]) out.push(<strong className="text-ink">{m[3]}</strong>);
    else if (m[2].startsWith("/")) out.push(<Link href={m[2]} className={cls}>{m[1]}</Link>);
    else out.push(<a href={m[2]} className={cls} target="_blank" rel="noopener">{m[1]}</a>);
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out.map((n, i) => <Fragment key={i}>{n}</Fragment>);
}

/** One article block: "## heading", "### subheading", "- list" lines, or a paragraph. */
export function Block({ text }: { text: string }) {
  if (text.startsWith("### ")) return <h3 className="pt-2 font-display text-2xl text-ink">{inline(text.slice(4))}</h3>;
  if (text.startsWith("## ")) return <h2 className="pt-4 font-display text-3xl text-ink">{inline(text.slice(3))}</h2>;
  const lines = text.split("\n");
  if (lines.every((l) => l.startsWith("- ")))
    return (
      <ul className="list-disc space-y-2 pl-6">
        {lines.map((l, i) => <li key={i}>{inline(l.slice(2))}</li>)}
      </ul>
    );
  return <p>{inline(text)}</p>;
}
