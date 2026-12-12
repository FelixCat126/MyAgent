/** Host-neutral file metadata. Binary reads and writes are host operations. */
export interface FileInfo {
  name: string;
  path: string;
  type: string;
  size: number;
  preview?: string;
}

export interface PackEngineOutput {
  output: unknown;
  checkpoint?: unknown;
  warnings?: string[];
}
