# PerfLens

Paste a React component and get a performance review from Claude. PerfLens finds what makes the component re-render or slow down, ranks each problem by severity, explains it, and rewrites the component with the fixes applied.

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
```

## Author

**Kamran Ahmad**, Frontend Engineer
[LinkedIn](https://www.linkedin.com/in/ikamran01/) · [dev.to](https://dev.to/ikamran01)
