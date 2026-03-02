import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdir, rm, writeFile, lstat, symlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { removeCommand } from '../src/remove.ts';
import * as agentsModule from '../src/agents.ts';

// Mock detectInstalledAgents
vi.mock('../src/agents.ts', async () => {
  const actual = await vi.importActual('../src/agents.ts');
  return {
    ...actual,
    detectInstalledAgents: vi.fn(),
  };
});

describe('removeCommand canonical protection', () => {
  let tempDir: string;
  let oldCwd: string;

  beforeEach(async () => {
    tempDir = await resolve(join(tmpdir(), 'skills-remove-test-' + Date.now()));
    await mkdir(tempDir, { recursive: true });
    oldCwd = process.cwd();
    process.chdir(tempDir);

    // Mock/Setup agent directories
    // We need to simulate the structure that getInstallPath and getCanonicalPath expect
    // Default skills dir is .agents/skills
    await mkdir(join(tempDir, '.agents/skills'), { recursive: true });

    // Setup agent directory
    // VJSP uses .vjsp/skills
    await mkdir(join(tempDir, '.vjsp/skills'), { recursive: true });
  });

  afterEach(async () => {
    process.chdir(oldCwd);
    await rm(tempDir, { recursive: true, force: true });
  });

  it('should NOT remove canonical storage if other agents still have the skill installed', async () => {
    const skillName = 'test-skill';
    const canonicalPath = join(tempDir, '.agents/skills', skillName);
    const vjspPath = join(tempDir, '.vjsp/skills', skillName);

    // 1. Create canonical storage
    await mkdir(canonicalPath, { recursive: true });
    await writeFile(join(canonicalPath, 'SKILL.md'), '# Test');

    // 2. Install (symlink) to VJSP
    await symlink(canonicalPath, vjspPath, 'junction');

    // Verify setup
    expect((await lstat(vjspPath)).isSymbolicLink() || (await lstat(vjspPath)).isDirectory()).toBe(
      true
    );

    // Mock agents: VJSP is installed
    vi.mocked(agentsModule.detectInstalledAgents).mockResolvedValue(['vjsp']);

    // 3. Remove from VJSP
    // -a vjsp
    await removeCommand([skillName], { agent: ['vjsp'], yes: true });

    // 4. Verify results
    // VJSP path should be gone
    await expect(lstat(vjspPath)).rejects.toThrow();

    // Canonical path SHOULD STILL EXIST because it's the canonical storage
    expect((await lstat(canonicalPath)).isDirectory()).toBe(true);
  });

  it('should remove canonical storage if NO other agents are using it', async () => {
    const skillName = 'test-skill-2';
    const canonicalPath = join(tempDir, '.agents/skills', skillName);
    const vjspPath = join(tempDir, '.vjsp/skills', skillName);

    await mkdir(canonicalPath, { recursive: true });
    await writeFile(join(canonicalPath, 'SKILL.md'), '# Test');
    await symlink(canonicalPath, vjspPath, 'junction');

    // Mock agents: Only VJSP is installed
    vi.mocked(agentsModule.detectInstalledAgents).mockResolvedValue(['vjsp']);

    // Remove from VJSP
    await removeCommand([skillName], { agent: ['vjsp'], yes: true });

    // Both should be gone
    await expect(lstat(vjspPath)).rejects.toThrow();
    await expect(lstat(canonicalPath)).rejects.toThrow();
  });
});
