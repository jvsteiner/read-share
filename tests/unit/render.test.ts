import { describe, expect, it } from 'vitest';
import type { Article } from '../../src/lib/extract';
import { renderPage } from '../../src/lib/render';

const article: Article = {
  title: 'River Report',
  byline: 'Ana Ruiz',
  siteName: 'Example News',
  url: 'https://news.example.com/river?a=1&b=2',
  lang: 'en',
  dir: null,
  contentHtml: '<p>Body text</p>',
};
const sharedAt = new Date('2027-01-01T12:00:00Z');
const render = (over: Partial<Article> = {}) =>
  new DOMParser().parseFromString(renderPage({ ...article, ...over }, sharedAt), 'text/html');

describe('renderPage', () => {
  it('shows the title, author, site, date, original link and text', () => {
    const doc = render();
    expect(doc.title).toBe('River Report');
    expect(doc.querySelector('h1')?.textContent).toBe('River Report');
    expect(doc.documentElement.lang).toBe('en');
    for (const text of ['Ana Ruiz', 'Example News', 'January 1, 2027', 'Body text']) {
      expect(doc.body.textContent, text).toContain(text);
    }
    expect(doc.querySelector(`a[href="${article.url}"]`)).not.toBeNull();
  });

  it('treats HTML in page details as text', () => {
    const evil = '"><script>boom()</script><img src=x onerror=boom()>';
    const doc = render({
      title: evil,
      byline: evil,
      siteName: evil,
      lang: evil,
      url: `https://a.example/${evil}`,
    });
    expect(doc.querySelector('script, img')).toBeNull();
    expect(doc.querySelector('h1')?.textContent).toBe(evil);
  });

  it('leaves out the author when there is none', () => {
    expect(render({ byline: null }).body.textContent).not.toContain('null');
  });

  it('asks search engines to skip it and blocks scripts and outside requests', () => {
    const doc = render();
    expect(doc.querySelector('meta[name="robots"]')?.getAttribute('content')).toContain('noindex');
    expect(
      doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content'),
    ).toContain("default-src 'none'");
    expect(doc.querySelector('[src], link[rel="stylesheet"]')).toBeNull();
  });
});
