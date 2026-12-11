import { Worker } from 'node:worker_threads';

/** Total time one redirect pattern may spend matching every old URL before it is skipped. */
export const MATCH_BUDGET_MS = 250;

/** A compiled redirect source and where it came from, for warnings. */
export interface RedirectRule {
  pattern: RegExp;
  source: string;
  file: string;
}

/**
 * Runs in the worker: tests each pattern against every input (an input matches when any of its strings does) and
 * posts the matching input indexes, one message per pattern. Plain JS as a string, so it runs the same whether the
 * package is loaded from .ts source by Vite or from anywhere else: a worker file could not be loaded as .ts there.
 */
const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const { patterns, inputs } = workerData;
for (const pattern of patterns) {
  const matched = [];
  inputs.forEach((forms, index) => {
    if (forms.some((form) => pattern.test(form))) matched.push(index);
  });
  parentPort.postMessage(matched);
}
`;

type Warn = (message: string) => void;

/**
 * Matches `patterns` in one worker, reporting each pattern's matches through `onResult`. Resolves with how many
 * patterns finished: fewer than all when one ran past `budgetMs`, in which case the worker is stopped.
 */
function runBatch(patterns: RegExp[], inputs: string[][], budgetMs: number, onResult: (matched: number[]) => void): Promise<number> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_SOURCE, { eval: true, workerData: { patterns, inputs } });
    let done = 0;
    let timer: NodeJS.Timeout | undefined;
    const stop = (): void => {
      clearTimeout(timer);
      void worker.terminate();
      resolve(done);
    };
    const arm = (): void => {
      clearTimeout(timer);
      timer = setTimeout(stop, budgetMs);
    };
    worker.on('online', arm);
    worker.on('message', (matched: number[]) => {
      onResult(matched);
      if (++done === patterns.length) stop();
      else arm();
    });
    worker.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    worker.on('exit', stop);
  });
}

/**
 * The indexes of the inputs that any rule matches. Matching runs in a worker thread with a time budget per rule, so
 * a pattern that backtracks badly is skipped with a warning instead of hanging the build.
 */
export async function matchRules(rules: readonly RedirectRule[], inputs: string[][], warn: Warn, budgetMs = MATCH_BUDGET_MS): Promise<Set<number>> {
  const matched = new Set<number>();
  if (!rules.length || !inputs.length) return matched;
  for (let from = 0; from < rules.length; ) {
    const patterns = rules.slice(from).map((r) => r.pattern);
    from += await runBatch(patterns, inputs, budgetMs, (indexes) => indexes.forEach((i) => matched.add(i)));
    const slow = rules[from];
    if (!slow) break;
    warn(`[astrosuite-seo] The redirect source "${slow.source}" in ${slow.file} took too long to match and was skipped, so it covers no old URL.`);
    from++;
  }
  return matched;
}
