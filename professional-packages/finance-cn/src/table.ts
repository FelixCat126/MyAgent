/**
 * Host-neutral copy of the table preview contract consumed by the finance engine.
 * The host reads XLSX/CSV and supplies these plain JSON values; this package never
 * opens a path or invokes an application IPC channel.
 */
export type TableCell = {
  address: string;
  value: string | number | boolean | null;
  formula?: string;
};

export type TablePreview = {
  sheet: string;
  range: string;
  /** Excel column letters in the same order as every row's cells. */
  columns: string[];
  rows: TableCell[][];
  totalRows: number;
  truncated: boolean;
  warnings: string[];
};
