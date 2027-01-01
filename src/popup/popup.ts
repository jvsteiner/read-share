import { ShareError, userMessage } from '../lib/errors';
import { extractArticle, type PageSnapshot } from '../lib/extract';
import { objectKey } from '../lib/key';
import { renderPage } from '../lib/render';
import { uploadPage } from '../lib/s3';
import { loadSettings } from '../lib/settings';
import { showStatus } from '../lib/status';

const shareButton = document.querySelector<HTMLButtonElement>('#share')!;
const settingsButton = document.querySelector<HTMLButtonElement>('#settings')!;
const statusLine = document.querySelector<HTMLElement>('#status')!;
const link = document.querySelector<HTMLAnchorElement>('#link')!;

shareButton.addEventListener('click', () => void share());
settingsButton.addEventListener('click', () => void chrome.runtime.openOptionsPage());

async function share(): Promise<void> {
  shareButton.disabled = true;
  link.hidden = true;
  showStatus(statusLine, 'Sharing…');
  try {
    const settings = await loadSettings();
    if (!settings) throw new ShareError('Add your S3 bucket in Settings first.');

    const article = extractArticle(await readActiveTab());
    const url = await uploadPage(
      settings,
      objectKey(article.title),
      renderPage(article, new Date()),
    );

    link.href = url;
    link.textContent = url;
    link.hidden = false;
    await copyLink(url);
  } catch (error) {
    showStatus(statusLine, userMessage(error), true);
  } finally {
    shareButton.disabled = false;
  }
}

async function copyLink(url: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(url);
    showStatus(statusLine, 'Shared. The link is copied.');
  } catch {
    showStatus(statusLine, 'Shared, but the link was not copied. Copy it from here:');
  }
}

async function readActiveTab(): Promise<PageSnapshot> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let page: PageSnapshot | undefined;
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab!.id! },
      func: () => ({
        html: document.documentElement.outerHTML,
        url: location.href,
        baseUrl: document.baseURI,
      }),
    });
    page = injection?.result;
  } catch {
    // Chrome blocks its own pages, the Web Store and some others.
  }
  if (!page || !/^https?:/.test(page.url)) {
    throw new ShareError('Chrome does not let extensions read this page.');
  }
  return page;
}
