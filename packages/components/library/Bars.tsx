interface BarRow {
  name: string;
  value: number;
  /** Where it was meant to end. */
  plan?: number;
  label?: string;
  note?: string;
}

/** One bar a row. It turns amber when it goes past its plan. */
export function Bars({
  title,
  rows,
  legend,
}: {
  title?: string;
  rows: BarRow[];
  legend?: string;
}) {
  const most = Math.max(1, ...rows.flatMap(r => [r.value, r.plan ?? 0]));
  const width = (value: number) => `${(Math.max(0, value) / most) * 100}%`;
  return (
    <div className="bars">
      {(title || legend) && (
        <div className="bars-head">
          <span>{title}</span>
          {legend && (
            <span>
              <i className="mark" /> {legend}
            </span>
          )}
        </div>
      )}
      {rows.map(({ name, value, plan, label, note }) => (
        <div className="bar" key={name}>
          <span>{name}</span>
          <span className="track">
            <i
              className={
                plan !== undefined && value > plan ? 'fill over' : 'fill'
              }
              style={{ width: width(value) }}
            />
            {plan !== undefined && (
              <i className="mark" style={{ left: width(plan) }} />
            )}
          </span>
          <span>
            {label ?? value.toLocaleString('en-US')}{' '}
            {note && <small>{note}</small>}
          </span>
        </div>
      ))}
    </div>
  );
}
