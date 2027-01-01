import type { Article } from './extract';

const STYLE = `
:root { color-scheme: light dark; --text: #1d1d1b; --muted: #66645f; --back: #fdfcf9; --line: #dedbd3; --link: #1a5a96; }
@media (prefers-color-scheme: dark) {
  :root { --text: #e4e2dc; --muted: #a09d95; --back: #1a1a19; --line: #3a3936; --link: #8fbfec; }
}
* { box-sizing: border-box; }
body { margin: 0; padding: 3rem 1.25rem 5rem; background: var(--back); color: var(--text); font: 1.125rem/1.65 Charter, "Iowan Old Style", Georgia, serif; overflow-wrap: break-word; }
main { max-width: 42rem; margin: 0 auto; }
h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 2em 0 0.6em; text-wrap: balance; }
h1 { font-size: 2.1rem; }
header h1 { margin: 0 0 1rem; }
header { border-bottom: 1px solid var(--line); margin-bottom: 2rem; padding-bottom: 1.25rem; }
header p { margin: 0.25rem 0; color: var(--muted); font: 0.9375rem/1.5 system-ui, sans-serif; }
a { color: var(--link); text-underline-offset: 0.15em; }
blockquote { margin: 1.5em 0; padding-inline-start: 1.25rem; border-inline-start: 3px solid var(--line); color: var(--muted); }
pre, code, kbd, samp { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 0.875em; }
pre { overflow-x: auto; padding: 1rem; border: 1px solid var(--line); border-radius: 6px; line-height: 1.5; }
pre code { font-size: inherit; }
table { display: block; overflow-x: auto; border-collapse: collapse; font-size: 0.9375rem; }
th, td { padding: 0.4rem 0.75rem; border: 1px solid var(--line); text-align: start; vertical-align: top; }
sup, sub { line-height: 0; }
hr { border: 0; border-top: 1px solid var(--line); margin: 2.5rem 0; }
`;

/** Builds one self-contained HTML file. `article.contentHtml` must already be sanitized. */
export function renderPage(article: Article, sharedAt: Date): string {
  const lang = article.lang ? ` lang="${escapeHtml(article.lang)}"` : '';
  const dir = article.dir ? ` dir="${escapeHtml(article.dir)}"` : '';
  const source = [article.byline, article.siteName].filter((part) => part !== null);
  const date = sharedAt.toLocaleDateString('en-US', { dateStyle: 'long' });

  return `<!doctype html>
<html${lang}${dir}>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(article.title)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<header>
<h1>${escapeHtml(article.title)}</h1>
<p>${source.map(escapeHtml).join(' · ')}</p>
<p><a href="${escapeHtml(article.url)}">Read the original</a> · Shared <time datetime="${sharedAt.toISOString()}">${date}</time></p>
</header>
<article>
${article.contentHtml}
</article>
</main>
</body>
</html>
`;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
