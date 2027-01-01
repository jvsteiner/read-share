import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  type BrowserContext,
  type CDPSession,
  chromium,
  type Page,
  test as base,
} from '@playwright/test';

export const ARTICLE_URL = 'https://news.test/river';
export const BUCKET_URL = 'https://my-pages.s3.us-east-1.amazonaws.com';

/** Serves the bucket, as CloudFront does with `infra/domain.yaml`. */
export const DOMAIN = 'share.test';

const SENTENCE =
  'The river rose slowly over three days, and people moved their books up the hill. ';
const ARTICLE = `<!doctype html><html lang="en"><head><title>River Report</title></head><body>
  <nav>Site menu</nav><article><h1>River Report</h1><p>${SENTENCE.repeat(6)}</p>
  <p id="late"></p><p>See <a href="/map">the map</a>. <img src="/a.png"></p><p>${SENTENCE.repeat(6)}</p></article>
  <script>document.querySelector('#late').textContent = 'Added by a script, after loading.';</script></body></html>`;

/** Stands in for S3. Like a new bucket, it sends no CORS headers. */
export interface FakeS3 {
  bucketExists: boolean;
  objects: Map<string, string>;
  /** When set, every upload fails with this S3 error code. */
  uploadError: string | null;
  isPublic: boolean;
}

/** The real toolbar popup. Playwright does not expose it as a page, so this drives it over CDP. */
export interface Popup {
  share: () => Promise<void>;
  status: () => Promise<string>;
  link: () => Promise<string | null>;
  close: () => Promise<void>;
}

interface Fixtures {
  s3: FakeS3;
  port: number;
  context: BrowserContext;
  browserSession: CDPSession;
  extensionId: string;
  optionsPage: Page;
  /** Clicks the toolbar button while `page` is in front, and returns the popup. */
  openPopup: (page: Page) => Promise<Popup>;
}

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires the pattern.
  s3: async ({}, use) =>
    use({ bucketExists: true, objects: new Map(), uploadError: null, isPublic: true }),

  port: async ({ s3 }, use) => {
    const dir = mkdtempSync(join(tmpdir(), 'read-share-cert-'));
    const [key, cert] = [join(dir, 'key.pem'), join(dir, 'cert.pem')];
    execFileSync(
      'openssl',
      `req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=test -keyout ${key} -out ${cert}`.split(
        ' ',
      ),
      { stdio: 'ignore' },
    );
    const server = createServer(
      { key: readFileSync(key), cert: readFileSync(cert) },
      (req, res) => {
        const url = `https://${req.headers.host}${req.url}`;
        const html = { 'content-type': 'text/html; charset=utf-8' };
        if (url === ARTICLE_URL) return res.writeHead(200, html).end(ARTICLE);
        if (url === 'https://news.test/empty') return res.writeHead(200, html).end('<p>Hi</p>');
        if (req.headers.host === DOMAIN) {
          const page = s3.objects.get(`${BUCKET_URL}${req.url}`);
          const headers = { ...html, 'access-control-allow-origin': '*' };
          return res.writeHead(page ? 200 : 403, headers).end(page);
        }
        if (!url.startsWith(BUCKET_URL)) return res.writeHead(404).end();
        if (req.method === 'PUT') {
          const chunks: Buffer[] = [];
          req.on('data', (chunk: Buffer) => chunks.push(chunk));
          req.on('end', () => {
            const code = req.headers.authorization?.includes('AKIATEST')
              ? s3.uploadError
              : 'InvalidAccessKeyId';
            if (code) return res.writeHead(403).end(`<Error><Code>${code}</Code></Error>`);
            const body = Buffer.concat(chunks).toString();
            if (req.url === '/') s3.bucketExists = true;
            if (!s3.bucketExists) {
              return res.writeHead(404).end('<Error><Code>NoSuchBucket</Code></Error>');
            }
            if (req.url === '/?policy') s3.isPublic = body.includes('s3:GetObject');
            if (req.url!.startsWith('/p/')) s3.objects.set(url, body);
            res.writeHead(200).end();
          });
          return;
        }
        const object = s3.objects.get(url);
        if (req.method !== 'GET' || !object || !s3.isPublic) return res.writeHead(403).end();
        res.writeHead(200, html).end(object);
      },
    );
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    await use((server.address() as AddressInfo).port);
    server.closeAllConnections();
    server.close();
    rmSync(dir, { recursive: true });
  },

  context: async ({ port }, use) => {
    const dist = resolve('dist');
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      ignoreHTTPSErrors: true,
      args: [
        `--disable-extensions-except=${dist}`,
        `--load-extension=${dist}`,
        `--host-resolver-rules=MAP * 127.0.0.1:${port}`,
        '--ignore-certificate-errors',
        '--enable-unsafe-extension-debugging',
      ],
    });
    await use(context);
    await context.close();
  },

  browserSession: async ({ context }, use) => {
    await use(await context.browser()!.newBrowserCDPSession());
  },

  extensionId: async ({ browserSession }, use) => {
    const { extensions } = await browserSession.send('Extensions.getExtensions');
    await use(extensions[0]!.id);
  },

  optionsPage: async ({ context, extensionId }, use) => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/options/options.html`);
    await use(page);
  },

  openPopup: async ({ browserSession, extensionId }, use) => {
    await use(async (page) => {
      await page.bringToFront();
      const tab = await findTarget(browserSession, 'tab', page.url());
      // Acts as a click on the toolbar button, so it also grants activeTab.
      await browserSession.send('Extensions.triggerAction', { id: extensionId, targetId: tab });
      const popupUrl = `chrome-extension://${extensionId}/popup/popup.html`;
      return attachPopup(browserSession, await findTarget(browserSession, 'page', popupUrl));
    });
  },
});

async function findTarget(session: CDPSession, type: string, url: string): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const { targetInfos } = await session.send('Target.getTargets', { filter: [{ type }] });
    const target = targetInfos.find((info) => info.url === url);
    if (target) return target.targetId;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`No ${type} target at ${url}`);
}

async function attachPopup(session: CDPSession, targetId: string): Promise<Popup> {
  const { sessionId } = await session.send('Target.attachToTarget', { targetId, flatten: false });
  let lastId = 0;

  async function evaluate<T>(expression: string): Promise<T> {
    const id = ++lastId;
    const reply = new Promise<T>((done) => {
      const listen = (event: { sessionId: string; message: string }) => {
        const message = JSON.parse(event.message) as {
          id: number;
          result: { result: { value: T } };
        };
        if (event.sessionId !== sessionId || message.id !== id) return;
        session.off('Target.receivedMessageFromTarget', listen);
        done(message.result.result.value);
      };
      session.on('Target.receivedMessageFromTarget', listen);
    });
    const params = { expression, userGesture: true, returnByValue: true };
    const message = JSON.stringify({ id, method: 'Runtime.evaluate', params });
    await session.send('Target.sendMessageToTarget', { sessionId, message });
    return reply;
  }

  // A person can only click a loaded, focused popup. Chrome refuses clipboard writes without focus.
  while (!(await evaluate<boolean>(`document.readyState === 'complete' && document.hasFocus()`))) {
    await new Promise((done) => setTimeout(done, 50));
  }

  return {
    share: () => evaluate(`document.querySelector('#share').click()`),
    status: () => evaluate(`document.querySelector('#status').textContent`),
    link: () => evaluate(`document.querySelector('#link:not([hidden])')?.href ?? null`),
    close: async () => {
      await session.send('Target.closeTarget', { targetId });
    },
  };
}
