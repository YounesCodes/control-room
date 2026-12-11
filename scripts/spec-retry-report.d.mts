export function reportPassedRetry(
  attempt: { specs: string[]; exitCode: number; retries: number; maxRetries: number },
  options?: { cwd?: string; summaryPath?: string; write?: (line: string) => void },
): string[];
