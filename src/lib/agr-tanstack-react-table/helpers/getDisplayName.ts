import type { Column } from '@tanstack/react-table';

export const getDisplayName = <TData>(column: Column<TData>) => {
  if (column.columnDef.meta?.displayName) return column.columnDef.meta.displayName;
  if (typeof column.columnDef.header === 'string') return column.columnDef.header;
  return column.id;
};

export default getDisplayName;
