# Branch review: `web/favicon`

> **What it fixes:** "code 404, message File not found" in the terminal, over and over. Built on
> `mut/select-region`.

## 1. Look at it

Restart `python3 serve.py` and click around. No more 404s, and the browser tab has an icon.

## 2. Reading order

| # | File | What to look for |
|---|---|---|
| 1 | `serve.py` | `log_error`: a missing file is now named |
| 2 | `web/favicon.svg` | The icon; each page's `<head>` links to it |

## 3. Concepts

**Browsers ask for an icon you never mentioned.** With no `<link rel="icon">` in a page, they try
`/favicon.ico`. We had neither, so nearly every page load made a harmless 404.
Some ask for it even with the link, so `serve.py` answers with the new icon.

## 4. Known limitations

- A missing *optional* file is still reported, though the pages cope: `mut/manifest.json`, for a study with
  no prepared mutations.

## 5. Merge

```bash
git switch main
git merge --no-ff web/favicon      # includes every branch it's built on
```
