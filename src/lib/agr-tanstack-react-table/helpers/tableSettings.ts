import type { RowData, Table, TableState } from '@tanstack/react-table';
import { DEFAULT_TABLE_STATE } from '@agr-tanstack-react-table/helpers/constants.ts';
import { useReducer, useState } from 'react';
import type { InteractiveTableProps } from '@agr-tanstack-react-table/AllianceInteractiveTable.tsx';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useSmartStorage } from '@agr-tanstack-react-table/hooks';
import fetchData from '../../fetchData';

export const overrideSettings = (defaultSettings: TableState, localSettings: Partial<TableState>): TableState => ({
  ...defaultSettings,
  ...localSettings,
  columnPinning: {
    ...defaultSettings.columnPinning,
    ...localSettings.columnVisibility,
  },
  pagination: {
    ...defaultSettings.pagination,
    ...localSettings.pagination,
  },
  rowPinning: {
    ...defaultSettings.rowPinning,
    ...localSettings.rowPinning,
  },
  columnVisibility: {
    ...defaultSettings.columnVisibility,
    ...localSettings.columnVisibility,
  },
});

export const getDefaultSettingsForTable = <TData extends RowData>(
  table: Table<TData>,
  userDefaults: Partial<TableState>
): TableState =>
  overrideSettings(DEFAULT_TABLE_STATE, {
    columnOrder: table.getAllLeafColumns().map((c) => c.id),
    ...userDefaults,
    columnVisibility: {
      ...Object.fromEntries(table.getAllLeafColumns().map((col) => [col.id, true])),
      ...userDefaults.columnVisibility,
    },
  });

export const sanitizeLocalSettings = <TData extends RowData>(
  table: Table<TData>,
  localDefaults: Partial<TableState>
): Partial<TableState> => {
  const columnIds = table.getAllLeafColumns().map((col) => col.id);

  const sanitizedSettings: Partial<TableState> = {};

  // columnFilters
  if (localDefaults.columnFilters) {
    sanitizedSettings.columnFilters = localDefaults.columnFilters.filter((filter) => columnIds.includes(filter.id));
  }

  // columnOrder
  if (localDefaults.columnOrder) {
    const sanitizedLocalColumnOrder = localDefaults.columnOrder.filter((columnId) => columnIds.includes(columnId));

    columnIds.forEach((columnId) => {
      if (!sanitizedLocalColumnOrder.includes(columnId)) {
        sanitizedLocalColumnOrder.push(columnId);
      }
    });
    sanitizedSettings.columnOrder = sanitizedLocalColumnOrder;
  }

  // columnSizing
  if (localDefaults.columnSizing) {
    sanitizedSettings.columnSizing = Object.fromEntries(
      Object.entries(localDefaults.columnSizing).filter(([id, _num]) => columnIds.includes(id))
    );
  }

  // expanded
  if (localDefaults.expanded) {
    sanitizedSettings.expanded = localDefaults.expanded;
  }

  // grouping
  if (localDefaults.grouping) {
    sanitizedSettings.grouping = localDefaults.grouping.filter((columnId) => columnIds.includes(columnId));
  }

  // rowSelection
  if (localDefaults.rowSelection) {
    sanitizedSettings.rowSelection = localDefaults.rowSelection;
  }

  if (localDefaults.sorting) {
    sanitizedSettings.sorting = localDefaults.sorting.filter((sort) => columnIds.includes(sort.id));
  }

  // columnPinning
  if (localDefaults.columnPinning) {
    sanitizedSettings.columnPinning = {};

    // columnPinning.left
    if (localDefaults.columnPinning.left) {
      sanitizedSettings.columnPinning.left = localDefaults.columnPinning.left.filter((columnId) =>
        columnIds.includes(columnId)
      );
    }

    // columnPinning.right
    if (localDefaults.columnPinning.right) {
      sanitizedSettings.columnPinning.right = localDefaults.columnPinning.right.filter((columnId) =>
        columnIds.includes(columnId)
      );
    }
  }

  // pagination
  if (localDefaults.pagination) {
    sanitizedSettings.pagination = localDefaults.pagination;
  }

  // rowPinning
  if (localDefaults.rowPinning) {
    sanitizedSettings.rowPinning = localDefaults.rowPinning;
  }

  // columnVisibility
  if (localDefaults.columnVisibility) {
    const sanitizedLocalColumnVisibility = Object.fromEntries(
      Object.entries(localDefaults.columnVisibility).filter(([id, _num]) => columnIds.includes(id))
    );

    columnIds.forEach((columnId) => {
      if (sanitizedLocalColumnVisibility[columnId] === undefined) {
        sanitizedLocalColumnVisibility[columnId] = true;
      }
    });
    sanitizedSettings.columnVisibility = sanitizedLocalColumnVisibility;
  }

  return sanitizedSettings;
};

type InteractiveTableSettingsReducerState = {
  tableState: TableState;
  localSettingsBehind: boolean;
};

type InteractiveTableSettingsReducerAction =
  | {
      type: 'SYNC_LOCAL_SETTINGS';
    }
  | {
      type: 'UPDATE' | 'LOCAL_SETTINGS_UPDATED';
      newTableState: TableState;
    };

const tableSettingsReducer = (
  state: InteractiveTableSettingsReducerState,
  action: InteractiveTableSettingsReducerAction
): InteractiveTableSettingsReducerState => {
  switch (action.type) {
    case 'UPDATE':
      return {
        tableState: action.newTableState,
        localSettingsBehind: true,
      };
    case 'SYNC_LOCAL_SETTINGS':
      return {
        tableState: state.tableState,
        localSettingsBehind: false,
      };
    case 'LOCAL_SETTINGS_UPDATED':
      return {
        tableState: action.newTableState,
        localSettingsBehind: false,
      };
  }
};

export const useTableSettingsReducer = (defaultState: TableState) =>
  useReducer(tableSettingsReducer, {
    tableState: defaultState,
    localSettingsBehind: true,
  });
