import type { ReactNode } from 'react';

export const Row = ({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children?: ReactNode;
}) => (
  <div className="setting">
    <span className="nw-grow">
      {title}
      {note && <small>{note}</small>}
    </span>
    {children}
  </div>
);
