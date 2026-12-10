import { describe, it, expect, afterEach } from 'vitest';
import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import { getDefaultConfig, getBlocksAlias, getConfig } from './config.js';

describe('getBlocksAlias', () => {
  it('defaults to @/blocks when absent', () => {
    const cfg = getDefaultConfig();
    delete (cfg.aliases as { blocks?: string }).blocks;
    expect(getBlocksAlias(cfg)).toBe('@/blocks');
  });

  it('uses the configured value when present', () => {
    const cfg = getDefaultConfig();
    cfg.aliases.blocks = '@/features';
    expect(getBlocksAlias(cfg)).toBe('@/features');
  });

  it('includes blocks in the default config', () => {
    expect(getDefaultConfig().aliases.blocks).toBe('@/blocks');
  });
});

describe('getConfig — update defaults (persistent overwrite preference)', () => {
  let dir: string;
  afterEach(async () => { if (dir) await fs.remove(dir); });

  async function writeComponentsJson(extra: object): Promise<string> {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cfg-'));
    await fs.writeJson(path.join(dir, 'components.json'), {
      tailwind: { css: 'src/styles.scss', baseColor: 'slate' },
      aliases: { components: '@/components', utils: '@/components/lib', ui: '@/components/ui' },
      ...extra,
    });
    return dir;
  }

  it('parses update.overwrite: true', async () => {
    const cwd = await writeComponentsJson({ update: { overwrite: true } });
    const cfg = await getConfig(cwd);
    expect(cfg?.update?.overwrite).toBe(true);
  });

  it('tolerates an absent update block', async () => {
    const cwd = await writeComponentsJson({});
    const cfg = await getConfig(cwd);
    expect(cfg).not.toBeNull();
    expect(cfg?.update).toBeUndefined();
  });

  it('rejects a malformed update block (non-boolean overwrite)', async () => {
    const cwd = await writeComponentsJson({ update: { overwrite: 'yes' } });
    await expect(getConfig(cwd)).rejects.toThrow(/update.overwrite must be true or false/);
  });
});

describe('getConfig — a components.json that exists but cannot be used', () => {
  let dir: string;
  afterEach(async () => { if (dir) await fs.remove(dir); });

  const valid = {
    tailwind: { css: 'src/styles.scss', baseColor: 'slate' },
    aliases: { components: '@/components', utils: '@/components/lib', ui: '@/components/ui' },
  };

  async function projectWith(text: string | null): Promise<string> {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cfg-'));
    if (text !== null) await fs.writeFile(path.join(dir, 'components.json'), text);
    return dir;
  }

  it('is null only when there is no file at all', async () => {
    expect(await getConfig(await projectWith(null))).toBeNull();
  });

  it('names the JSON problem instead of saying the file is missing', async () => {
    const cwd = await projectWith(`${JSON.stringify(valid).slice(0, -1)},}`);
    await expect(getConfig(cwd)).rejects.toThrow(/components\.json is not valid JSON/);
  });

  it.each([
    ['an invalid prefix', { ...valid, prefix: 'Acme_UI' }, /prefix is not a valid selector prefix/],
    ['a missing alias', { ...valid, aliases: { components: '@/c', utils: '@/u' } }, /aliases\.ui must be a string/],
    ['no tailwind block', { aliases: valid.aliases }, /tailwind must be an object/],
    ['a non-boolean tests.include', { ...valid, tests: { include: 'yes' } }, /tests\.include must be true or false/],
  ])('names the offending key for %s', async (...[, config, message]: [string, object, RegExp]) => {
    const cwd = await projectWith(JSON.stringify(config));
    await expect(getConfig(cwd)).rejects.toThrow(message);
  });
});
