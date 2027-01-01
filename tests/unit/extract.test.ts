import { describe, expect, it } from 'vitest';
import { ShareError } from '../../src/lib/errors';
import { extractArticle } from '../../src/lib/extract';

const PARAGRAPH =
  'The river rose slowly over three days, and the people in the town moved their books, their chairs, and their animals up the hill. ';

function page(body: string, head = '<title>River Report</title>') {
  return {
    html: `<html lang="en"><head>${head}</head><body><nav><a href="/home">Site menu</a></nav><article><h1>River Report</h1><p>${PARAGRAPH.repeat(3)}</p>${body}<p>${PARAGRAPH.repeat(3)}</p></article></body></html>`,
    url: 'https://news.example.com/2027/river',
    baseUrl: 'https://news.example.com/2027/river',
  };
}

function content(body: string): Document {
  return new DOMParser().parseFromString(extractArticle(page(body)).contentHtml, 'text/html');
}

describe('extractArticle', () => {
  it('reads the title, site, language and original URL', () => {
    const article = extractArticle(page(''));
    expect(article.title).toBe('River Report');
    expect(article.siteName).toBe('news.example.com');
    expect(article.lang).toBe('en');
    expect(article.url).toBe('https://news.example.com/2027/river');
  });

  it('keeps text structure and drops site navigation', () => {
    const doc = content(
      '<h2>Damage</h2><ul><li>Two bridges</li></ul><blockquote>We left at dawn.</blockquote><pre><code>level = 4</code></pre><table><tr><th>Day</th><td>One</td></tr></table>',
    );
    for (const [selector, text] of [
      ['h2', 'Damage'],
      ['li', 'Two bridges'],
      ['blockquote', 'We left at dawn.'],
      ['pre code', 'level = 4'],
      ['td', 'One'],
    ] as const) {
      expect(doc.querySelector(selector)?.textContent, selector).toContain(text);
    }
    expect(doc.body.textContent).not.toContain('Site menu');
  });

  it('drops pictures with their captions, media, embeds, forms, scripts and styles', () => {
    const doc = content(
      '<figure><img src="a.png"><figcaption>Orphan caption</figcaption></figure><p>Look <img src="b.png"> here</p><video src="v.mp4"></video><iframe src="https://www.youtube.com/embed/x"></iframe><form><input value="x"></form><script>boom()</script><style>p{color:red}</style>',
    );
    for (const selector of [
      'img',
      'figure',
      'video',
      'iframe',
      'form',
      'input',
      'script',
      'style',
    ]) {
      expect(doc.querySelector(selector), selector).toBeNull();
    }
    expect(doc.body.textContent).not.toContain('Orphan caption');
    expect(doc.body.textContent).not.toContain('boom');
  });

  it('removes event handlers, inline styles and unsafe links', () => {
    const doc = content(
      `<p onclick="steal()" style="color:red">Text <a href="javascript:steal()">bad</a> <a href="data:text/html,x">data</a> <a href="https://ok.example/" onmouseover="steal()">good</a></p>`,
    );
    for (const el of doc.body.querySelectorAll('*')) {
      for (const attr of el.attributes) {
        expect(['href', 'lang', 'dir', 'colspan', 'rowspan', 'start'], el.outerHTML).toContain(
          attr.name,
        );
      }
    }
    const hrefs = [...doc.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['https://ok.example/']);
  });

  it('resolves relative links against the base URL the page used', () => {
    const input = page(
      '<p>See <a href="map">the map</a> and <a href="mailto:a@b.example">mail</a>.</p>',
    );
    const article = extractArticle({ ...input, baseUrl: 'https://cdn.example.org/files/' });
    expect(article.contentHtml).toContain('href="https://cdn.example.org/files/map"');
    expect(article.contentHtml).toContain('href="mailto:a@b.example"');
  });

  it('ignores a base element written in the page in favour of the resolved base URL', () => {
    const input = page('<p><a href="map">the map</a></p>', '<title>T</title><base href="/sub/">');
    const article = extractArticle({ ...input, baseUrl: 'https://news.example.com/sub/' });
    expect(article.contentHtml).toContain('href="https://news.example.com/sub/map"');
  });

  it('refuses a page with no article text', () => {
    const empty = {
      html: '<html><body><div></div></body></html>',
      url: 'https://a.example/',
      baseUrl: 'https://a.example/',
    };
    expect(() => extractArticle(empty)).toThrow(ShareError);
  });
});
