export function Stats({
  items,
}: {
  items: { value: string | number; name: string }[];
}) {
  return (
    <div className="stats">
      {items.slice(0, 4).map(({ value, name }) => (
        <div key={name}>
          <strong>{value}</strong>
          <span>{name}</span>
        </div>
      ))}
    </div>
  );
}
