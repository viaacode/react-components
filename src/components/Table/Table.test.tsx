import { fireEvent, render, screen } from '@testing-library/react';
import { mockColumns, mockData } from './__mocks__/table';
import Table from './Table';
import { defaultSortingIcons } from './Table.const';
import type { TableData, TableProps } from './Table.types';

const renderTable = <T extends TableData>(props: TableProps<T>) => {
	return render(<Table {...props} />);
};

describe('<Table />', () => {
	it('Should be able to render without any items', () => {
		renderTable({
			options: {
				columns: mockColumns,
				data: [],
			},
		});

		for (const col of mockColumns) {
			const text = col.header as string;

			if (text) {
				expect(screen.getByText(new RegExp(text))).toBeDefined();
			}
		}
	});

	it('Should be able to render with items', () => {
		renderTable({
			options: {
				columns: mockColumns,
				data: mockData,
			},
		});

		for (const row of mockData) {
			const { name, id } = row;

			if (id !== undefined) {
				expect(screen.getByText(id)).toBeDefined();
			}

			if (name) {
				expect(screen.getByText(name)).toBeDefined();
			}
		}
	});

	it('Should be able to render custom cell content', () => {
		renderTable({
			options: {
				columns: mockColumns,
				data: mockData,
			},
		});

		for (const row of mockData) {
			const { created_at } = row;

			if (created_at) {
				expect(screen.getByText(new Date(created_at).toLocaleDateString())).toBeDefined();
			}
		}
	});

	it('Should render sorting icons by default', () => {
		renderTable({
			options: {
				columns: mockColumns,
				data: [],
			},
		});

		const filterableCols = mockColumns.filter((col) => col.enableSorting !== false && col.header);

		expect(screen.getAllByText(new RegExp(defaultSortingIcons.default as string)).length).toEqual(
			filterableCols.length
		);
	});

	it('Should communicate sorting actions through onSortChange', () => {
		const onSortChange = jest.fn();

		renderTable({
			options: {
				columns: mockColumns,
				data: mockData,
			},
			onSortChange,
		});

		// Initial output
		expect(onSortChange).toHaveBeenCalledTimes(1);

		const filterableCol = mockColumns.find(
			({ header, enableSorting }) => enableSorting !== false && header
		);

		if (filterableCol) {
			const header = screen.getByText(new RegExp(filterableCol.header as string));

			fireEvent.click(header);

			expect(onSortChange).toHaveBeenCalledTimes(2);
		} else {
			expect(false).toEqual(true);
		}
	});

	it('Should start from and communicate the initial sorting state', () => {
		const onSortChange = jest.fn();

		renderTable({
			options: {
				columns: mockColumns,
				data: mockData,
				initialState: {
					sorting: [{ id: 'created_at', desc: true }],
				},
			},
			onSortChange,
		});

		expect(onSortChange).toHaveBeenCalledTimes(1);
		expect(onSortChange.mock.calls[0]).toEqual(['created_at', 'desc']);

		fireEvent.click(screen.getByText(/Created at/));

		expect(onSortChange.mock.calls[1]).toEqual(['created_at', 'asc']);
	});

	it('Should follow the sorting of the consumer when it changes', () => {
		const onSortChange = jest.fn();
		const getProps = (desc: boolean, onSort: typeof onSortChange): TableProps<TableData> => ({
			options: {
				columns: mockColumns as TableProps<TableData>['options']['columns'],
				data: mockData,
				initialState: { sorting: [{ id: 'created_at', desc }] },
			},
			sortingIcons: { asc: 'arrow-up', desc: 'arrow-down', default: '' },
			onSortChange: onSort,
		});

		const { rerender } = render(<Table {...getProps(true, onSortChange)} />);
		expect(screen.getByText(/arrow-down/)).toBeInTheDocument();

		// eg: the back button of the browser, for a consumer that creates a new onSortChange when the sort order changes
		const newOnSortChange = jest.fn();
		rerender(<Table {...getProps(false, newOnSortChange)} />);

		expect(screen.getByText(/arrow-up/)).toBeInTheDocument();
		expect(screen.queryByText(/arrow-down/)).not.toBeInTheDocument();
		// The old sorting would undo the change of the consumer
		expect(newOnSortChange.mock.calls).toEqual([['created_at', 'asc']]);
	});

	it('Should keep the sorting of the user when the consumer passes the same sorting again', () => {
		const onSortChange = jest.fn();
		const getProps = (): TableProps<TableData> => ({
			options: {
				columns: mockColumns as TableProps<TableData>['options']['columns'],
				data: mockData,
				initialState: { sorting: [{ id: 'created_at', desc: true }] },
			},
			onSortChange,
		});

		const { rerender } = render(<Table {...getProps()} />);
		fireEvent.click(screen.getByText(/Created at/));
		rerender(<Table {...getProps()} />);

		expect(onSortChange.mock.calls).toEqual([
			['created_at', 'desc'],
			['created_at', 'asc'],
		]);
	});

	it('Should keep track of and communicate sorting state', () => {
		const onSortChange = jest.fn();

		renderTable({
			options: {
				columns: mockColumns,
				data: mockData,
			},
			onSortChange,
		});

		const filterableCol = mockColumns.find(
			({ header, enableSorting }) => enableSorting !== false && header
		);

		if (filterableCol) {
			const text = filterableCol.header as string;
			const header = screen.getByText(new RegExp(text));

			fireEvent.click(header); // 1 ASC
			fireEvent.click(header); // 2 DESC
			fireEvent.click(header); // 3 NONE

			expect(onSortChange.mock.calls[0]).toEqual([undefined, undefined]);
			expect(onSortChange.mock.calls[1]).toEqual([text.toLowerCase(), 'asc']);
			expect(onSortChange.mock.calls[2]).toEqual([text.toLowerCase(), 'desc']);
			expect(onSortChange.mock.calls[3]).toEqual([undefined, undefined]);
		} else {
			expect(false).toEqual(true);
		}
	});

	it('Should communicate clicks on rows through onRowClick', () => {
		const onRowClick = jest.fn();

		renderTable({
			options: {
				columns: mockColumns,
				data: mockData,
			},
			onRowClick,
		});

		const header = screen.getByText(new RegExp(mockData[0].name));
		fireEvent.click(header);

		expect(onRowClick).toHaveBeenCalledTimes(1);
	});

	it('Should be able to set props on table elements', () => {
		const headerClass = 'header-class';
		const colClass = 'col-class';
		const rowClass = 'row-class';
		const cellClass = 'cell-class';
		const headerStyle = { padding: 0 };
		renderTable({
			options: {
				columns: mockColumns,
				data: mockData,
			},
			getHeaderProps: () => ({ className: headerClass, style: headerStyle }),
			getColumnProps: () => ({ className: colClass }),
			getRowProps: () => ({ className: rowClass }),
			getCellProps: () => ({ className: cellClass }),
		});

		const header = screen.getByText(mockColumns[0].header as string);
		const cell = screen.getByText(mockData[0].name);
		const row = cell.parentElement;

		expect(header).toHaveClass(headerClass, colClass);
		expect(header).toHaveStyle(headerStyle);
		expect(cell).toHaveClass(cellClass, colClass);
		expect(row).toHaveClass(rowClass);
	});
});
