import { ShareError } from './errors';

export interface Settings {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Serves the bucket at `https://<domain>/`. Empty when links use the S3 address. */
  domain: string;
}

const STORAGE_KEY = 'settings';

/** Trims pasted values and checks them. Bucket and region become part of the upload host name. */
export function parseSettings(raw: Settings): Settings {
  const settings: Settings = {
    bucket: raw.bucket.trim(),
    region: raw.region.trim(),
    accessKeyId: raw.accessKeyId.trim(),
    secretAccessKey: raw.secretAccessKey.trim(),
    domain: raw.domain
      .trim()
      .toLowerCase()
      .replace(/^https:\/\/|\/$/g, ''),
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
  if (
    settings.domain &&
    !/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(settings.domain)
  ) {
    throw new ShareError('Enter the domain name only, such as share.example.com.');
  }
  return settings;
}

export async function loadSettings(): Promise<Settings | null> {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  const settings = stored[STORAGE_KEY] as
    (Omit<Settings, 'domain'> & Partial<Settings>) | undefined;
  return settings ? { domain: '', ...settings } : null;
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: settings });
}
