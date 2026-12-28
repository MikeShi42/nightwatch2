import type { ReactNode } from 'react';

interface Shape {
  points: [number, number][];
  /** The brightest star. */
  lead: number;
  lines: [number, number][];
}

/** Every agent is a small constellation. Main is a single star. */
const shapes: Record<string, Shape> = {
  inbox: {
    points: [
      [5, 9],
      [27, 9],
      [27, 23],
      [5, 23],
      [16, 17],
    ],
    lead: 1,
    lines: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [0, 4],
      [4, 1],
    ],
  },
};

const chain = (...points: [number, number][]): Shape => ({
  points,
  lead: 1,
  lines: points.map((_, at) => [at, (at + 1) % points.length]),
});
shapes.house = chain([4, 15], [16, 5], [28, 15], [24, 27], [8, 27]);
shapes.briefing = chain([3, 23], [8, 13], [16, 9], [24, 13], [29, 23]);
shapes.deals = chain([5, 6], [17, 6], [28, 17], [17, 28], [5, 17]);
shapes.trip = chain([4, 24], [12, 8], [22, 14], [29, 5]);
shapes.trip.lines = [
  [0, 1],
  [1, 2],
  [2, 3],
];
shapes.meals = chain([16, 4], [27, 14], [16, 28], [5, 14]);
shapes.people = chain([6, 8], [16, 14], [26, 8], [26, 24], [6, 24]);
shapes.work = chain([4, 27], [12, 19], [20, 19], [28, 5]);
shapes.work.lines = [
  [0, 1],
  [1, 2],
  [2, 3],
];
shapes.money = {
  ...chain([5, 25], [11, 16], [17, 20], [27, 6]),
  lines: [
    [0, 1],
    [1, 2],
    [2, 3],
  ],
};

export const Plus = () => (
  <Line size={14} box={14} width={1.6}>
    <path d="M7 1.5v11M1.5 7h11" />
  </Line>
);

export function AgentIcon({
  icon,
  size = 20,
}: {
  icon: string;
  size?: number;
}) {
  const shape = shapes[icon];
  return (
    <svg
      className="nw-agent-icon"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
    >
      {shape ? (
        <>
          {shape.lines.map(([from, to]) => {
            const [x1, y1] = shape.points[from] ?? [0, 0];
            const [x2, y2] = shape.points[to] ?? [0, 0];
            return (
              <path
                key={`${from}-${to}`}
                d={`M${x1} ${y1}L${x2} ${y2}`}
                stroke="#7FA3A6"
                strokeWidth="1.88"
              />
            );
          })}
          {shape.points.map(([cx, cy], index) => (
            <circle
              key={`${cx}-${cy}`}
              cx={cx}
              cy={cy}
              r={index === shape.lead ? 3.75 : 2.88}
              fill="#E4ECEC"
            />
          ))}
        </>
      ) : (
        <path
          d="M16 3L18.5 13.5L29 16L18.5 18.5L16 29L13.5 18.5L3 16L13.5 13.5z"
          fill="#85CED1"
        />
      )}
    </svg>
  );
}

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
