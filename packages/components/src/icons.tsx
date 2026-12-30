import type { AgentIconValue, Constellation } from '@nightwatch/shared';
import type { ReactNode } from 'react';

const chain = (
  closed: boolean,
  ...stars: Constellation['stars']
): Constellation => ({
  stars,
  lines: stars
    .slice(1)
    .map<[number, number]>((_, i) => [i, i + 1])
    .concat(closed ? [[stars.length - 1, 0]] : []),
});

const inbox = chain(true, [0, 1], [10, 1], [10, 7], [0, 7]);
inbox.stars.push([5, 4]);
inbox.lines.push([0, 4], [4, 1]);

const shapes = new Map<string, Constellation>([
  ['inbox', inbox],
  ['house', chain(true, [0, 4], [4, 0], [9, 4], [8, 8], [1, 8])],
  ['briefing', chain(true, [0, 7], [2, 3], [5, 2], [8, 3], [10, 7])],
  ['deals', chain(true, [0, 0], [5, 0], [10, 4], [5, 8], [0, 4])],
  ['trip', chain(false, [0, 7], [3, 2], [7, 4], [10, 1])],
  ['meals', chain(true, [5, 0], [9, 3], [5, 8], [1, 3])],
  ['people', chain(true, [1, 1], [5, 4], [9, 1], [9, 7], [1, 7])],
  ['work', chain(false, [0, 8], [3, 5], [6, 5], [10, 0])],
  ['money', chain(false, [0, 8], [3, 4], [5, 6], [10, 0])],
]);

const shapeFor = (icon: AgentIconValue) =>
  typeof icon === 'string' ? (shapes.get(icon) ?? inbox) : icon;

export const Plus = () => (
  <Line size={14} box={14} width={1.6}>
    <path d="M7 1.5v11M1.5 7h11" />
  </Line>
);

export function AgentIcon({
  icon,
  size = 20,
}: {
  icon: AgentIconValue;
  size?: number;
}) {
  const { stars, lines } = shapeFor(icon);
  const point = ([x, y]: [number, number]) =>
    [x * 2.4 + 4, y * 3 + 4].join(' ');
  return (
    <svg
      className="nw-agent-icon"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
    >
      {icon === 'star' ? (
        <path
          d="M16 3L18.5 13.5L29 16L18.5 18.5L16 29L13.5 18.5L3 16L13.5 13.5z"
          fill="var(--primary)"
        />
      ) : (
        <>
          {lines.map(([from, to], i) => {
            const a = stars[from];
            const b = stars[to];
            if (!a || !b) return null;
            return (
              <path
                key={i}
                d={`M${point(a)}L${point(b)}`}
                stroke="#6C6C73"
                strokeWidth="1.8"
              />
            );
          })}
          {stars.map(([x, y]) => (
            <circle
              key={`${x},${y}`}
              cx={x * 2.4 + 4}
              cy={y * 3 + 4}
              r={2.3}
              fill="#E9E9EC"
            />
          ))}
        </>
      )}
    </svg>
  );
}

const dotKey = ([x, y]: [number, number]) => x + y * 13;

function lineDots({ stars, lines }: Constellation) {
  const cells = new Map<number, [number, number]>();
  for (const [from, to] of lines) {
    const a = stars[from];
    const b = stars[to];
    if (!a || !b) continue;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const steps = Math.max(Math.abs(dx), Math.abs(dy));
    for (let i = 1; i < steps; i++) {
      const cell: [number, number] = [
        Math.round(a[0] + (dx * i) / steps),
        Math.round(a[1] + (dy * i) / steps),
      ];
      cells.set(dotKey(cell), cell);
    }
  }
  for (const star of stars) cells.delete(dotKey(star));
  return Array.from(cells.values());
}

function mainDots() {
  const cells: [number, number][] = [];
  for (let i = 0; i < 13; i++) {
    cells.push([i, 6]);
    if (i !== 6) cells.push([6, i]);
  }
  cells.push([5, 5], [7, 5], [5, 7], [7, 7]);
  return cells.map(([x, y]) => {
    const distance = Math.abs(x - 6) + Math.abs(y - 6);
    const white = (x === 6 || y === 6) && distance < 4;
    return (
      <rect
        key={dotKey([x, y])}
        x={x * 3}
        y={y * 3}
        width="2"
        height="2"
        fill={white ? '#fff' : '#5CF1FF'}
        opacity={distance > 4 ? 0.75 : 1}
      />
    );
  });
}

export function ConstellationIcon({
  icon,
  main = false,
}: {
  icon: AgentIconValue;
  main?: boolean;
}) {
  const shape = shapeFor(icon);
  return (
    <svg
      width={main ? 39 : 33}
      height={main ? 39 : 27}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {main ? (
        mainDots()
      ) : (
        <>
          <g className="constellation-lines">
            {lineDots(shape).map(([x, y]) => (
              <rect
                key={dotKey([x, y])}
                x={x * 3}
                y={y * 3}
                width="2"
                height="2"
                fill="currentColor"
              />
            ))}
          </g>
          <g className="constellation-stars">
            {shape.stars.map(([x, y], i) => (
              <rect
                key={dotKey([x, y])}
                x={x * 3}
                y={y * 3}
                width="2"
                height="2"
                fill="currentColor"
                opacity={i < 2 ? 1 : 0.68}
              />
            ))}
          </g>
        </>
      )}
    </svg>
  );
}

export const NavListIcon = () => (
  <Line size={15} box={15}>
    <path d="M5.5 3.5h8m-8 4h8m-8 4h8" />
    <path d="M2 3.5h.1M2 7.5h.1M2 11.5h.1" strokeWidth="2" />
  </Line>
);

export const NavSkyIcon = () => (
  <Line size={15} box={15} width={0.9}>
    <path d="M2.5 3.5L6.5 6 6 11.5 12 12.5 12.5 6.5 6.5 6" opacity=".55" />
    <path
      d="M2.5 3.5h.1M6.5 6h.1M6 11.5h.1M12 12.5h.1M12.5 6.5h.1"
      strokeWidth="2.6"
    />
  </Line>
);

export const Moon = ({ size = 15 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
    <path
      d="M10.8 1.6A6.8 6.8 0 1 0 14.6 11 5.7 5.7 0 0 1 10.8 1.6z"
      fill="#EFE3BC"
    />
  </svg>
);

const Line = ({
  size = 16,
  width = 1.3,
  box = 16,
  children,
}: {
  size?: number;
  width?: number;
  box?: number;
  children: ReactNode;
}) => (
  <svg
    width={size}
    height={size}
    viewBox={`0 0 ${box} ${box}`}
    fill="none"
    stroke="currentColor"
    strokeWidth={width}
    strokeLinecap="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

export const WorkingIcon = () => (
  <svg
    role="img"
    aria-label="Working"
    width="11"
    height="11"
    viewBox="0 0 11 11"
  >
    <circle
      cx="5.5"
      cy="5.5"
      r="4.6"
      fill="none"
      stroke="#8E8E95"
      strokeWidth="1.2"
    />
    <path d="M5.5 .9a4.6 4.6 0 0 1 0 9.200z" fill="#8E8E95" />
  </svg>
);

export const LinkIcon = () => (
  <Line>
    <path d="M6 10L10 6M7.5 4.5l1-1a2.8 2.8 0 0 1 4 4l-1 1M8.5 11.5l-1 1a2.8 2.8 0 0 1-4-4l1-1" />
  </Line>
);
export const ExternalLinkIcon = () => (
  <Line>
    <path d="M9 3h4v4M13 3 7 9M7 4H3v9h9V9" />
  </Line>
);
export const SlidersIcon = () => (
  <Line>
    <path d="M2 5h6M12 5h2M2 11h2M8 11h6" />
    <circle cx="10" cy="5" r="1.8" />
    <circle cx="6" cy="11" r="1.8" />
  </Line>
);
export const SidebarIcon = () => (
  <Line size={17} box={17} width={1.4}>
    <rect x="1.5" y="2.5" width="14" height="12" rx="2.5" />
    <path d="M6.5 2.5v12" />
  </Line>
);
export const ArrowUp = () => (
  <Line width={2}>
    <path d="M8 13V3.5M3.5 8L8 3.5L12.5 8" />
  </Line>
);
export const Chevron = ({ open }: { open: boolean }) => (
  <span className="nw-chevron" data-open={open}>
    <Line size={12} box={12} width={1.6}>
      <path d="M2 4l4 4 4-4" />
    </Line>
  </span>
);
