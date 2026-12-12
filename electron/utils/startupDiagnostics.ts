export interface StartupHealthSnapshot {
  appVersion: string;
  platform: string;
  arch: string;
  nodeVersion: string;
  rssMb: number;
  heapUsedMb: number;
  bundledPackCount: number;
  uptimeSeconds: number;
  healthy: boolean;
}

export function buildStartupHealthSnapshot(params: {
  appVersion: string;
  bundledPackCount: number;
  memoryUsage?: { rss: number; heapUsed: number };
  uptimeSeconds?: number;
}): StartupHealthSnapshot {
  const mem = params.memoryUsage ?? process.memoryUsage();
  const rssMb = Math.round((mem.rss / (1024 * 1024)) * 10) / 10;
  const heapUsedMb = Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10;
  const uptimeSeconds = Math.round((params.uptimeSeconds ?? process.uptime()) * 10) / 10;
  return {
    appVersion: params.appVersion,
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version,
    rssMb,
    heapUsedMb,
    bundledPackCount: params.bundledPackCount,
    uptimeSeconds,
    healthy: Boolean(params.appVersion) && params.bundledPackCount >= 1 && rssMb < 4096,
  };
}
