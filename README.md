# PerfLens

Paste a React component and get a performance review from Claude. PerfLens finds what makes the component re-render or slow down, ranks each problem by severity, explains it, and rewrites the component with the fixes applied.

![PerfLens: a React component on the left, Claude's ranked performance review on the right](docs/screenshot.png)

PerfLens works in two places:

- **Web app:** paste one component and get a streamed review with the fixed code.
- **GitHub Action:** every pull request that touches `.jsx` or `.tsx` files gets one PerfLens comment listing the performance issues in the changed lines. The comment is updated on each new push.

Built with **Next.js 16 (App Router)**, **TypeScript**, **Tailwind CSS v4** and the **Claude API** (`@anthropic-ai/sdk`).

## What it catches

- Unnecessary re-renders from inline objects, arrays and functions passed to `memo` children
- `useEffect` hooks with missing dependency arrays, and state that should be derived instead of synced
- Expensive work (filter, sort, reduce) repeated on every render
- Index keys on lists that reorder
- Context values that change identity on every render

It also says when `useMemo` or `useCallback` **wouldn't** help, so you don't get advice to memoize everything.

## How it works

```
Browser (page.tsx)
  │  POST /api/review { code }
  ▼
Route handler (src/app/api/review/route.ts)
  │  client.beta.messages.stream(...)  model: claude-opus-5-5
  ▼
Claude API ──► text deltas streamed back as plain text ──► rendered live as Markdown
```

- **Streaming:** the route handler forwards Claude's text as it arrives, so the review shows up in the page right away instead of after the full response.
- **The API key stays on the server.** The browser never sees it.
- **Demo mode:** with no `ANTHROPIC_API_KEY` set, the app streams a saved review of the example component, so you can try it without a key or any API cost.
- **Input limit:** components over 20,000 characters are rejected before any API call.
- **Refusal fallback:** the request sets `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`). If a safety classifier declines, the API re-runs the request on a fallback model.
- **Typed errors:** a bad key, a rate limit or an API error each gets a clear message in the UI.

## Review pull requests automatically

Add this workflow to any repository as `.github/workflows/perflens.yml`, and add your key as a repository secret named `ANTHROPIC_API_KEY` (Settings → Secrets and variables → Actions):

```yaml
name: PerfLens

on:
  pull_request:
    types: [opened, synchronize, reopened]

permissions:
  contents: read
  pull-requests: write

jobs:
  review:
    runs-on: ubuntu-latest
    steps:
      - uses: ikamran01/perflens/action@main
        with:
          anthropic-api-key: ${{ secrets.ANTHROPIC_API_KEY }}
```

On each push to a pull request, the action:

1. Lists the PR's changed `.jsx` and `.tsx` files (up to 10 by default)
2. Sends each file to Claude with line numbers and the line ranges the PR changed, so the review focuses on new code
3. Posts one comment with every file's issues, ranked **High**, **Medium** and **Low** with line numbers, and edits that same comment on later pushes instead of adding new ones

| Input | Default | What it does |
| --- | --- | --- |
| `anthropic-api-key` | none | Your key. If it's empty, the action skips with a warning and doesn't fail the PR |
| `model` | `claude-opus-5-5` | Claude model to use |
| `max-files` | `10` | Most files reviewed per run. The rest are listed as skipped |
| `extensions` | `.jsx,.tsx` | File types to review |
| `github-token` | `github.token` | Token for reading the PR and writing the comment |

Pull requests from forks don't get repository secrets, so the action skips them.

The action's logic is covered by unit tests and an end-to-end test that runs it against fake GitHub and Claude servers: `cd action && npm test`.

## Run it locally

You need Node.js 20+. For live reviews of your own code, you also need an Anthropic API key from [console.anthropic.com](https://console.anthropic.com). Without one, the app runs in demo mode.

```bash
git clone https://github.com/ikamran01/perflens.git
cd perflens
npm install
cp .env.example .env.local   # then put your key in ANTHROPIC_API_KEY
npm run dev
```

Open http://localhost:3000, click **Load example**, then **Review performance**.

## Deploy

On Vercel, import the repo and add `ANTHROPIC_API_KEY` under Settings → Environment Variables.

A public deployment spends your API credits on every review. Set a monthly spend limit in the Anthropic Console before sharing the link.

## Project structure

```
src/app/
  page.tsx              UI: editor, streaming review panel
  api/review/route.ts   Server route that calls Claude and streams the reply
  api/review/demo.ts    Saved review served in demo mode (no API key)
  sample.ts             Example component with typical performance problems
  globals.css           Theme and Markdown styles
shared/
  prompts.mjs           Review prompts used by both the web app and the action
action/
  action.yml            GitHub Action definition
  review-pr.mjs         Lists PR files, reviews them with Claude, updates the comment
  lib.mjs               Diff parsing, file selection and comment building
  *.test.mjs            Unit and end-to-end tests
.github/workflows/
  perflens.yml          Runs PerfLens on this repo's own pull requests
  ci.yml                Lint, build and action tests
```

## Author

**Kamran Ahmad**, Frontend Engineer
[LinkedIn](https://www.linkedin.com/in/ikamran01/) · [dev.to](https://dev.to/ikamran01)
