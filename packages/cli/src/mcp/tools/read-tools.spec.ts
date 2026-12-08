import { describe, it, expect, vi, beforeEach } from 'vitest';
import { registerReadTools } from './read-tools.js';
import type { ToolHost } from '../serialize.js';
import type { ToolResult } from './result.js';
import { getConfig } from '../../utils/config.js';
import { fetchAndTransform } from '../../core/fetch.js';
import { registry, getComponentNames } from '../../registry/index.js';

vi.mock('../../core/fetch.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../core/fetch.js')>(),
  fetchAndTransform: vi.fn(async () => 'SOURCE'),
}));
vi.mock('../../utils/config.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../utils/config.js')>(),
  getConfig: vi.fn(),
}));
vi.mock('./options.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('./options.js')>(),
  resolveSource: vi.fn(async () => ({ branch: 'master' })),
}));

type ToolHandler = (args: Record<string, unknown>) => Promise<ToolResult>;
const handlers = new Map<string, ToolHandler>();
const host = {
  registerTool: (...[name, , handler]: [string, unknown, ToolHandler]) => {
    handlers.set(name, handler);
  },
} as unknown as ToolHost;

describe('get_component_source', () => {
  beforeEach(() => {
    handlers.clear();
    registerReadTools(host, '/proj');
    vi.mocked(getConfig).mockResolvedValue(null);
  });

  it('reads a block from the blocks sources, not the ui ones', async () => {
    const block = getComponentNames().find(n => registry[n].type === 'block')!;
    const res = await handlers.get('get_component_source')!({ name: block });
    expect(res.isError).toBeFalsy();
    expect(vi.mocked(fetchAndTransform).mock.calls.map(c => c[4])).toEqual(registry[block].files.map(() => 'block'));
  });
});

describe('read tools with a components.json the CLI cannot use', () => {
  beforeEach(() => {
    handlers.clear();
    registerReadTools(host, '/proj');
    vi.mocked(getConfig).mockRejectedValue(new Error('components.json is not valid JSON: trailing comma'));
  });

  it('still lists components: discovery needs the registry, not the project config', async () => {
    const res = await handlers.get('list_components')!({});
    expect((JSON.parse(res.content[0].text) as unknown[]).length).toBeGreaterThan(100);
  });

  it('says what is wrong with the config when the tool acts on the project', async () => {
    const res = await handlers.get('get_project_status')!({});
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain('components.json is not valid JSON');
  });
});
