// A component with typical performance problems, for the "Load example" button.
export const SAMPLE_COMPONENT = `import { useState, useEffect, memo } from "react";

const ProductRow = memo(function ProductRow({ product, onSelect, style }) {
  return (
    <li style={style} onClick={() => onSelect(product.id)}>
      {product.name} - ₹{product.price}
    </li>
  );
});

export default function ProductList({ products }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(null);
  const [filtered, setFiltered] = useState([]);

  useEffect(() => {
    setFiltered(
      products
        .filter((p) => p.name.toLowerCase().includes(query.toLowerCase()))
        .sort((a, b) => a.price - b.price)
    );
  });

  const total = products.reduce((sum, p) => sum + p.price, 0);

  return (
    <div>
      <input value={query} onChange={(e) => setQuery(e.target.value)} />
      <p>Total value: ₹{total}</p>
      <ul>
        {filtered.map((product, i) => (
          <ProductRow
            key={i}
            product={product}
            onSelect={(id) => setSelected(id)}
            style={{ padding: 8, fontWeight: product.id === selected ? 700 : 400 }}
          />
        ))}
      </ul>
    </div>
  );
}
`;
