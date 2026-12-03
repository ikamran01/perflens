import { SAMPLE_COMPONENT } from "@/app/sample";

// Demo mode: with no ANTHROPIC_API_KEY set, the route streams this saved review
// of the example component, so the app can be tried without an API key.

const NOTE =
  "> **Demo mode.** No API key is set, so this is a saved review of the example component. Add `ANTHROPIC_API_KEY` to `.env.local` to review your own code with Claude.\n\n";

const SAMPLE_REVIEW = `## Summary
This component re-renders far more than it needs to, and the \`useEffect\` with no dependency array puts it in an infinite render loop. Deriving the filtered list during render fixes the loop and removes a whole piece of state.

## Issues
1. **High**: \`useEffect(() => { setFiltered(...) })\` has no dependency array, so it runs after every render. Each run sets a new array, which triggers another render, which runs the effect again. Delete the \`filtered\` state and compute the list with \`useMemo\` from \`products\` and \`query\`.

2. **High**: \`key={i}\` uses the array index on a list that is filtered and sorted. When the order changes, React reuses the wrong rows, so selection styling and row state land on the wrong product. Use \`key={product.id}\`.

3. **Medium**: \`ProductRow\` is wrapped in \`memo\`, but it gets a new \`onSelect\` arrow function and a new \`style\` object on every render, so \`memo\` never skips a row. Every row re-renders on each keystroke. Pass \`setSelected\` directly (React keeps it stable), pass an \`isSelected\` boolean, and build the style inside the row.

4. **Low**: \`query.toLowerCase()\` runs once per product inside \`filter\`. Compute it once before filtering.

5. **Low**: \`total\` is recalculated on every render. A \`reduce\` over a normal product list is cheap, so \`useMemo\` would not help here unless the list grows to thousands of items.

## Improved code
\`\`\`tsx
import { useState, useMemo, memo } from "react";

const ProductRow = memo(function ProductRow({ product, isSelected, onSelect }) {
  return (
    <li
      style={{ padding: 8, fontWeight: isSelected ? 700 : 400 }}
      onClick={() => onSelect(product.id)}
    >
      {product.name} - ₹{product.price}
    </li>
  );
});

export default function ProductList({ products }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(null);

  const filtered = useMemo(() => {
    const q = query.toLowerCase();
    return products
      .filter((p) => p.name.toLowerCase().includes(q))
      .sort((a, b) => a.price - b.price);
  }, [products, query]);

  const total = products.reduce((sum, p) => sum + p.price, 0);

  return (
    <div>
      <input value={query} onChange={(e) => setQuery(e.target.value)} />
      <p>Total value: ₹{total}</p>
      <ul>
        {filtered.map((product) => (
          <ProductRow
            key={product.id}
            product={product}
            isSelected={product.id === selected}
            onSelect={setSelected}
          />
        ))}
      </ul>
    </div>
  );
}
\`\`\`
`;

const OTHER_CODE_REVIEW =
  "Demo mode can only review the example component. Click **Load example** to see a full review, or add an API key to review this code.";

const normalize = (s: string) => s.replace(/\r\n/g, "\n").trim();

/** Streams the saved review in small chunks so it appears the way a live review does. */
export function demoReviewStream(code: string): ReadableStream<Uint8Array> {
  const isSample = normalize(code) === normalize(SAMPLE_COMPONENT);
  const text = NOTE + (isSample ? SAMPLE_REVIEW : OTHER_CODE_REVIEW);
  const encoder = new TextEncoder();
  const chunks = text.match(/[\s\S]{1,24}/g) ?? [];
  let cancelled = false;

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const chunk of chunks) {
        if (cancelled) return;
        controller.enqueue(encoder.encode(chunk));
        await new Promise((r) => setTimeout(r, 15));
      }
      controller.close();
    },
    cancel() {
      cancelled = true;
    },
  });
}
