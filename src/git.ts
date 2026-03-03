import simpleGit from 'simple-git';
import { join, normalize, resolve, sep } from 'path';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';

const CLONE_TIMEOUT_MS = 60000; // 60 seconds

export class GitCloneError extends Error {
  readonly url: string;
  readonly isTimeout: boolean;
  readonly isAuthError: boolean;
  readonly isNetworkError: boolean;

  constructor(message: string, url: string, isTimeout = false, isAuthError = false, isNetworkError = false) {
    super(message);
    this.name = 'GitCloneError';
    this.url = url;
    this.isTimeout = isTimeout;
    this.isAuthError = isAuthError;
    this.isNetworkError = isNetworkError;
  }
}

export async function cloneRepo(url: string, ref?: string, useMirror = false): Promise<string> {
  const tempDir = await mkdtemp(join(tmpdir(), 'skills-'));
  // Set environment variable before creating git instance
  process.env.GIT_TERMINAL_PROMPT = '0';
  const git = simpleGit({
    timeout: { block: CLONE_TIMEOUT_MS },
  });
  const cloneOptions = ref ? ['--depth', '1', '--branch', ref] : ['--depth', '1'];

  // If using mirror, replace GitHub domain with mirror
  let actualUrl = url;
  if (useMirror && url.includes('github.com')) {
    actualUrl = url.replace('github.com', 'bgithub.xyz');
  }

  try {
    await git.clone(actualUrl, tempDir, cloneOptions);
    return tempDir;
  } catch (error) {
    // Clean up temp dir on failure
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});

    const errorMessage = error instanceof Error ? error.message : String(error);
    const isTimeout = errorMessage.includes('block timeout') || errorMessage.includes('timed out');
    const isAuthError =
      errorMessage.includes('Authentication failed') ||
      errorMessage.includes('could not read Username') ||
      errorMessage.includes('Permission denied') ||
      errorMessage.includes('Repository not found');
    
    // Detect network errors
    const isNetworkError =
      errorMessage.includes('connect') ||
      errorMessage.includes('network') ||
      errorMessage.includes('refused') ||
      errorMessage.includes('timeout') ||
      errorMessage.includes('host') ||
      errorMessage.includes('unreachable') ||
      errorMessage.includes('ENOTFOUND') ||
      errorMessage.includes('ECONNREFUSED') ||
      errorMessage.includes('ECONNRESET') ||
      errorMessage.includes('ETIMEDOUT');

    if (isTimeout) {
      throw new GitCloneError(
        `克隆超时（60秒）。这通常发生在需要身份验证的私有仓库。\n` +
          `  请确保您有访问权限且 SSH 密钥或凭据已正确配置：\n` +
          `  - SSH：ssh-add -l（检查已加载的密钥）\n` +
          `  - HTTPS：gh auth status（如果使用 GitHub CLI）`,
        url,
        true,
        false,
        false
      );
    }

    if (isAuthError) {
      throw new GitCloneError(
        `身份验证失败：${url}.\n` +
          `  - 对于私有仓库，请确保您有访问权限\n` +
          `  - SSH：使用 'ssh -T git@github.com' 检查您的密钥\n` +
          `  - HTTPS：运行 'gh auth login' 或配置 git 凭据`,
        url,
        false,
        true,
        false
      );
    }

    if (isNetworkError) {
      throw new GitCloneError(
        `网络连接失败：${url}\n` +
          `  错误信息：${errorMessage}`,
        url,
        false,
        false,
        true
      );
    }

    throw new GitCloneError(`克隆失败：${url}: ${errorMessage}`, url, false, false, false);
  }
}

export async function cleanupTempDir(dir: string): Promise<void> {
  // Validate that the directory path is within tmpdir to prevent deletion of arbitrary paths
  const normalizedDir = normalize(resolve(dir));
  const normalizedTmpDir = normalize(resolve(tmpdir()));

  if (!normalizedDir.startsWith(normalizedTmpDir + sep) && normalizedDir !== normalizedTmpDir) {
    throw new Error('尝试清理临时目录之外的目录');
  }

  await rm(dir, { recursive: true, force: true });
}
