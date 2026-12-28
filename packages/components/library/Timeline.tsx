export function Timeline({
  items,
}: {
  items: { time: string; title: string; detail?: string }[];
}) {
  return (
    <ol className="timeline">
      {items.map(({ time, title, detail }, index) => (
        <li key={index}>
          <span>{time}</span>
          <div>
            <strong>{title}</strong>
            {detail && <p>{detail}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}
