/** Plain host table contract. This package never opens a workbook itself. */
export interface TableCell {
  address: string;
  value: string | number | boolean | null;
  formula?: string;
}

export interface TablePreview {
  sheet: string;
  range: string;
  columns: string[];
  rows: TableCell[][];
  totalRows: number;
  truncated: boolean;
  warnings: string[];
}
