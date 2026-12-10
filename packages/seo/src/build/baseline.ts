import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { AstroIntegrationLogger } from 'astro';
import { z } from 'astro/zod';
import { pathInsideRoot } from './paths';

/** Baseline mode: problems already listed in the baseline file are "known" and never fail the build. */
export interface BaselineOptions {
  /** Relative to the project root. */
  path: string;
  /** True with `SEO_BASELINE=update`: write the current problems instead of comparing against them. */
  update: boolean;
}

export interface Baseline {
  /** Records a problem; true when it is new (not in the baseline), so it should be reported and may fail the build. */
  isNew(key: string): boolean;
  /** Logs the known/fixed summary, or writes the file in update mode. Returns true when failures must be ignored. */
  finish(): Promise<boolean>;
}

const VERSION = 1;
const UPDATE_COMMAND = 'SEO_BASELINE=update astro build';
const fileSchema = z.object({ version: z.literal(VERSION), issues: z.array(z.string()) });

/** Stable id of one problem: `<rule>|<page>|<detail>`. Never include messages with counts in it. */
export function problemKey(rule: string, page: string, detail = ''): string {
  return `${rule}|${page}|${detail}`;
}

/** Numbers repeats (`key#2`, `key#3`) so a second identical problem on a page is still new; the first keeps the plain key. */
export function numberRepeats(keys: readonly string[]): string[] {
  const counts = new Map<string, number>();
  return keys.map((key) => {
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    return n === 1 ? key : `${key}#${n}`;
  });
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The baseline's keys; undefined when the file does not exist. A file that is not a valid baseline is an error. */
async function load(file: string, label: string): Promise<Set<string> | undefined> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new Error(`[astrosuite-seo] Could not read the baseline file ${label}: ${(error as Error).message}`);
  }
  const invalid = (reason: string) =>
    new Error(`[astrosuite-seo] ${label} is not a valid baseline file (${reason}). Recreate it with: ${UPDATE_COMMAND}`);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw invalid(`not JSON: ${(error as Error).message}`);
  }
  const parsed = fileSchema.safeParse(data);
  if (!parsed.success) throw invalid(`expected { "version": ${VERSION}, "issues": [strings] }`);
  return new Set(parsed.data.issues);
}

async function write(file: string, keys: ReadonlySet<string>): Promise<void> {
  const issues = [...keys].sort();
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify({ version: VERSION, issues }, null, 2)}\n`);
}

const OFF: Baseline = { isNew: () => true, finish: async () => false };

/** Opens the baseline for one build. `false` turns baseline mode off: every problem is new. */
export async function openBaseline(
  options: BaselineOptions | false,
  root: string,
  logger: AstroIntegrationLogger,
): Promise<Baseline> {
  if (options === false) return OFF;
  const label = options.path;
  const file = await pathInsideRoot(root, label, () => new Error(`[astrosuite-seo] Baseline file ${label} is outside the project root.`));
  const seen = new Set<string>();

  if (options.update) {
    return {
      isNew: (key) => (seen.add(key), true),
      finish: async () => {
        await write(file, seen);
        logger.info(`Wrote ${plural(seen.size, 'issue')} to ${label}.`);
        return true;
      },
    };
  }

  const known = await load(file, label);
  if (!known) {
    logger.warn(`[astrosuite-seo] Baseline file ${label} not found, so every problem counts as new. Create it with: ${UPDATE_COMMAND}`);
    return OFF;
  }
  return {
    isNew: (key) => (seen.add(key), !known.has(key)),
    finish: async () => {
      const matched = [...seen].filter((key) => known.has(key)).length;
      const fixed = [...known].filter((key) => !seen.has(key)).length;
      if (matched) logger.info(`${plural(matched, 'known issue')} from ${label}`);
      if (fixed) logger.info(`${plural(fixed, 'baseline issue')} fixed; update the baseline to lock ${fixed === 1 ? 'it' : 'them'} in`);
      return false;
    },
  };
}
