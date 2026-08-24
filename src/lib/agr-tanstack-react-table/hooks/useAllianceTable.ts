import { useEffect, useState } from 'react';

import {
  getExpandedRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type RowData,
  type Table,
  type TableState,
} from '@tanstack/react-table';

import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query';

import { stringify } from 'qs';
import fetchData from '../../fetchData';

import { useSmartStorage } from '@agr-tanstack-react-table/hooks';
import { useChildRowEnabledReactTable } from '@agr-tanstack-react-table/getChildRowEnabledCoreRowModel.ts';
import type { InteractiveTableProps } from '@agr-tanstack-react-table/AllianceInteractiveTable.tsx';
import {
  getDefaultSettingsForTable,
  sanitizeLocalSettings,
  overrideSettings,
  useTableSettingsReducer,
} from '@agr-tanstack-react-table/helpers';
import type { MultiTextInputFilterValue } from '@agr-tanstack-react-table/types';

export type UseAllianceTableReturnType<TData> = {
  table: Table<TData>;
  query: UseQueryResult<unknown, Error>;
  queryParams: string;
  useFrontendLogic: boolean;
};

export const useAllianceTable = <TData extends RowData>({
  id: tableId,
  useLocalStorageForTableState,
  columns,
  data,
  sortable,
  useColumnVisibility,
  query: queryProps,
}: InteractiveTableProps<TData>): UseAllianceTableReturnType<TData> => {
  const [localSettings, updateLocalSettings] = useSmartStorage<TableState>(`interactiveTableSettings.${tableId}`);
  const [queryKeys, setQueryKeys] = useState<unknown[]>([]);
  const [queryParams, setQueryParams] = useState('');

  const useFrontendLogic = queryProps === undefined;

  const query = useQuery({
    enabled: !useFrontendLogic,
    queryKey: [queryProps?.baseUrl, ...queryKeys],
    queryFn: () => fetchData(queryProps?.baseUrl + queryParams, queryProps?.fetchOptions, queryProps?.fetchTimeout),
    placeholderData: keepPreviousData,
    ...(queryProps?.config ? queryProps.config : {}),
  });

  const table = useChildRowEnabledReactTable({
    columns,
    data: useFrontendLogic ? data : ((query.data as { results: TData[] })?.results ?? []),
    ...(!useFrontendLogic
      ? {
          rowCount: (query.data as { total: number })?.total,
          manualPagination: true,
          manualSort: true,
          manualFiltering: true,
        }
      : {}),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getRowCanExpand: (_) => true,
    getExpandedRowModel: getExpandedRowModel(),
    enableSorting: sortable,
    defaultColumn: {
      enableSorting: false,
      filterFn: (row, columnId, filterValue) => {
        filterValue = filterValue as MultiTextInputFilterValue;
        const values = [...filterValue.pills, ...(filterValue.inputText === '' ? [] : [filterValue.inputText])];

        for (let i = 0; i < values.length; i++) {
          if (!((row.getValue(columnId) || '') as string).toLowerCase().includes(values[i].toLowerCase())) {
            return false;
          }
        }
        return true;
      },
    },
  });

  /** Create initial settings after table in instantiated.
   *
   * We need to make sure the columnOrder and columnVisibility states are explicitly defined. Ussusally you would
   * not need to worry about this because Tanstack Table accounts for it automatically, however, for the drag and drop
   * library to work, it needs to have a fully defined list of what is visible and in what order.
   *
   * Although you can pass initial state directly, the columnOrder and columnVisibility state both require the
   * column's id in order to be set properly. Because of the way the helper works for generating the ColumnDef's,
   * the id for each column is not easily accessible from the columns prop. Instantiating the table first gives
   * us easy access to each column id.
   *
   * Additionally, we only want to set the columnVisibility for leaf columns, which are also not easily accessed
   * from the columns prop.
   */
  const initialSettings = {
    columnOrder: table.getAllLeafColumns().map((c) => c.id),
    columnVisibility: Object.fromEntries(
      table
        .getAllFlatColumns()
        .map((column) => [
          column.id,
          useColumnVisibility
            ? column.columnDef.meta?.defaultVisibility
              ? column.columnDef.meta.defaultVisibility === 'visible'
              : true
            : true,
        ])
    ),
  };

  /** Create a clean defaultState.
   *
   * This logic deals with desyncs and localStorage conflicts.
   *
   * We have a global DEFAULT_TABLE_SETTINGS constant which serves as a baseline. We can then override those defaults
   * with our initialSettings above. We separate these defaults for flexibility. 90% of the time the DEFAULT_TABLE_SETTINGS
   * work, but the other 10% we want to be able to change the defaults easily.
   *
   * Additionally, we want to apply the most recently used settings sitting in localStorage. Those settings will
   * override both DEFAULT_TABLE_SETTINGS and initialSettings, but must be sanitized first to account for any settings
   * that have been added or removed from the table since the last time localStorage was accessed. (I.e. if you store
   * settings in localStorage for the "foo" column, then push out an update to the site removing the "foo" column from
   * the table, the next time the page loads, we need to remove any settings for the "foo" column from localStorage.)
   */
  let defaultState = getDefaultSettingsForTable(table, initialSettings);
  if (useLocalStorageForTableState) {
    const sanitizedLocalSettings = sanitizeLocalSettings(table, localSettings);
    defaultState = overrideSettings(defaultState, sanitizedLocalSettings);
  }

  // Set up a controlled table state, rather than letting TanStack Table do it automatically.
  // This is necessary to make localStorage the source of truth for the table's state.
  const [{ tableState, localSettingsBehind }, dispatch] = useTableSettingsReducer(defaultState);

  table.setOptions((prev) => {
    return {
      ...prev,
      state: tableState,
      initialState: defaultState,
      // We must manually update tableState when TanStack Table would normally do so automatically:
      onStateChange: (newState) => {
        dispatch({ type: 'UPDATE', newTableState: typeof newState === 'function' ? newState(tableState) : newState });
      },
    };
  });

  // Set the API query parameters based on the tableState
  useEffect(() => {
    setQueryKeys([tableState.pagination, tableState.sorting, tableState.columnFilters]);

    //TODO: when using backend logic mode, require sortKey if enableSorting is set to true
    //TODO: when using backend logic mode, require filterKey if enableFiltering is set to true

    const sortById = tableState.sorting[0]?.id;
    const sortBy = sortById ? table.getColumn(sortById)?.columnDef.meta?.sortKey || null : null;

    const params = {
      page: tableState.pagination.pageIndex + 1 || 1,
      limit: tableState.pagination.pageSize || null,
      sortBy,
      ...(tableState.columnFilters.length > 0
        ? {
            filter: Object.fromEntries(
              tableState.columnFilters
                .filter((filter) => table.getColumn(filter.id)?.columnDef.meta?.filterKey !== undefined)
                .map((filter) => [
                  table.getColumn(filter.id)?.columnDef.meta?.filterKey,
                  (filter.value as string[]).join('|'),
                ])
            ),
          }
        : {}),
    };
    setQueryParams('?' + stringify(params, { skipNulls: true, allowDots: true }));
  }, [setQueryKeys, setQueryParams, tableState.pagination, tableState.sorting, tableState.columnFilters]);

  // Keep localStorage in sync with new tableState changes
  useEffect(() => {
    if (localSettingsBehind) {
      dispatch({ type: 'SYNC_LOCAL_SETTINGS' });

      if (useLocalStorageForTableState) {
        updateLocalSettings('', tableState);
      }
    }
  }, [localSettingsBehind, tableState, dispatch, updateLocalSettings, useLocalStorageForTableState]);

  /** If localStorage changes from some other place on the page, update the tableState accordingly.
   *
   * This allows for other places in the site to apply filters/sorting/etc. to any given table that uses localStorage.
   *
   * For example, in the original FlyBase implementation of these interactive tables, there was a section on report pages
   * with several buttons that would show pre-selected filters on tables further down the page.
   *
   * In FlyBase's case, those buttons were not written with React, so it was necessary to utilize localStorage to make
   * the change. In the Alliance's case, doing it this way removes the need for using Context.
   */
  useEffect(() => {
    if (
      useLocalStorageForTableState &&
      !localSettingsBehind &&
      JSON.stringify(localSettings) !== JSON.stringify(tableState)
    ) {
      dispatch({ type: 'LOCAL_SETTINGS_UPDATED', newTableState: localSettings });
    }
  }, [useLocalStorageForTableState, localSettingsBehind, localSettings, tableState, dispatch]);

  return { table, query, queryParams, useFrontendLogic };
};

export default useAllianceTable;
