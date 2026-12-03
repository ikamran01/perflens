import Anthropic from "@anthropic-ai/sdk";
import { WEB_SYSTEM_PROMPT } from "../../../../shared/prompts.mjs";
import { demoReviewStream } from "./demo";

const MAX_CODE_CHARS = 20_000;
const TEXT_HEADERS = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" };

const client = new Anthropic();

export async function POST(req: Request) {
  let code: unknown;
  try {
    ({ code } = await req.json());
  } catch {
    return Response.json({ error: "Send JSON with a `code` field." }, { status: 400 });
  }

  if (typeof code !== "string" || code.trim().length === 0) {
    return Response.json({ error: "Paste a React component first." }, { status: 400 });
  }
  if (code.length > MAX_CODE_CHARS) {
    return Response.json(
      { error: `That's ${code.length.toLocaleString()} characters. Paste one component under ${MAX_CODE_CHARS.toLocaleString()}.` },
      { status: 413 },
    );
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    return new Response(demoReviewStream(code), { headers: TEXT_HEADERS });
  }

  const stream = client.beta.messages.stream({
    model: "claude-opus-5-5",
    max_tokens: 64000,
    output_config: { effort: "medium" },
    // If a safety classifier declines, the API re-runs the request on a fallback model.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: WEB_SYSTEM_PROMPT,
    messages: [{ role: "user", content: "```tsx\n" + code + "\n```" }],
  });

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            controller.enqueue(encoder.encode(event.delta.text));
          }
        }
        const final = await stream.finalMessage();
        if (final.stop_reason === "refusal") {
          controller.enqueue(encoder.encode("\n\n> The review was declined for this input. Try a different component."));
        } else if (final.stop_reason === "max_tokens") {
          controller.enqueue(encoder.encode("\n\n> The review was cut off because it got too long."));
        }
      } catch (error) {
        controller.enqueue(encoder.encode(`\n\n> ${describeError(error)}`));
      } finally {
        controller.close();
      }
    },
    cancel() {
      stream.abort();
    },
  });

  return new Response(body, { headers: TEXT_HEADERS });
}

function describeError(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) {
    return "The server's Anthropic API key is invalid. Check ANTHROPIC_API_KEY in .env.local.";
  }
  if (error instanceof Anthropic.RateLimitError) {
    return "Too many requests right now. Wait a minute and try again.";
  }
  if (error instanceof Anthropic.BadRequestError) {
    return `The request was rejected: ${error.message}`;
  }
  if (error instanceof Anthropic.APIError) {
    return `Claude API error (${error.status ?? "network"}). Try again.`;
  }
  console.error(error);
  return "Something went wrong while reviewing. Try again.";
}
