import katex from "katex";
import "katex/dist/katex.min.css";

export default function Formula({ tex, display = false }: { tex: string; display?: boolean }) {
  const html = { __html: katex.renderToString(tex, { throwOnError: false, trust: false, displayMode: display }) };
  return display ? <div dangerouslySetInnerHTML={html} /> : <span dangerouslySetInnerHTML={html} />;
}
