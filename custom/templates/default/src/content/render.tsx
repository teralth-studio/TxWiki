import type { Block } from "@/data/wiki";
import { Callout, CardGrid, Heading, Inline, LinkCard, Steps } from "@/components/blocks/basic";
import { CodeBlock } from "@/components/blocks/code";
import { Endpoint } from "@/components/blocks/data";

/** Renders the block arrays of sample pages with the editorial components. */
export function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.t) {
          case "h":
            return <Heading key={i} level={b.level}>{b.text}</Heading>;
          case "p":
            return <p key={i}><Inline text={b.text} /></p>;
          case "ul":
            return <ul key={i}>{b.items.map((it) => <li key={it}><Inline text={it} /></li>)}</ul>;
          case "ol":
            return <ol key={i}>{b.items.map((it) => <li key={it}><Inline text={it} /></li>)}</ol>;
          case "code":
            return <CodeBlock key={i} lang={b.lang} code={b.code} {...(b.name ? { name: b.name } : {})} />;
          case "callout":
            return <Callout key={i} kind={b.kind} title={b.title}><p><Inline text={b.text} /></p></Callout>;
          case "steps":
            return <Steps key={i} items={b.items.map((s) => ({ title: s.title, body: <Inline text={s.text} /> }))} />;
          case "table":
            return (
              <div key={i} className="tx-scroll-x">
                <table>
                  <thead><tr>{b.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
                  <tbody>{b.rows.map((r, ri) => <tr key={ri}>{r.map((c, ci) => <td key={ci}><Inline text={c} /></td>)}</tr>)}</tbody>
                </table>
              </div>
            );
          case "cards":
            return <CardGrid key={i}>{b.items.map((c) => <LinkCard key={c.to} title={c.title} text={c.text} to={c.to} />)}</CardGrid>;
          case "endpoint":
            return <Endpoint key={i} def={b} />;
        }
      })}
    </>
  );
}
