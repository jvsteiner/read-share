import { ShareError, userMessage } from '../lib/errors';
import { createBucket, testConnection } from '../lib/s3';
import { loadSettings, parseSettings, saveSettings, type Settings } from '../lib/settings';
import { showStatus } from '../lib/status';

const FIELDS = ['bucket', 'region', 'accessKeyId', 'secretAccessKey', 'domain'] as const;

const form = document.querySelector<HTMLFormElement>('#form')!;
const testButton = document.querySelector<HTMLButtonElement>('#test')!;
const createButton = document.querySelector<HTMLButtonElement>('#create')!;
const statusLine = document.querySelector<HTMLElement>('#status')!;
const input = (name: string) => form.elements.namedItem(name) as HTMLInputElement;

form.addEventListener('submit', (event) => {
  event.preventDefault();
  void run('Saving…', 'Saved.', saveSettings);
});
testButton.addEventListener('click', () => {
  void run('Testing…', 'It works. Save these settings if you have not yet.', testConnection);
});
createButton.addEventListener('click', () => {
  void run(
    'Creating the bucket…',
    'The bucket is ready, and these settings are saved.',
    async (settings) => {
      await createBucket(settings);
      await saveSettings(settings);
      createButton.hidden = true;
    },
  );
});
// The offer is only for the bucket that the last test looked for.
form.addEventListener('input', () => (createButton.hidden = true));
void fill();

async function fill(): Promise<void> {
  const settings = await loadSettings();
  if (settings) FIELDS.forEach((name) => (input(name).value = settings[name]));
}

async function run(
  busy: string,
  done: string,
  action: (settings: Settings) => Promise<void>,
): Promise<void> {
  const buttons = form.querySelectorAll('button');
  buttons.forEach((button) => (button.disabled = true));
  showStatus(statusLine, busy);
  try {
    const raw = Object.fromEntries(FIELDS.map((name) => [name, input(name).value]));
    await action(parseSettings(raw as unknown as Settings));
    showStatus(statusLine, done);
  } catch (error) {
    showStatus(statusLine, userMessage(error), true);
    if (error instanceof ShareError && error.code === 'NoSuchBucket') createButton.hidden = false;
  } finally {
    buttons.forEach((button) => (button.disabled = false));
  }
}
