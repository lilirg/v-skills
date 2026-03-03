#!/usr/bin/env node

import { spawn, spawnSync } from 'child_process';
import { writeFileSync, readFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'fs';
import { basename, join, dirname } from 'path';
import { homedir } from 'os';
import { createHash } from 'crypto';
import { fileURLToPath } from 'url';
import { runAdd, parseAddOptions } from './add.ts';
import { runFind } from './find.ts';
import { runInstallFromLock } from './install.ts';
import { runList } from './list.ts';
import { removeCommand, parseRemoveOptions } from './remove.ts';
import { runSync, parseSyncOptions } from './sync.ts';
import { fetchSkillFolderHash, getGitHubToken } from './skill-lock.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));

function getVersion(): string {
  try {
    const pkgPath = join(__dirname, '..', 'package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
    return pkg.version;
  } catch {
    return '0.0.0';
  }
}

const VERSION = getVersion();

const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
// 256-color grays - visible on both light and dark backgrounds
const DIM = '\x1b[38;5;102m'; // darker gray for secondary text
const TEXT = '\x1b[38;5;145m'; // lighter gray for primary text

const LOGO_LINES = [
  '██╗   ██╗     ██╗███████╗██████╗     ███████╗██╗  ██╗██╗██╗     ██╗     ███████╗',
  '██║   ██║     ██║██╔════╝██╔══██╗    ██╔════╝██║ ██╔╝██║██║     ██║     ██╔════╝',
  '██║   ██║     ██║███████╗██████╔╝    ███████╗█████╔╝ ██║██║     ██║     ███████╗',
  '╚██╗ ██╔╝██   ██║╚════██║██╔═══╝     ╚════██║██╔═██╗ ██║██║     ██║     ╚════██║',
  ' ╚████╔╝ ╚█████╔╝███████╗██║         ███████║██║  ██╗██║███████╗███████╗███████║',
  '  ╚═══╝   ╚════╝ ╚══════╝╚═╝         ╚══════╝╚═╝  ╚═╝╚═╝╚══════╝╚══════╝╚══════╝',
];

// 256-color middle grays - visible on both light and dark backgrounds
const GRAYS = [
  '\x1b[38;5;250m', // lighter gray
  '\x1b[38;5;248m',
  '\x1b[38;5;245m', // mid gray
  '\x1b[38;5;243m',
  '\x1b[38;5;240m',
  '\x1b[38;5;238m', // darker gray
];

// 渐变颜色函数 - 从左到右: #0ec1fe -> #3240df -> #dc2695
function getGradientColor(position: number, total: number): string {
  // 将位置转换为 0-1 的范围
  const t = position / (total - 1);
  
  // 定义三个关键颜色点
  const colors = [
    { r: 14, g: 193, b: 254 },   // #0ec1fe
    { r: 50, g: 64, b: 223 },    // #3240df  
    { r: 220, g: 38, b: 149 }    // #dc2695
  ];
  
  // 根据位置计算插值
  let color: { r: number; g: number; b: number };
  if (t < 0.5) {
    // 从第一个颜色到第二个颜色
    const localT = t * 2;
    const color0 = colors[0]!;
    const color1 = colors[1]!;
    color = {
      r: Math.round(color0.r + (color1.r - color0.r) * localT),
      g: Math.round(color0.g + (color1.g - color0.g) * localT),
      b: Math.round(color0.b + (color1.b - color0.b) * localT)
    };
  } else {
    // 从第二个颜色到第三个颜色
    const localT = (t - 0.5) * 2;
    const color1 = colors[1]!;
    const color2 = colors[2]!;
    color = {
      r: Math.round(color1.r + (color2.r - color1.r) * localT),
      g: Math.round(color1.g + (color2.g - color1.g) * localT),
      b: Math.round(color1.b + (color2.b - color1.b) * localT)
    };
  }
  
  // 返回 ANSI 256 颜色代码
  return `\x1b[38;2;${color.r};${color.g};${color.b}m`;
}

function showLogo(): void {
  console.log();
  LOGO_LINES.forEach((line) => {
    let coloredLine = '';
    for (let i = 0; i < line.length; i++) {
      const color = getGradientColor(i, line.length);
      coloredLine += `${color}${line[i]}`;
    }
    console.log(`${coloredLine}${RESET}`);
  });
}

function showBanner(): void {
  showLogo();
  console.log();
  console.log(`${DIM}开放智能体技能生态系统${RESET}`);
  console.log();
  console.log(
    `  ${DIM}$${RESET} ${TEXT}npx vjsp-skills add ${DIM}<package>${RESET}        ${DIM}添加新技能${RESET}`
  );
  console.log(
    `  ${DIM}$${RESET} ${TEXT}npx vjsp-skills remove${RESET}               ${DIM}移除已安装技能${RESET}`
  );
  console.log(
    `  ${DIM}$${RESET} ${TEXT}npx vjsp-skills list${RESET}                 ${DIM}列出已安装技能${RESET}`
  );
  console.log(
    `  ${DIM}$${RESET} ${TEXT}npx vjsp-skills find ${DIM}[query]${RESET}         ${DIM}搜索技能${RESET}`
  );
  console.log();
  console.log(
    `  ${DIM}$${RESET} ${TEXT}npx vjsp-skills check${RESET}                ${DIM}检查更新${RESET}`
  );
  console.log(
    `  ${DIM}$${RESET} ${TEXT}npx vjsp-skills update${RESET}               ${DIM}更新所有技能${RESET}`
  );
  console.log();
  console.log(
    `  ${DIM}$${RESET} ${TEXT}npx vjsp-skills experimental_install${RESET} ${DIM}从 skills-lock.json 恢复${RESET}`
  );
  console.log(
    `  ${DIM}$${RESET} ${TEXT}npx vjsp-skills init ${DIM}[name]${RESET}          ${DIM}创建新技能${RESET}`
  );
  console.log(
    `  ${DIM}$${RESET} ${TEXT}npx vjsp-skills experimental_sync${RESET}    ${DIM}从 node_modules 同步技能${RESET}`
  );
  console.log();
  console.log(`${DIM}尝试:${RESET} npx vjsp-skills add vercel-labs/agent-skills`);
  console.log();
  console.log(`发现更多技能请访问 ${TEXT}https://skills.sh/${RESET}`);
  console.log();
}

function showHelp(): void {
  console.log(`
${BOLD}用法:${RESET} vjsp-skills <命令> [选项]

${BOLD}技能管理:${RESET}
  add <package>        添加技能包 (别名: a)
                       例如: vercel-labs/agent-skills
                            https://github.com/vercel-labs/agent-skills
  remove [skills]      移除已安装技能
  list, ls             列出已安装技能
  find [query]         交互式搜索技能

${BOLD}更新管理:${RESET}
  check                检查可用的技能更新
  update               更新所有技能到最新版本

${BOLD}项目管理:${RESET}
  experimental_install 从 skills-lock.json 恢复技能
  init [name]          初始化技能 (创建 <name>/SKILL.md 或 ./SKILL.md)
  experimental_sync    从 node_modules 同步技能到智能体目录

${BOLD}添加选项:${RESET}
  -g, --global           全局安装技能 (用户级别) 而不是项目级别
  -a, --agent <agents>   指定要安装到的智能体 (使用 '*' 表示所有智能体)
  -s, --skill <skills>   指定要安装的技能名称 (使用 '*' 表示所有技能)
  -l, --list             列出仓库中的可用技能而不安装
  -y, --yes              跳过确认提示
  --copy                 复制文件而不是符号链接到智能体目录
  --all                  简写为 --skill '*' --agent '*' -y
  --full-depth           即使存在根目录 SKILL.md 也搜索所有子目录

${BOLD}移除选项:${RESET}
  -g, --global           从全局范围移除
  -a, --agent <agents>   从特定智能体移除 (使用 '*' 表示所有智能体)
  -s, --skill <skills>   指定要移除的技能 (使用 '*' 表示所有技能)
  -y, --yes              跳过确认提示
  --all                  简写为 --skill '*' --agent '*' -y
  
${BOLD}实验性同步选项:${RESET}
  -a, --agent <agents>   指定要安装到的智能体 (使用 '*' 表示所有智能体)
  -y, --yes              跳过确认提示

${BOLD}列表选项:${RESET}
  -g, --global           列出全局技能 (默认: 项目)
  -a, --agent <agents>   按特定智能体过滤

${BOLD}选项:${RESET}
  --help, -h        显示此帮助信息
  --version, -v     显示版本号

${BOLD}示例:${RESET}
  ${DIM}$${RESET} vjsp-skills add vercel-labs/agent-skills
  ${DIM}$${RESET} vjsp-skills add vercel-labs/agent-skills -g
  ${DIM}$${RESET} vjsp-skills add vercel-labs/agent-skills --agent vjsp
  ${DIM}$${RESET} vjsp-skills add vercel-labs/agent-skills --skill pr-review commit
  ${DIM}$${RESET} vjsp-skills remove                        ${DIM}# 交互式移除${RESET}
  ${DIM}$${RESET} vjsp-skills remove web-design             ${DIM}# 按名称移除${RESET}
  ${DIM}$${RESET} vjsp-skills list                          ${DIM}# 列出项目技能${RESET}
  ${DIM}$${RESET} vjsp-skills ls -g                         ${DIM}# 列出全局技能${RESET}
  ${DIM}$${RESET} vjsp-skills ls -a vjsp                     ${DIM}# 按智能体过滤${RESET}
  ${DIM}$${RESET} vjsp-skills find                          ${DIM}# 交互式搜索${RESET}
  ${DIM}$${RESET} vjsp-skills find typescript               ${DIM}# 按关键词搜索${RESET}
  ${DIM}$${RESET} vjsp-skills check
  ${DIM}$${RESET} vjsp-skills update
  ${DIM}$${RESET} vjsp-skills experimental_install            ${DIM}# 从 skills-lock.json 恢复${RESET}
  ${DIM}$${RESET} vjsp-skills init my-skill
  ${DIM}$${RESET} vjsp-skills experimental_sync              ${DIM}# 从 node_modules 同步${RESET}
  ${DIM}$${RESET} vjsp-skills experimental_sync -y           ${DIM}# 无提示同步${RESET}

发现更多技能请访问 ${TEXT}https://skills.sh/${RESET}
`);
}

function showRemoveHelp(): void {
  console.log(`
${BOLD}用法:${RESET} vjsp-skills remove [技能...] [选项]

${BOLD}描述:${RESET}
  从智能体中移除已安装的技能。如果未提供技能名称，
  将显示交互式选择菜单。

${BOLD}参数:${RESET}
  skills            可选的技能名称，以空格分隔

${BOLD}选项:${RESET}
  -g, --global       从全局范围 (~/) 移除而不是项目范围
  -a, --agent        从特定智能体移除 (使用 '*' 表示所有智能体)
  -s, --skill        指定要移除的技能 (使用 '*' 表示所有技能)
  -y, --yes          跳过确认提示
  --all              简写为 --skill '*' --agent '*' -y

${BOLD}示例:${RESET}
  ${DIM}$${RESET} vjsp-skills remove                           ${DIM}# 交互式选择${RESET}
  ${DIM}$${RESET} vjsp-skills remove my-skill                   ${DIM}# 移除特定技能${RESET}
  ${DIM}$${RESET} vjsp-skills remove skill1 skill2 -y           ${DIM}# 移除多个技能${RESET}
  ${DIM}$${RESET} vjsp-skills remove --global my-skill          ${DIM}# 从全局范围移除${RESET}
  ${DIM}$${RESET} vjsp-skills rm --agent vjsp my-skill          ${DIM}# 从特定智能体移除${RESET}
  ${DIM}$${RESET} vjsp-skills remove --all                      ${DIM}# 移除所有技能${RESET}
  ${DIM}$${RESET} vjsp-skills remove --skill '*' -a vjsp        ${DIM}# 从 vjsp 移除所有技能${RESET}

发现更多技能请访问 ${TEXT}https://skills.sh/${RESET}
`);
}

function runInit(args: string[]): void {
  const cwd = process.cwd();
  const skillName = args[0] || basename(cwd);
  const hasName = args[0] !== undefined;

  const skillDir = hasName ? join(cwd, skillName) : cwd;
  const skillFile = join(skillDir, 'SKILL.md');
  const displayPath = hasName ? `${skillName}/SKILL.md` : 'SKILL.md';

  if (existsSync(skillFile)) {
    console.log(`${TEXT}技能已存在于 ${DIM}${displayPath}${RESET}`);
    return;
  }

  if (hasName) {
    mkdirSync(skillDir, { recursive: true });
  }

  const skillContent = `---
name: ${skillName}
description: 此技能功能的简要描述
---

# ${skillName}

当此技能激活时，智能体需要遵循的指令。

## 使用时机

描述何时应该使用此技能。

## 指令

1. 第一步
2. 第二步
3. 根据需要添加更多步骤
`;

  writeFileSync(skillFile, skillContent);

  console.log(`${TEXT}已初始化技能: ${DIM}${skillName}${RESET}`);
  console.log();
  console.log(`${DIM}已创建:${RESET}`);
  console.log(`  ${displayPath}`);
  console.log();
  console.log(`${DIM}下一步:${RESET}`);
  console.log(`  1. 编辑 ${TEXT}${displayPath}${RESET} 来定义您的技能指令`);
  console.log(
    `  2. 更新 frontmatter 中的 ${TEXT}name${RESET} 和 ${TEXT}description${RESET}`
  );
  console.log();
  console.log(`${DIM}发布:${RESET}`);
  console.log(
    `  ${DIM}GitHub:${RESET}  推送到仓库，然后 ${TEXT}npx vjsp-skills add <owner>/<repo>${RESET}`
  );
  console.log(
    `  ${DIM}URL:${RESET}     托管文件，然后 ${TEXT}npx vjsp-skills add https://example.com/${displayPath}${RESET}`
  );
  console.log();
  console.log(`浏览现有技能获取灵感请访问 ${TEXT}https://skills.sh/${RESET}`);
  console.log();
}

// ============================================
// Check and Update Commands
// ============================================

const AGENTS_DIR = '.agents';
const LOCK_FILE = '.skill-lock.json';
const CHECK_UPDATES_API_URL = 'https://add-skill.vercel.sh/check-updates';
const CURRENT_LOCK_VERSION = 3; // Bumped from 2 to 3 for folder hash support

interface SkillLockEntry {
  source: string;
  sourceType: string;
  sourceUrl: string;
  skillPath?: string;
  /** GitHub tree SHA for the entire skill folder (v3) */
  skillFolderHash: string;
  installedAt: string;
  updatedAt: string;
}

interface SkillLockFile {
  version: number;
  skills: Record<string, SkillLockEntry>;
}

interface CheckUpdatesRequest {
  skills: Array<{
    name: string;
    source: string;
    path?: string;
    skillFolderHash: string;
  }>;
}

interface CheckUpdatesResponse {
  updates: Array<{
    name: string;
    source: string;
    currentHash: string;
    latestHash: string;
  }>;
  errors?: Array<{
    name: string;
    source: string;
    error: string;
  }>;
}

function getSkillLockPath(): string {
  return join(homedir(), AGENTS_DIR, LOCK_FILE);
}

function readSkillLock(): SkillLockFile {
  const lockPath = getSkillLockPath();
  try {
    const content = readFileSync(lockPath, 'utf-8');
    const parsed = JSON.parse(content) as SkillLockFile;
    if (typeof parsed.version !== 'number' || !parsed.skills) {
      return { version: CURRENT_LOCK_VERSION, skills: {} };
    }
    // If old version, wipe and start fresh (backwards incompatible change)
    // v3 adds skillFolderHash - we want fresh installs to populate it
    if (parsed.version < CURRENT_LOCK_VERSION) {
      return { version: CURRENT_LOCK_VERSION, skills: {} };
    }
    return parsed;
  } catch {
    return { version: CURRENT_LOCK_VERSION, skills: {} };
  }
}

function writeSkillLock(lock: SkillLockFile): void {
  const lockPath = getSkillLockPath();
  const dir = join(homedir(), AGENTS_DIR);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(lockPath, JSON.stringify(lock, null, 2), 'utf-8');
}

async function runCheck(args: string[] = []): Promise<void> {
  console.log(`${TEXT}正在检查技能更新...${RESET}`);
  console.log();

  const lock = readSkillLock();
  const skillNames = Object.keys(lock.skills);

  if (skillNames.length === 0) {
    console.log(`${DIM}锁文件中没有跟踪任何技能。${RESET}`);
    console.log(`${DIM}使用${RESET} ${TEXT}npx vjsp-skills add <package>${RESET} ${DIM}安装技能${RESET}`);
    return;
  }

  // Get GitHub token from user's environment for higher rate limits
  const token = getGitHubToken();

  // Group skills by source (owner/repo) to batch GitHub API calls
  const skillsBySource = new Map<string, Array<{ name: string; entry: SkillLockEntry }>>();
  let skippedCount = 0;

  for (const skillName of skillNames) {
    const entry = lock.skills[skillName];
    if (!entry) continue;

    // Only check GitHub-sourced skills with folder hash
    if (entry.sourceType !== 'github' || !entry.skillFolderHash || !entry.skillPath) {
      skippedCount++;
      continue;
    }

    const existing = skillsBySource.get(entry.source) || [];
    existing.push({ name: skillName, entry });
    skillsBySource.set(entry.source, existing);
  }

  const totalSkills = skillNames.length - skippedCount;
  if (totalSkills === 0) {
    console.log(`${DIM}没有要检查的 GitHub 技能。${RESET}`);
    return;
  }

  console.log(`${DIM}正在检查 ${totalSkills} 个技能是否有更新...${RESET}`);

  const updates: Array<{ name: string; source: string }> = [];
  const errors: Array<{ name: string; source: string; error: string }> = [];

  // Check each source (one API call per repo)
  for (const [source, skills] of skillsBySource) {
    for (const { name, entry } of skills) {
      try {
        const latestHash = await fetchSkillFolderHash(source, entry.skillPath!, token);

        if (!latestHash) {
          errors.push({ name, source, error: '无法从 GitHub 获取' });
          continue;
        }

        if (latestHash !== entry.skillFolderHash) {
          updates.push({ name, source });
        }
      } catch (err) {
        errors.push({
          name,
          source,
          error: err instanceof Error ? err.message : '未知错误',
        });
      }
    }
  }

  console.log();

  if (updates.length === 0) {
    console.log(`${TEXT}✓ 所有技能都是最新的${RESET}`);
  } else {
    console.log(`${TEXT}有 ${updates.length} 个更新可用:${RESET}`);
    console.log();
    for (const update of updates) {
      console.log(`  ${TEXT}↑${RESET} ${update.name}`);
      console.log(`    ${DIM}来源: ${update.source}${RESET}`);
    }
    console.log();
    console.log(
      `${DIM}运行${RESET} ${TEXT}npx vjsp-skills update${RESET} ${DIM}来更新所有技能${RESET}`
    );
  }

  if (errors.length > 0) {
    console.log();
    console.log(`${DIM}无法检查 ${errors.length} 个技能 (可能需要重新安装)${RESET}`);
  }

  console.log();
}

async function runUpdate(): Promise<void> {
  console.log(`${TEXT}正在检查技能更新...${RESET}`);
  console.log();

  const lock = readSkillLock();
  const skillNames = Object.keys(lock.skills);

  if (skillNames.length === 0) {
    console.log(`${DIM}锁文件中没有跟踪任何技能。${RESET}`);
    console.log(`${DIM}使用${RESET} ${TEXT}npx vjsp-skills add <package>${RESET} ${DIM}安装技能${RESET}`);
    return;
  }

  // Get GitHub token from user's environment for higher rate limits
  const token = getGitHubToken();

  // Find skills that need updates by checking GitHub directly
  const updates: Array<{ name: string; source: string; entry: SkillLockEntry }> = [];
  let checkedCount = 0;

  for (const skillName of skillNames) {
    const entry = lock.skills[skillName];
    if (!entry) continue;

    // Only check GitHub-sourced skills with folder hash
    if (entry.sourceType !== 'github' || !entry.skillFolderHash || !entry.skillPath) {
      continue;
    }

    checkedCount++;

    try {
      const latestHash = await fetchSkillFolderHash(entry.source, entry.skillPath, token);

      if (latestHash && latestHash !== entry.skillFolderHash) {
        updates.push({ name: skillName, source: entry.source, entry });
      }
    } catch {
      // Skip skills that fail to check
    }
  }

  if (checkedCount === 0) {
    console.log(`${DIM}没有要检查的技能。${RESET}`);
    return;
  }

  if (updates.length === 0) {
    console.log(`${TEXT}✓ 所有技能都是最新的${RESET}`);
    console.log();
    return;
  }

  console.log(`${TEXT}找到 ${updates.length} 个更新${RESET}`);
  console.log();

  // Reinstall each skill that has an update
  let successCount = 0;
  let failCount = 0;

  for (const update of updates) {
    console.log(`${TEXT}正在更新 ${update.name}...${RESET}`);

    // Build the URL with subpath to target the specific skill directory
    // e.g., https://github.com/owner/repo/tree/main/skills/my-skill
    let installUrl = update.entry.sourceUrl;
    if (update.entry.skillPath) {
      // Extract the skill folder path (remove /SKILL.md suffix)
      let skillFolder = update.entry.skillPath;
      if (skillFolder.endsWith('/SKILL.md')) {
        skillFolder = skillFolder.slice(0, -9);
      } else if (skillFolder.endsWith('SKILL.md')) {
        skillFolder = skillFolder.slice(0, -8);
      }
      if (skillFolder.endsWith('/')) {
        skillFolder = skillFolder.slice(0, -1);
      }

      // Convert git URL to tree URL with path
      // https://github.com/owner/repo.git -> https://github.com/owner/repo/tree/main/path
      installUrl = update.entry.sourceUrl.replace(/\.git$/, '').replace(/\/$/, '');
      installUrl = `${installUrl}/tree/main/${skillFolder}`;
    }

    // Use skills CLI to reinstall with -g -y flags
    const result = spawnSync('npx', ['-y', 'skills', 'add', installUrl, '-g', '-y'], {
      stdio: ['inherit', 'pipe', 'pipe'],
    });

    if (result.status === 0) {
      successCount++;
      console.log(`  ${TEXT}✓${RESET} 已更新 ${update.name}`);
    } else {
      failCount++;
      console.log(`  ${DIM}✗ 更新 ${update.name} 失败${RESET}`);
    }
  }

  console.log();
  if (successCount > 0) {
    console.log(`${TEXT}✓ 已更新 ${successCount} 个技能${RESET}`);
  }
  if (failCount > 0) {
    console.log(`${DIM}更新失败 ${failCount} 个技能${RESET}`);
  }

  console.log();
}

// ============================================
// Main
// ============================================

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    showBanner();
    return;
  }

  const command = args[0];
  const restArgs = args.slice(1);

  switch (command) {
    case 'find':
    case 'search':
    case 'f':
    case 's':
      showLogo();
      console.log();
      await runFind(restArgs);
      break;
    case 'init':
      showLogo();
      console.log();
      runInit(restArgs);
      break;
    case 'experimental_install': {
      showLogo();
      await runInstallFromLock(restArgs);
      break;
    }
    case 'i':
    case 'install':
    case 'a':
    case 'add': {
      showLogo();
      const { source: addSource, options: addOpts } = parseAddOptions(restArgs);
      await runAdd(addSource, addOpts);
      break;
    }
    case 'remove':
    case 'rm':
    case 'r':
      // Check for --help or -h flag
      if (restArgs.includes('--help') || restArgs.includes('-h')) {
        showRemoveHelp();
        break;
      }
      const { skills, options: removeOptions } = parseRemoveOptions(restArgs);
      await removeCommand(skills, removeOptions);
      break;
    case 'experimental_sync': {
      showLogo();
      const { options: syncOptions } = parseSyncOptions(restArgs);
      await runSync(restArgs, syncOptions);
      break;
    }
    case 'list':
    case 'ls':
      await runList(restArgs);
      break;
    case 'check':
      runCheck(restArgs);
      break;
    case 'update':
    case 'upgrade':
      runUpdate();
      break;
    case '--help':
    case '-h':
      showHelp();
      break;
    case '--version':
    case '-v':
      console.log(VERSION);
      break;

    default:
      console.log(`未知命令: ${command}`);
      console.log(`运行 ${BOLD}skills --help${RESET} 查看用法。`);
  }
}

main();
