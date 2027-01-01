import { Readability } from '@mozilla/readability';
import DOMPurify from 'dompurify';
import { ShareError } from './errors';

export interface PageSnapshot {
  /** The page as currently rendered, not as first downloaded. */
  html: string;
  url: string;
  /** `document.baseURI`, which relative links resolve against. */
  baseUrl: string;
}

export interface Article {
  title: string;
  byline: string | null;
  siteName: string;
  url: string;
  lang: string | null;
  dir: string | null;
  /** Sanitized HTML that is safe to place in a page. */
  contentHtml: string;
}

/** Shorter results are menus, login boxes or empty app shells. */
const MIN_TEXT_LENGTH = 50;

const ALLOWED_TAGS = (
  'a abbr b blockquote br caption cite code col colgroup dd del dfn div dl dt em h1 h2 h3 h4 h5 h6 ' +
  'hr i ins kbd li mark ol p pre q s samp small span strong sub sup table tbody td tfoot th thead ' +
  'time tr u ul var'
).split(' ');
const ALLOWED_ATTR = ['href', 'lang', 'dir', 'colspan', 'rowspan', 'start'];

export function extractArticle(page: PageSnapshot): Article {
  const doc = new DOMParser().parseFromString(page.html, 'text/html');
  setBaseUrl(doc, page.baseUrl);

  const result = new Readability(doc).parse();
  if (!result?.content || (result.textContent ?? '').trim().length < MIN_TEXT_LENGTH) {
    throw new ShareError('No article text was found on this page.');
  }

  const siteName = result.siteName?.trim() || new URL(page.url).hostname;
  return {
    title: result.title?.trim() || siteName,
    byline: result.byline?.trim() || null,
    siteName,
    url: page.url,
    lang: result.lang || null,
    dir: result.dir || null,
    contentHtml: sanitize(removePictures(result.content)),
  };
}

function setBaseUrl(doc: Document, baseUrl: string): void {
  doc.querySelectorAll('base').forEach((el) => el.remove());
  const base = doc.createElement('base');
  base.href = baseUrl;
  doc.head.prepend(base);
}

/** Drops pictures, and the captions and links that mean nothing without them. */
function removePictures(html: string): string {
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  for (const figure of body.querySelectorAll('figure')) {
    if (!figure.querySelector('table, pre, blockquote')) figure.remove();
  }
  body.querySelectorAll('img, picture, svg, video, audio, iframe').forEach((el) => el.remove());
  for (const el of body.querySelectorAll('a, p')) {
    if (!el.textContent?.trim()) el.remove();
  }
  return body.innerHTML;
}

function sanitize(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(?:https?|mailto):/i,
    // Numbers and language codes are not links, so the link rule must not apply to them.
    ADD_URI_SAFE_ATTR: ['lang', 'dir', 'colspan', 'rowspan', 'start'],
  });
}
