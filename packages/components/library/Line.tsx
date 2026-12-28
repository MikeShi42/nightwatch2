export function Line({
  title,
  points,
  unit = '',
}: {
  title?: string;
  points: { name: string; value: number }[];
  unit?: string;
}) {
  const values = points.map(({ value }) => value);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const x = (index: number) => (index / Math.max(1, points.length - 1)) * 600;
  const y = (value: number) => 130 - ((value - low) / (high - low || 1)) * 120;
  const show = (value: number) => `${unit}${value.toLocaleString('en-US')}`;
  const last = points.at(-1);
  if (!last) return <p>No data yet.</p>;
  return (
    <figure className="line">
      <figcaption>
        <span>{title}</span>
        <span>
          {show(low)} to {show(high)}
        </span>
      </figcaption>
      <svg viewBox="-6 0 612 140" role="img" aria-label={title ?? 'Chart'}>
        <polyline
          points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')}
        />
        <circle cx={x(points.length - 1)} cy={y(last.value)} r="4" />
      </svg>
      <div>
        <span>{points[0]?.name}</span>
        <span>
          {last.name}, {show(last.value)}
        </span>
      </div>
    </figure>
  );
}
