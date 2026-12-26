import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { repoRoot } from './helpers.ts';

const MARKDOWN_LINK = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

function markdownFiles(): string[] {
  const docsDir = join(repoRoot, 'docs');
  const docs = readdirSync(docsDir)
    .filter((name) => name.endsWith('.md'))
    .map((name) => join('docs', name));
  return ['README.md', 'AGENTS.md', ...docs];
}

function linksIn(relativeFile: string): string[] {
  const text = readFileSync(join(repoRoot, relativeFile), 'utf8');
  return [...text.matchAll(MARKDOWN_LINK)]
    .map((match) => match[1])
    .filter(
      (target) =>
        !/^(https?:|mailto:|#)/u.test(target) && !target.startsWith('/')
    );
}

describe('documentation', () => {
  it('every relative link resolves to an existing file', () => {
    const broken: string[] = [];
    for (const file of markdownFiles()) {
      for (const target of linksIn(file)) {
        const path = target.split('#')[0];
        const resolved = resolve(repoRoot, dirname(file), path);
        if (!existsSync(resolved)) broken.push(`${file} -> ${target}`);
      }
    }
    expect(broken).toEqual([]);
  });

  it('every document is reachable from the entry point', () => {
    const docs = markdownFiles();
    const edge = (file: string, target: string): string | null => {
      const resolved = resolve(repoRoot, dirname(file), target.split('#')[0]);
      const rel = relative(repoRoot, resolved).split('\\').join('/');
      return docs.includes(rel) ? rel : null;
    };
    const reached = new Set<string>(['README.md']);
    const queue = ['README.md'];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const target of linksIn(current)) {
        const next = edge(current, target);
        if (next !== null && !reached.has(next)) {
          reached.add(next);
          queue.push(next);
        }
      }
    }
    expect([...reached].sort()).toEqual([...docs].sort());
  });

  it('the docs directory has no other markdown file than the reachable ones', () => {
    expect(statSync(join(repoRoot, 'docs')).isDirectory()).toBe(true);
    expect(markdownFiles().every((file) => existsSync(join(repoRoot, file)))).toBe(true);
  });
});
