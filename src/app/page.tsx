"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import { SAMPLE_COMPONENT } from "./sample";

type Status = "idle" | "reviewing" | "done" | "error";
type Severity = "High" | "Medium" | "Low";

const SEVERITIES: Severity[] = ["High", "Medium", "Low"];
const SEVERITY_DOT: Record<Severity, string> = {
  High: "bg-sev-high",
  Medium: "bg-sev-medium",
  Low: "bg-sev-low",
};

/** Severity mark: a colored dot and the level in mono, used in the issue list and the header count. */
function SeverityMark({ level, children }: { level: Severity; children?: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-xs text-foreground">
      <span className={`size-1.5 rounded-full ${SEVERITY_DOT[level]}`} aria-hidden />
      {children ?? level}
    </span>
  );
}

const markdownComponents: Components = {
  strong({ children }) {
    const text = typeof children === "string" ? children : null;
    if (text && (SEVERITIES as string[]).includes(text)) {
      return <SeverityMark level={text as Severity} />;
    }
    return <strong>{children}</strong>;
  },
};

const focusRing =
  "outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface";

export default function Home() {
  const [code, setCode] = useState("");
  const [review, setReview] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const abortRef = useRef<AbortController | null>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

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

  const counts = useMemo(() => {
    const found = SEVERITIES.map((level) => ({
      level,
      count: review.match(new RegExp(`\\*\\*${level}\\*\\*`, "g"))?.length ?? 0,
    }));
    return found.filter((s) => s.count > 0);
  }, [review]);

  return (
    <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col px-6 py-8 md:px-8 lg:h-dvh lg:min-h-0 lg:flex-none">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-lg font-medium tracking-tight">PerfLens</h1>
          <p className="mt-1 max-w-xl text-sm text-secondary">
            Paste a React component. Claude finds what makes it re-render or slow down, explains each problem,
            and rewrites the component with the fixes.
          </p>
        </div>
        <a
          href="https://github.com/ikamran01/perflens"
          className={`rounded text-sm text-muted transition-colors hover:text-foreground ${focusRing}`}
        >
          Source on GitHub
        </a>
      </header>

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-2 lg:grid-rows-[minmax(0,1fr)]">
        <section className="flex h-[560px] min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-surface transition-colors focus-within:border-border-strong lg:h-auto">
          <div className="flex h-10 items-center justify-between border-b border-border px-4">
            <span className="font-mono text-xs text-muted">
              Component.tsx{lineCount ? ` · ${lineCount} lines` : ""}
            </span>
            <button
              type="button"
              onClick={() => setCode(SAMPLE_COMPONENT)}
              className={`rounded text-xs text-muted transition-colors hover:text-foreground ${focusRing}`}
            >
              Load example
            </button>
          </div>

          <div className="relative flex min-h-0 flex-1 overflow-hidden">
            <div
              ref={gutterRef}
              aria-hidden
              className="w-12 shrink-0 overflow-hidden border-r border-border py-4 pr-3 text-right font-mono text-[13px] leading-6 text-muted/60 tabular-nums select-none"
            >
              {Array.from({ length: Math.max(lineCount, 1) }, (_, i) => (
                <div key={i}>{i + 1}</div>
              ))}
            </div>
            <textarea
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onScroll={(e) => {
                if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
              }}
              wrap="off"
              spellCheck={false}
              aria-label="React component code"
              placeholder="Paste a React component"
              className="flex-1 resize-none overflow-auto bg-transparent p-4 font-mono text-[13px] leading-6 whitespace-pre text-foreground outline-none placeholder:text-muted"
            />
          </div>

          <div className="flex h-16 items-center justify-end gap-4 border-t border-border px-4">
            {reviewing && (
              <button
                type="button"
                onClick={stop}
                className={`rounded text-sm text-muted transition-colors hover:text-foreground ${focusRing}`}
              >
                Stop
              </button>
            )}
            <button
              type="button"
              onClick={runReview}
              disabled={reviewing || code.trim().length === 0}
              className={`h-9 rounded-lg bg-accent px-4 text-sm font-medium text-black transition-[opacity,transform] hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${focusRing}`}
            >
              {reviewing ? "Reviewing" : "Review performance"}
            </button>
          </div>
        </section>

        <section className="flex h-[560px] min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-surface lg:h-auto">
          <div className="flex h-10 items-center justify-between border-b border-border px-4">
            <span className="font-mono text-xs text-muted">Review</span>
            {counts.length > 0 && (
              <span className="flex items-center gap-3" aria-label="Issues by severity">
                {counts.map(({ level, count }) => (
                  <SeverityMark key={level} level={level}>
                    {count} {level.toLowerCase()}
                  </SeverityMark>
                ))}
              </span>
            )}
          </div>
          <div className="review min-h-0 flex-1 overflow-y-auto p-6" aria-live="polite">
            {review ? (
              <ReactMarkdown components={markdownComponents}>{review}</ReactMarkdown>
            ) : reviewing ? (
              <p className="text-sm text-muted">Reading your component</p>
            ) : (
              <p className="max-w-sm text-sm text-muted">
                The review appears here: a summary, each issue ranked by severity, and the fixed component.
              </p>
            )}
          </div>
        </section>
      </div>

      <footer className="mt-8 text-xs text-muted">
        Built by{" "}
        <a
          href="https://www.linkedin.com/in/ikamran01/"
          className={`rounded transition-colors hover:text-foreground ${focusRing}`}
        >
          Kamran Ahmad
        </a>{" "}
        with Next.js and the Claude API
      </footer>
    </main>
  );
}
