# Read Share: design

Status: approach and design approved by Jamie on 2027-01-01.

## Intent

Click Share on a web page. Get a link to a clean, readable, text-only copy that other people can open. The assumed purpose is sending people an article without the clutter of the original page.

Users are Jamie, or a few people who each have their own S3 bucket.

## Goals

- One click from article to a public link on the clipboard.
- A readable page that carries the original link.
- No server to run.

## Non-goals

- Pictures and original layout. Pictures are a possible later version.
- Accounts, a hosted service, or a shared bucket.
- A list of past shares, or editing and deleting shares from the extension.
- Browsers other than Chrome.

## Anti-goals

- A shared page must never run script taken from the source page.
- The extension must never need a key that can read, list or delete bucket contents.

## Approaches

| Approach | Trade-off |
|---|---|
| **A. Extension uploads straight to the user's bucket (picked)** | No server or running cost. Each user does a one-time AWS setup and keeps a key in the browser. |
| B. Hosted service with logins and one bucket | Easy for people who do not know S3. Needs a server, accounts, abuse handling and running costs. |

Jamie picked A. The users can set up their own bucket, so a server adds work without adding value.

## Behaviour

### Setup

- An options page takes bucket, region, access key ID and secret access key.
- A Test button uploads a small page under the share prefix, then reads it at its public URL without credentials. This proves both writing and public reading. It reports which of the two failed.
- The test always writes the same object, because the key cannot delete.
- When the bucket does not exist, a Create bucket button appears. It creates the bucket, opens the `p/` prefix to public reads, tests it and saves the settings. Creation needs a click, so a mistyped name does not make a bucket.
- Changing any field hides the button, so it only ever acts on the bucket that was tested.
- The README gives the exact bucket policy and IAM policy to paste.

### Custom domain

- An optional field. Uploads always go to S3, and only the link uses the domain.
- `make domain` deploys `infra/domain.yaml` with the user's own AWS access: a certificate, a CloudFront distribution and, with Route 53, the DNS records. The extension's key gets no new rights.
- CloudFront does not cache, so a deleted page disappears at once. It adds a CORS header, so the Test button can read through the domain without a new Chrome permission.
- Test reads the page from S3 first and from the domain second, so the message names the part that fails. The domain must return the exact test page, because a parked domain can also answer with success.
- Create bucket does not test the domain, because the domain is set up after the bucket.

### Share

1. The user clicks the toolbar button, which opens a popup with a Share button.
2. The extension reads the current tab as rendered, and extracts the article.
3. It builds one self-contained HTML file and uploads it.
4. It copies the public link and shows it in the popup.

Sharing the same page again creates a new link.

### The page

- Title, author and site name when known, original link, share date, and article text.
- Keeps headings, paragraphs, lists, quotes, code, tables and links.
- Removes images, media, forms, embeds, scripts, styles and event handlers.
- Relative links become absolute. Only `http`, `https` and `mailto` links survive.
- Inline CSS, no script, no outside requests. Works on phones and in dark mode.
- Carries a `noindex` robots tag.

### The link

- Object key: `p/<title-slug>-<random>.html`, with at least 128 bits of randomness.
- Public URL: `https://<custom domain>/<key>` when a domain is set, otherwise the HTTPS S3 object URL. The S3 website endpoint is not used, because it is HTTP only.

### Errors

Each case gives a plain message that says what to do:

- Setup is missing.
- Chrome does not let extensions read this page.
- No article text was found.
- S3 refused the key, the bucket or the region.
- The upload took longer than 10 seconds.
- The upload worked but the clipboard copy failed. The link stays visible.

## Constraints

- Chrome Manifest V3, TypeScript.
- Mozilla Readability extracts the article.
- Every outbound fetch has a timeout.
- No model calls.

## Security and privacy

- The key is stored in `chrome.storage.local`, unencrypted. It is not synced.
- The lasting IAM policy allows only `s3:PutObject` on the `p/` prefix. A second policy allows creating and opening the one named bucket. The README tells the user to remove it after setup.
- The bucket policy allows public `s3:GetObject` on the `p/` prefix only. Listing stays blocked.
- Anyone with a link can read that page, including text from paid or private pages.
- Sharing a full article by another author can infringe copyright. That decision is the user's.

## Left to the builder

File layout, bundler, test tools, visual styling and message wording.
