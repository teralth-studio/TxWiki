// Compatibility for stored document formats. Presentation belongs to view.css.
const escape = (value: string) => value.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function documentMarkup(value: unknown): string {
  const code: string[] = [];
  let source = String(value || '').replace(/\[code\s+type="([a-z0-9_-]{1,24})"\]([\s\S]*?)\[\/code\]/gi, (_all, language, text) => {
    code.push(`<pre><code class="language-${language.toLowerCase()}">${escape(text)}</code></pre>`);
    return `TXWIKISTOREDCODE${code.length - 1}END`;
  });
  source = source
    .replace(/\[(p|h[1-6]|strong|b|em|i|u|s|sub|sup)\]([\s\S]*?)\[\/\1\]/gi, (_all, tag, body) => `<${tag.toLowerCase()}>${body}</${tag.toLowerCase()}>`)
    .replace(/\[(info|success|warning|error)\]([\s\S]*?)\[\/\1\]/gi, (_all, kind, body) => `<aside data-callout="${kind.toLowerCase()}">${body}</aside>`)
    .replace(/\{%\s*hint\s+style="(info|success|warning|danger|error)"\s*%\}([\s\S]*?)\{%\s*endhint\s*%\}/gi, (_all, kind, body) => `<aside data-callout="${kind.toLowerCase()}">${body}</aside>`)
    .replace(/\[align="(left|center|right|justify)"\]([\s\S]*?)\[\/align\]/gi, (_all, align, body) => `<div style="text-align:${align}">${body}</div>`)
    .replace(/\[indent\]([\s\S]*?)\[\/indent\]/gi, '<blockquote>$1</blockquote>')
    .replace(/\[(color|mark)="(#[\da-f]{3,8}|inherit|transparent)"\]([\s\S]*?)\[\/\1\]/gi, (_all, type, color, body) => `<span style="${type.toLowerCase() === 'color' ? 'color' : 'background-color'}:${color}">${body}</span>`)
    .replace(/\[link=(https?:\/\/[^\]\s]+)\]([\s\S]*?)\[\/link\]/gi, (_all, url, text) => `<a href="${escape(url)}">${text}</a>`)
    .replace(/\[external-link(-v2)? title="([^"]*)" description="([^"]*)" url="([^"]*)" target="(blank|same)"\]\[\/external-link(?:-v2)?\]/gi, (_all, encoded, title, description, url, target) => {
      try {
        if (encoded) [title, description, url] = [title, description, url].map(decodeURIComponent);
        return `<a class="document-link" href="${escape(url)}"${target === 'blank' ? ' target="_blank"' : ''}><strong>${escape(title)}</strong><small>${escape(description)}</small></a>`;
      } catch { return ''; }
    });
  return source.replace(/TXWIKISTOREDCODE(\d+)END/g, (_all, index) => code[Number(index)] || '');
}
