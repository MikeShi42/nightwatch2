import { Table as MantineTable } from '@mantine/core';
import type { Table as PortableTable } from '@nightwatch/components/library';
import type { ComponentProps } from 'react';

export function Table({ columns, rows }: ComponentProps<typeof PortableTable>) {
  return <MantineTable data={{ head: columns, body: rows }} />;
}
