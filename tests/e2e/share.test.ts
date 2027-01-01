import { expect, type Page } from '@playwright/test';
import { ARTICLE_URL, BUCKET_URL, DOMAIN, test } from './fixtures';

async function fillSettings(page: Page, accessKeyId = 'AKIATEST'): Promise<void> {
  await page.getByLabel('Bucket').fill('my-pages');
  await page.getByLabel('Region').fill(' us-east-1 ');
  await page.getByLabel('Access key ID').fill(accessKeyId);
  await page.getByLabel('Secret access key').fill('secret');
}

async function saveSettings(page: Page): Promise<void> {
  await fillSettings(page);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved.');
}

test('shares an article and copies a public link', async ({
  context,
  optionsPage,
  openPopup,
  s3,
}) => {
  await saveSettings(optionsPage);
  const article = await context.newPage();
  await article.goto(ARTICLE_URL);

  const popup = await openPopup(article);
  await popup.share();
  await expect.poll(popup.status).toBe('Shared. The link is copied.');
  const url = (await popup.link())!;
  expect(url).toMatch(/\/p\/river-report-[0-9a-f]{32}\.html$/);
  expect([...s3.objects.keys()]).toEqual([url]);

  await popup.share();
  await expect.poll(popup.status).toBe('Shared. The link is copied.');
  const secondUrl = await popup.link();
  expect(secondUrl).not.toBe(url);
  expect([...s3.objects.keys()]).toEqual([url, secondUrl]);
  await popup.close();
  await article.bringToFront();
  await context.grantPermissions(['clipboard-read'], { origin: new URL(ARTICLE_URL).origin });
  expect(await article.evaluate(() => navigator.clipboard.readText())).toBe(secondUrl);

  const shared = await context.newPage();
  await shared.goto(url);
  await expect(shared.getByRole('heading', { name: 'River Report' })).toHaveCount(1);
  await expect(shared.getByText('Added by a script, after loading.')).toBeVisible();
  await expect(shared.getByText('Site menu')).toHaveCount(0);
  await expect(shared.locator('img, script')).toHaveCount(0);
  await expect(shared.getByRole('link', { name: 'Read the original' })).toHaveAttribute(
    'href',
    ARTICLE_URL,
  );
  await expect(shared.getByRole('link', { name: 'the map' })).toHaveAttribute(
    'href',
    'https://news.test/map',
  );
});

test('asks for settings before the first share', async ({ context, openPopup }) => {
  const article = await context.newPage();
  await article.goto(ARTICLE_URL);
  const popup = await openPopup(article);
  await popup.share();
  await expect.poll(popup.status).toMatch(/in Settings first/);
});

test('explains pages it cannot share', async ({ context, optionsPage, openPopup, s3 }) => {
  await saveSettings(optionsPage);
  for (const [url, message] of [
    ['https://news.test/empty', /No article text/],
    ['chrome://version/', /does not let extensions/],
  ] as const) {
    const page = await context.newPage();
    await page.goto(url);
    const popup = await openPopup(page);
    await popup.share();
    await expect.poll(popup.status, url).toMatch(message);
    await popup.close();
  }
  expect(s3.objects.size).toBe(0);
});

test('tests the connection', async ({ optionsPage, s3 }) => {
  const check = optionsPage.getByRole('button', { name: 'Test' });
  const status = optionsPage.getByRole('status');

  await fillSettings(optionsPage, 'AKIAWRONG');
  await check.click();
  await expect(status).toHaveText(/does not know this access key/);

  await fillSettings(optionsPage);
  s3.isPublic = false;
  await check.click();
  await expect(status).toHaveText(/not public/);

  s3.isPublic = true;
  await check.click();
  await expect(status).toHaveText(/It works/);
  expect([...s3.objects.keys()]).toEqual([`${BUCKET_URL}/p/connection-test.html`]);
});

test('keeps saved settings', async ({ optionsPage }) => {
  await saveSettings(optionsPage);
  await optionsPage.reload();
  await expect(optionsPage.getByLabel('Bucket')).toHaveValue('my-pages');
  await expect(optionsPage.getByLabel('Region')).toHaveValue('us-east-1');
});

test('creates a missing bucket when asked', async ({ optionsPage, s3 }) => {
  s3.bucketExists = false;
  s3.isPublic = false;
  const create = optionsPage.getByRole('button', { name: 'Create bucket' });
  const check = optionsPage.getByRole('button', { name: 'Test' });
  const status = optionsPage.getByRole('status');
  await fillSettings(optionsPage);
  await expect(create).toBeHidden();

  await check.click();
  await expect(status).toHaveText(/does not exist/);
  await expect(create).toBeVisible();
  expect(s3.bucketExists).toBe(false);

  await optionsPage.getByLabel('Bucket').fill('my-page');
  await expect(create).toBeHidden();

  await optionsPage.getByLabel('Bucket').fill('my-pages');
  await check.click();
  await create.click();
  await expect(status).toHaveText('The bucket is ready, and these settings are saved.');
  await expect(create).toBeHidden();
  await optionsPage.reload();
  await expect(optionsPage.getByLabel('Bucket')).toHaveValue('my-pages');
});

test('shares links on a custom domain', async ({ context, optionsPage, openPopup, s3 }) => {
  const status = optionsPage.getByRole('status');
  const domain = optionsPage.getByLabel('Custom domain');
  await fillSettings(optionsPage);

  await domain.fill('news.test');
  await optionsPage.getByRole('button', { name: 'Test' }).click();
  await expect(status).toHaveText(/bucket works.*news\.test/);

  await domain.fill(`https://${DOMAIN}/`);
  await optionsPage.getByRole('button', { name: 'Test' }).click();
  await expect(status).toHaveText(/It works/);
  await optionsPage.getByRole('button', { name: 'Save' }).click();
  await expect(status).toHaveText('Saved.');

  const article = await context.newPage();
  await article.goto(ARTICLE_URL);
  const popup = await openPopup(article);
  await popup.share();
  await expect.poll(popup.status).toBe('Shared. The link is copied.');
  const url = (await popup.link())!;
  expect(url).toMatch(/^https:\/\/share\.test\/p\/river-report-/);
  expect([...s3.objects.keys()]).toContain(url.replace(`https://${DOMAIN}`, BUCKET_URL));
  await article.goto(url);
  await expect(article.getByRole('heading', { name: 'River Report' })).toBeVisible();
});

test('opens settings saved without a domain', async ({ context, optionsPage, openPopup }) => {
  await optionsPage.evaluate(() =>
    chrome.storage.local.set({
      settings: {
        bucket: 'my-pages',
        region: 'us-east-1',
        accessKeyId: 'AKIATEST',
        secretAccessKey: 'secret',
      },
    }),
  );
  await optionsPage.reload();
  await expect(optionsPage.getByLabel('Bucket')).toHaveValue('my-pages');
  await expect(optionsPage.getByLabel('Custom domain')).toHaveValue('');
  const article = await context.newPage();
  await article.goto(ARTICLE_URL);
  const popup = await openPopup(article);
  await popup.share();
  await expect.poll(popup.link).toContain(`${BUCKET_URL}/p/`);
});
