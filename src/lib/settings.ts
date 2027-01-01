import { ShareError } from './errors';

export interface Settings {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

const STORAGE_KEY = 'settings';

/** Trims pasted values and checks them. Bucket and region become part of the upload host name. */
export function parseSettings(raw: Settings): Settings {
  const settings: Settings = {
    bucket: raw.bucket.trim(),
    region: raw.region.trim(),
    accessKeyId: raw.accessKeyId.trim(),
    secretAccessKey: raw.secretAccessKey.trim(),
  };
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(settings.bucket)) {
    throw new ShareError('Enter the bucket name only, such as my-shared-pages.');
  }
  // AWS China uses a different domain, which the extension has no permission to reach.
  if (!/^(?!cn-)[a-z]{2}(-[a-z]+)+-\d+$/.test(settings.region)) {
    throw new ShareError('Enter an AWS region code, such as us-east-1.');
  }
  if (!settings.accessKeyId) throw new ShareError('Enter the access key ID.');
  if (!settings.secretAccessKey) throw new ShareError('Enter the secret access key.');
  return settings;
}

export async function loadSettings(): Promise<Settings | null> {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  return (stored[STORAGE_KEY] as Settings | undefined) ?? null;
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: settings });
}
