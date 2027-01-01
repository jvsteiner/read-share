const MAX_SLUG_LENGTH = 60;
const RANDOM_BYTES = 16;

/** Names a page `p/<title-slug>-<random>.html`. The random part keeps links unguessable. */
export function objectKey(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/\p{Mark}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/^-+|-+$/g, '');
  const bytes = crypto.getRandomValues(new Uint8Array(RANDOM_BYTES));
  const random = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `p/${slug || 'page'}-${random}.html`;
}
