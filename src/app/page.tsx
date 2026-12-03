"use client";

import { useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { SAMPLE_COMPONENT } from "./sample";

type Status = "idle" | "reviewing" | "done" | "error";

export default function Home() {
  const [code, setCode] = useState("");
  const [review, setReview] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const abortRef = useRef<AbortController | null>(null);

  async function runReview() {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setReview("");
    setStatus("reviewing");

    try {
      const res = await fetch("/api/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => null);
        setReview(`> ${data?.error ?? "The review failed. Try again."}`);
        setStatus("error");
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        setReview((prev) => prev + chunk);
      }
      setStatus("done");
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setReview("> Could not reach the server. Check that it is running.");
      setStatus("error");
    }
  }

  function stop() {
    abortRef.current?.abort();
    setStatus("done");
  }

  const reviewing = status === "reviewing";
  const lineCount = code ? code.split("\n").length : 0;

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-5 py-8 md:px-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            Perf<span className="text-accent">Lens</span>
          </h1>
          <p className="mt-1 max-w-xl text-sm text-muted">
            Paste a React component. Claude finds what makes it re-render or slow down, explains each problem,
            and rewrites the component with the fixes.
          </p>
        </div>
        <a
          href="https://github.com/ikamran01/perflens"
          className="text-sm text-muted underline-offset-4 hover:text-foreground hover:underline"
        >
          Source on GitHub
        </a>
      </header>

      <div className="grid flex-1 gap-5 lg:grid-cols-2">
        <section className="flex min-h-[28rem] flex-col rounded-xl border border-border bg-surface">
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <span className="font-mono text-xs text-muted">Component.tsx{lineCount ? ` · ${lineCount} lines` : ""}</span>
            <button
              type="button"
              onClick={() => setCode(SAMPLE_COMPONENT)}
              className="text-xs text-muted hover:text-foreground"
            >
              Load example
            </button>
          </div>
          <textarea
            value={code}
            onChange={(e) => setCode(e.target.value)}
            spellCheck={false}
            placeholder="Paste a React component here…"
            className="flex-1 resize-none bg-transparent p-4 font-mono text-[13px] leading-6 text-foreground outline-none placeholder:text-muted"
          />
          <div className="flex items-center justify-end gap-3 border-t border-border px-4 py-3">
            {reviewing && (
              <button type="button" onClick={stop} className="text-sm text-muted hover:text-foreground">
                Stop
              </button>
            )}
            <button
              type="button"
              onClick={runReview}
              disabled={reviewing || code.trim().length === 0}
              className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-black transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {reviewing ? "Reviewing…" : "Review performance"}
            </button>
          </div>
        </section>

        <section className="flex min-h-[28rem] flex-col rounded-xl border border-border bg-surface">
          <div className="border-b border-border px-4 py-2.5">
            <span className="font-mono text-xs text-muted">Review</span>
          </div>
          <div className="review flex-1 overflow-y-auto p-5" aria-live="polite">
            {review ? (
              <ReactMarkdown>{review}</ReactMarkdown>
            ) : reviewing ? (
              <p className="text-sm text-muted">Reading your component…</p>
            ) : (
              <p className="text-sm text-muted">
                The review appears here: a summary, each issue ranked by severity, and the fixed component.
              </p>
            )}
          </div>
        </section>
      </div>

      <footer className="mt-8 text-xs text-muted">
        Built by{" "}
        <a href="https://www.linkedin.com/in/ikamran01/" className="hover:text-foreground">
          Kamran Ahmad
        </a>{" "}
        with Next.js and the Claude API.
      </footer>
    </main>
  );
}
