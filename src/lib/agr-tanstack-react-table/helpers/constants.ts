import type { TableState } from '@tanstack/react-table';

export const CONCATENATION_DELIMITER = "|~|"; //Just needs to be something unlikely to be in plaintext data

export const DEFAULT_TABLE_STATE: TableState = {
  columnFilters: [],
  columnOrder: [],
  columnPinning: { left: [], right: [] },
  columnSizing: {},
  columnSizingInfo: {
    columnSizingStart: [],
    deltaOffset: null,
    deltaPercentage: null,
    isResizingColumn: false,
    startOffset: null,
    startSize: null,
  },
  columnVisibility: {},
  expanded: {},
  grouping: [],
  pagination: { pageIndex: 0, pageSize: 10 },
  rowPinning: { top: [], bottom: [] },
  rowSelection: {},
  sorting: [],
  globalFilter: null,
};
