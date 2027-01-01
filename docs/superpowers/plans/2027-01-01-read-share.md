# Read Share Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Chrome extension that turns the current article into a clean static page in the user's S3 bucket and copies the link.

**Architecture:** The popup injects a function that returns the tab's rendered HTML. The popup parses it in an inert document, extracts and sanitizes the article, renders one HTML file, signs a PUT with SigV4 and sends it to S3. All logic lives in `src/lib` and has no Chrome dependency except `settings.ts`.

**Tech Stack:** Manifest V3, TypeScript 6, esbuild, `@mozilla/readability`, `dompurify`, `aws4fetch`, Vitest with jsdom, Playwright, ESLint, Prettier, Make.

**Spec:** `docs/superpowers/specs/2027-01-01-read-share-design.md`

## Scope

- `src/**`
- `tests/**`
- `scripts/**`
- `infra/**`
- `docs/**`
- `.github/**`
- `Makefile`
- `README.md`
- `package.json`
- `package-lock.json`
- `*.config.*`
- `tsconfig.json`
- `.*`

## Commitments

- Every outbound fetch carries `AbortSignal.timeout(10_000)`.
- Tests check behaviour that follows from a constant, not the constant's value.
- An assertion in a loop names the case it checks.

## Acceptance criteria

- AC-1: One click on Share uploads a page and copies its public link.
- AC-2: The page keeps text structure and links, and drops pictures, forms, scripts and styles.
- AC-3: The page cannot run script from the source page.
- AC-4: Each link has at least 128 random bits, and every share makes a new link.
- AC-5: Test tells apart a failed write and a failed public read.
- AC-6: Every error case in the spec gives a plain message.
- AC-7: The documented key can only add files under `p/`.
- AC-8: `make check` runs every check, and CI runs the same.

## Global Constraints

- Object key: `p/<title-slug>-<random>.html`.
- Uploads stop after 10 seconds. There are no retries.
- Surviving link schemes: `http`, `https`, `mailto`.
- Permissions: `activeTab`, `scripting`, `storage`, `clipboardWrite`, host `https://*.amazonaws.com/*`.
- Credentials live in `chrome.storage.local`.

## Review Focus

- Title with no Latin letters: the key still has a valid slug (Task 1).
- Title or URL containing HTML: it shows as text (Task 1).
- Page that sets its own `<base>`: relative links resolve as they did on the page (Task 1).
- Bucket name with dots: the URL uses path style, so HTTPS certificates match (Task 2).
- Pasted settings with stray spaces: they are trimmed (Task 2).

---

### Task 1: Page to HTML

**Files:** Create `src/lib/errors.ts`, `src/lib/extract.ts`, `src/lib/render.ts`, `src/lib/key.ts`; tests in `tests/unit/`. Includes the repo scaffold: `package.json`, `tsconfig.json`, lint and format config.

**Interfaces (produces):**
- `class ShareError extends Error` whose message is shown to the user
- `interface PageSnapshot { html: string; url: string; baseUrl: string }`
- `interface Article { title: string; byline: string | null; siteName: string; url: string; lang: string | null; dir: string | null; contentHtml: string }`
- `extractArticle(page: PageSnapshot): Article`
- `renderPage(article: Article, sharedAt: Date): string`
- `objectKey(title: string): string`

- [ ] Write failing tests for AC-2, AC-3, AC-4 and the first three Review Focus lines
- [ ] Run `make test`; expect failures
- [ ] Implement; sanitizing is the last step before rendering
- [ ] Run `make test`; expect pass
- [ ] Commit

### Task 2: Upload

**Files:** Create `src/lib/s3.ts`, `src/lib/settings.ts`; tests in `tests/unit/`.

**Interfaces (produces):**
- `interface Settings { bucket: string; region: string; accessKeyId: string; secretAccessKey: string }`
- `parseSettings(raw: Settings): Settings`, which trims and throws `ShareError` on a bad value
- `loadSettings(): Promise<Settings | null>`, `saveSettings(s: Settings): Promise<void>`
- `publicUrl(s: Settings, key: string): string`
- `uploadPage(s: Settings, key: string, html: string): Promise<string>`, which returns the public URL
- `testConnection(s: Settings): Promise<void>`

- [ ] Write failing tests for AC-5, each S3 error code, the timeout, dotted buckets and trimming
- [ ] Run `make test`; expect failures
- [ ] Implement with `AwsClient.sign`, then `fetch` with a timeout signal
- [ ] Run `make test`; expect pass
- [ ] Commit

### Task 3: Extension

**Files:** Create `src/manifest.json`, `src/popup/*`, `src/options/*`, `src/icons/*`, `scripts/build.mjs`, `tests/e2e/*`.

**Interfaces (consumes):** everything from Tasks 1 and 2.

- [ ] Write an end-to-end test that loads `dist/` in Chromium against a local HTTPS server standing in for S3 that sends no CORS headers. Cover AC-1, AC-5 and AC-6
- [ ] Run `make e2e`; expect failure
- [ ] Implement the pages and the build
- [ ] Run `make e2e`; expect pass
- [ ] Commit

### Task 4: Repo

**Files:** Create `Makefile`, `README.md`, `infra/bucket-policy.json`, `infra/iam-policy.json`, `.github/workflows/ci.yml`.

- [ ] Make targets: `help install build watch test e2e lint format typecheck check package policies clean`
- [ ] `make policies BUCKET=name` prints both policies filled in (AC-7)
- [ ] Run `make check` and `make package`; expect success (AC-8)
- [ ] Commit
