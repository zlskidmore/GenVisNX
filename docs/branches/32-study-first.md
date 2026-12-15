# Branch review: `web/study-first`

> **What it changes:** once you've built your study, the app opens it, not the demo. A new
> `serve.py` starts the app and stops the browser reusing old files. Built on
> `cli/progress-bar`.

## 1. Try it

```bash
python3 serve.py
```

- <http://localhost:8800>: your study
- <http://localhost:8800/?study=demo>: the demo

## 2. Why

The app showed the demo whenever the address had no `?study=study`. The browser could
also keep old copies of the scripts, from before studies existed. Either way you saw the
demo with nothing to say why.

## 3. Reading order

1. `web/shared/study.js` §1: how a study is chosen.
2. `serve.py`: a file server plus one header, `Cache-Control: no-store`.

## 4. Concept: top-level `await`

`study.js` asks the server whether your study exists before anything else runs. `await`
outside a function makes every file that imports it wait for the answer.

## 5. Check your understanding

1. Why does `appUrl()` now add `?study=` even for the demo?
2. Why did the port change from 8000 to 8800? (Hint: the browser keeps files per address.)

## 6. Merge

```bash
git switch main
git merge --no-ff web/study-first      # includes every branch it's built on
```
