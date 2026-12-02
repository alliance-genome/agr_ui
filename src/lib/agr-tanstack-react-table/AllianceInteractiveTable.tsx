import { type ReactNode, useCallback, useState, Fragment } from 'react';

import type { Cell, ColumnDef, RowData } from '@tanstack/react-table';
import type { DefinedInitialDataOptions } from '@tanstack/react-query';

import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  type DragEndEvent,
  useSensor,
  useSensors,
  PointerSensor,
} from '@dnd-kit/core';
import { restrictToHorizontalAxis } from '@dnd-kit/modifiers';
import { arrayMove, SortableContext, horizontalListSortingStrategy } from '@dnd-kit/sortable';

import classNames from 'classnames';

import NoData from '../../components/noData';
import DownloadButton from '../../components/dataTable/downloadButton';
import { DOWNLOAD_BUTTON_THRESHOLD } from '../../constants';

import {
  PageSelector,
  PaginationCountAndDropdown,
  TableCell,
  TableHeader,
  TableSortableContext,
  DropdownButton,
} from '@agr-tanstack-react-table/components';
import { useAllianceTable } from '@agr-tanstack-react-table/hooks';
import { getDisplayName } from '@agr-tanstack-react-table/helpers';
import { CaretLeftIcon, CaretRightIcon } from '@agr-tanstack-react-table/icons';
import type { ChildRowEnabledRow } from '@agr-tanstack-react-table/types';
import './allianceInteractiveTable.scss';

export type InteractiveTableQueryProps = {
  baseUrl: string;
  config?: Partial<DefinedInitialDataOptions<unknown, Error, unknown, readonly unknown[]>>;
  fetchOptions?: Partial<{
    type: string;
    signal: string;
    data: { [key: string]: unknown };
  }>;
  fetchTimeout?: number;
};

export type InteractiveTableProps<DataType> = {
  id: string;
  columns: ColumnDef<DataType, unknown>[];
  data: DataType[];
  totalText?: string;
  noDataMessage?: string;
  fullWidth?: boolean;
  sortable?: boolean;
  useColumnLines?: boolean;
  useHiddenColumnText?: boolean;
  useHorizontalScrollArrows?: boolean;
  useResetButton?: boolean;
  useColumnVisibility?: boolean;
  useLocalStorageForTableState?: boolean;
  useHeaderSorting?: boolean;
  ExpandedRowComponent?: ({ rowData }: { rowData: DataType }) => ReactNode;
  download?: {
    url?: string;
    method?: string;
    body?: unknown;
  };
  query?: InteractiveTableQueryProps;
};

const AllianceInteractiveTable = <TData extends RowData>(props: InteractiveTableProps<TData>): ReactNode => {
  const {
    id,
    fullWidth = false,
    useColumnLines = false,
    useHiddenColumnText = false,
    useResetButton = false,
    useHorizontalScrollArrows = false,
    useHeaderSorting = false,
    useColumnVisibility = false,
    ExpandedRowComponent,
    download,
    noDataMessage = 'No data available',
    data,
  } = props;

  const { table, query, queryParams, useFrontendLogic } = useAllianceTable(props);
  const [horizontalScrollEnabled, setHorizontalScrollEnabled] = useState(false);
  const [tableContainerElement, setTableContainerElement] = useState<HTMLDivElement | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, {}),
    useSensor(TouchSensor, {}),
    useSensor(KeyboardSensor, {}),
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 0.5,
      },
    })
  );

  const tableWrapperRef = useCallback((container: HTMLDivElement) => {
    if (!container) return;

    const observer = new ResizeObserver(() => {
      setHorizontalScrollEnabled(container.scrollWidth !== container.clientWidth);
    });

    observer.observe(container);
    setTableContainerElement(container);

    let showLeftShadow = false;
    let showRightShadow = false;

    const onScroll = () => {
      showLeftShadow = container.scrollLeft !== 0;
      showRightShadow = container.scrollLeft !== container.scrollWidth - container.clientWidth;

      container.className = classNames('table-wrapper', {
        'show-left-shadow': showLeftShadow,
        'show-right-shadow': showRightShadow,
      });
    };

    onScroll();
    container.addEventListener('scroll', onScroll);
  }, []);

  if (JSON.stringify(table.getState()) === '{}') return null;

  if (
    !useFrontendLogic &&
    !query.isFetching &&
    table.getState().columnFilters.length === 0 &&
    table.getCoreRowModel().rows.length === 0
  ) {
    return <NoData>{noDataMessage}</NoData>;
  }

  if (useFrontendLogic && data.length == 0) {
    return <NoData>{noDataMessage}</NoData>;
  }

  const onHorizontalScroll = (direction: 'left' | 'right') => {
    if (!tableContainerElement) return;

    const totalWidth = tableContainerElement.clientWidth;
    const scrollLimit = tableContainerElement.scrollWidth - totalWidth;
    const currentScrollPosition = tableContainerElement!.scrollLeft;

    if (direction === 'left') {
      tableContainerElement.scrollLeft = Math.max(0, currentScrollPosition - totalWidth);
    } else {
      tableContainerElement.scrollLeft = Math.min(scrollLimit, currentScrollPosition + totalWidth);
    }
  };

  // reorder columns after drag & drop
  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (active && over && active.id !== over.id) {
      table.setColumnOrder((columnOrder) => {
        const oldIndex = columnOrder.indexOf(active.id as string);
        const newIndex = columnOrder.indexOf(over.id as string);
        return arrayMove(columnOrder, oldIndex, newIndex); //this is just a splice util
      });
    }
  };

  const sortableColumns = table.getAllLeafColumns().filter((column) => column.getCanSort());
  const showUpperToolbar = sortableColumns.length > 0 || useResetButton || useColumnVisibility || useHiddenColumnText;
  const downloadDisabled = table.getRowCount() > DOWNLOAD_BUTTON_THRESHOLD;

  return (
    <DndContext
      collisionDetection={closestCenter}
      modifiers={[restrictToHorizontalAxis]}
      onDragEnd={handleDragEnd}
      sensors={sensors}
    >
      <div className={classNames('interactive-table', { 'full-width': fullWidth })}>
        {horizontalScrollEnabled && useHorizontalScrollArrows && (
          <div className="horizontal-scroll-arrows">
            <button className="scroll-left" onClick={() => onHorizontalScroll('left')}>
              <CaretLeftIcon />
            </button>
            <button className="scroll-right" onClick={() => onHorizontalScroll('right')}>
              <CaretRightIcon />
            </button>
          </div>
        )}
        {showUpperToolbar && (
          <div className="main-toolbar">
            <section className="left-side">
              {useResetButton && (
                <button className="reset-button" onClick={() => table.reset()}>
                  Reset
                </button>
              )}
              {useColumnVisibility && (
                <DropdownButton text="Show/Hide Columns">
                  <ul className="show-hide-list">
                    {table.getAllColumns().map((column) => (
                      <li key={column.id}>
                        <label className="parent-column">
                          <input
                            type="checkbox"
                            checked={
                              column.columns.length > 0
                                ? column.columns.map((subColumn) => subColumn.getIsVisible()).reduce((a, b) => a || b)
                                : column.getIsVisible()
                            }
                            onChange={(e) => {
                              const checked = e.target.checked;
                              table.setColumnVisibility((old) => ({
                                ...old,
                                ...(column.columns.length > 0
                                  ? Object.fromEntries(column.columns.map((column) => [column.id, checked]))
                                  : { [column.id]: checked }),
                              }));
                            }}
                          />
                          {getDisplayName(column)}
                        </label>
                        <ul className="child-columns">
                          {column.columns.map((subColumn) => (
                            <li key={subColumn.id}>
                              <label>
                                <input
                                  type="checkbox"
                                  checked={subColumn.getIsVisible()}
                                  onChange={() => subColumn.toggleVisibility()}
                                />
                                {getDisplayName(subColumn)}
                              </label>
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                </DropdownButton>
              )}
              {useHiddenColumnText &&
                table.getAllLeafColumns().length !==
                  table.getAllLeafColumns().filter((c) => c.getIsVisible()).length && (
                  <span className="hidden-columns">
                    Hidden columns:{' '}
                    {table
                      .getAllLeafColumns()
                      .filter((column) => !column.getIsVisible())
                      .map((column) => getDisplayName(column))
                      .join(', ')}
                  </span>
                )}
            </section>
            <section className="right-side">
              {!useHeaderSorting && sortableColumns.length > 0 && (
                <section className="sort-dropdown">
                  <label htmlFor={`${id}-sort-dropdown`}>Sort by</label>
                  <select
                    id={`${id}-sort-dropdown`}
                    value={table.getState().sorting[0]?.id || ''}
                    onChange={(e) => {
                      if (e.target.value === '') {
                        table.setSorting(() => [{ id: '', desc: false }]);
                      } else {
                        table.getColumn(e.target.value)?.toggleSorting();
                      }
                    }}
                  >
                    <option value="">Default</option>
                    {sortableColumns.map((column, index) => (
                      <option value={column.id} key={`${id}-sort-option-${column.id}-${index}`}>
                        {getDisplayName(column)}
                      </option>
                    ))}
                  </select>
                </section>
              )}
            </section>
          </div>
        )}
        <div className="table-wrapper" ref={tableWrapperRef}>
          <table className={classNames({ 'full-width': fullWidth })}>
            <thead>
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id} className="group-header">
                  <TableSortableContext table={table}>
                    {headerGroup.headers.map((header) => (
                      <TableHeader
                        header={header}
                        key={header.id}
                        useHeaderSorting={useHeaderSorting}
                        supplementalData={(query.data as any)?.supplementalData}
                      />
                    ))}
                  </TableSortableContext>
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((row) => {
                const getSubRows = (rowToRender: ChildRowEnabledRow<TData>) => {
                  const parentCells = rowToRender.getVisibleCells();

                  if (rowToRender.childRows.length === 0) return [parentCells];
                  const childCells: Cell<TData, unknown>[][] = rowToRender.childRows
                    .map((childRow) => getSubRows(childRow as ChildRowEnabledRow<TData>))
                    .reduce((p, c) => p.concat(c));
                  const combinedCells = [...childCells];
                  combinedCells[0] = parentCells.concat(childCells[0]);
                  return combinedCells.map((subRowCells) =>
                    subRowCells.sort((aCell, bCell) => aCell.column.getIndex() - bCell.column.getIndex())
                  );
                };

                const subRowsOfCells = getSubRows(row as ChildRowEnabledRow<TData>);

                return (
                  <Fragment key={row.id}>
                    {subRowsOfCells.map((subRowCells, rowIndex) => (
                      <tr key={`${row.id}-${rowIndex}`} className={classNames({ 'first-of-group': rowIndex === 0 })}>
                        <SortableContext items={table.getState().columnOrder} strategy={horizontalListSortingStrategy}>
                          {subRowCells.map((cell, cellIndex) => (
                            <Fragment key={`${row.id}-${rowIndex}-${cellIndex}`}>
                              {/*<DragAlongCell cell={cell} key={cell.id} useColumnLines={useColumnLines} />*/}
                              <TableCell cell={cell} key={cell.id} useColumnLines={useColumnLines} />
                            </Fragment>
                          ))}
                        </SortableContext>
                      </tr>
                    ))}
                    {ExpandedRowComponent && row.getIsExpanded() && (
                      <tr>
                        <td colSpan={row.getAllCells().length}>
                          <ExpandedRowComponent rowData={row.original} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}

              {table.getRowCount() === 0 && (
                <tr>
                  <td colSpan={table.getAllLeafColumns().length} style={{ textAlign: 'center' }}>
                    <span>No records match query. Try removing filters.</span>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <section className="bottom-toolbar">
          <PaginationCountAndDropdown table={table} />
          <PageSelector table={table} />
        </section>
        {download?.url && (
          <DownloadButton
            downloadUrl={download.url + queryParams}
            disabled={downloadDisabled}
            method={download.method}
            body={download.body}
          />
        )}
      </div>
    </DndContext>
  );
};

export default AllianceInteractiveTable;
