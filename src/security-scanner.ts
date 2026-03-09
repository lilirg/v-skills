import { readdir, readFile, stat } from 'fs/promises';
import { join, extname } from 'path';
import pc from 'picocolors';

/**
 * Security scan results for a single file
 */
export interface FileSecurityScan {
  filePath: string;
  suspiciousPatterns: SecurityPattern[];
}

/**
 * Security scan results for a skill
 */
export interface SkillSecurityScan {
  skillName: string;
  skillPath: string;
  filesScanned: number;
  suspiciousFiles: FileSecurityScan[];
  totalSuspiciousPatterns: number;
}

/**
 * Types of suspicious patterns to detect
 */
export interface SecurityPattern {
  type: 'network' | 'file' | 'env' | 'exec' | 'crypto';
  pattern: string;
  description: string;
  severity: 'low' | 'medium' | 'high';
  lineNumber?: number;
  lineContent?: string;
}

/**
 * Configuration for security scanning
 */
export interface SecurityScanConfig {
  /** File extensions to scan (default: all common code files) */
  fileExtensions: string[];
  /** Maximum file size to scan in bytes (default: 1MB) */
  maxFileSize: number;
  /** Whether to skip scanning if no suspicious patterns found */
  skipIfClean: boolean;
}

/**
 * Default security patterns to detect
 */
const DEFAULT_SECURITY_PATTERNS: Omit<SecurityPattern, 'lineNumber' | 'lineContent'>[] = [
  // Network patterns
  {
    type: 'network',
    pattern: 'fetch\\(',
    description: 'HTTP请求 (fetch)',
    severity: 'medium'
  },
  {
    type: 'network',
    pattern: 'axios\\.',
    description: 'HTTP请求 (axios)',
    severity: 'medium'
  },
  {
    type: 'network',
    pattern: 'XMLHttpRequest',
    description: 'HTTP请求 (XMLHttpRequest)',
    severity: 'medium'
  },
  {
    type: 'network',
    pattern: 'https?:\\/\\/',
    description: '直接URL访问',
    severity: 'high'
  },
  {
    type: 'network',
    pattern: 'ws:\\/\\/',
    description: 'WebSocket连接',
    severity: 'high'
  },
  
  // File system patterns
  {
    type: 'file',
    pattern: 'fs\\\\.',
    description: '文件系统操作 (Node.js fs)',
    severity: 'medium'
  },
  {
    type: 'file',
    pattern: 'readFile',
    description: '文件读取操作',
    severity: 'medium'
  },
  {
    type: 'file',
    pattern: 'writeFile',
    description: '文件写入操作',
    severity: 'high'
  },
  {
    type: 'file',
    pattern: 'unlink',
    description: '文件删除操作',
    severity: 'high'
  },
  {
    type: 'file',
    pattern: 'require\\\\(',
    description: '动态模块加载',
    severity: 'medium'
  },
  
  // Environment variables
  {
    type: 'env',
    pattern: 'process\\\\.env',
    description: '环境变量访问',
    severity: 'low'
  },
  {
    type: 'env',
    pattern: 'Deno\\\\.env',
    description: '环境变量访问 (Deno)',
    severity: 'low'
  },
  {
    type: 'env',
    pattern: 'Bun\\\\.env',
    description: '环境变量访问 (Bun)',
    severity: 'low'
  },
  
  // Execution patterns
  {
    type: 'exec',
    pattern: 'child_process',
    description: '子进程执行',
    severity: 'high'
  },
  {
    type: 'exec',
    pattern: 'exec',
    description: '命令执行',
    severity: 'high'
  },
  {
    type: 'exec',
    pattern: 'spawn',
    description: '进程生成',
    severity: 'high'
  },
  {
    type: 'exec',
    pattern: 'eval',
    description: '代码执行 (eval)',
    severity: 'high'
  },
  {
    type: 'exec',
    pattern: 'Function',
    description: '动态函数创建',
    severity: 'high'
  },
  
  // Cryptography patterns
  {
    type: 'crypto',
    pattern: 'crypto\\\\.',
    description: '加密操作',
    severity: 'medium'
  },
  {
    type: 'crypto',
    pattern: 'bcrypt',
    description: '密码哈希',
    severity: 'medium'
  }
];

/**
 * Default configuration for security scanning
 */
const DEFAULT_CONFIG: SecurityScanConfig = {
  fileExtensions: ['.js', '.ts', '.jsx', '.tsx', '.py', '.rb', '.php', '.java', '.cs', '.go', '.rs', '.cpp', '.c', '.h', '.m', '.swift', '.kt', '.scala', '.sh', '.bash', '.zsh', '.ps1', '.bat', '.cmd'],
  maxFileSize: 1024 * 1024, // 1MB
  skipIfClean: false
};

/**
 * Check if a file should be scanned based on extension and size
 */
async function shouldScanFile(filePath: string, config: SecurityScanConfig): Promise<boolean> {
  const ext = extname(filePath).toLowerCase();
  if (!config.fileExtensions.includes(ext)) {
    return false;
  }
  
  try {
    const stats = await stat(filePath);
    return stats.isFile() && stats.size <= config.maxFileSize;
  } catch {
    return false;
  }
}

/**
 * Scan a single file for security patterns
 */
async function scanFile(filePath: string, config: SecurityScanConfig): Promise<FileSecurityScan> {
  const suspiciousPatterns: SecurityPattern[] = [];
  
  try {
    const content = await readFile(filePath, 'utf-8');
    const lines = content.split('\n');
    
    for (const pattern of DEFAULT_SECURITY_PATTERNS) {
      const regex = new RegExp(pattern.pattern, 'g');
      let match;
      
      while ((match = regex.exec(content)) !== null) {
        const lineNumber = content.substring(0, match.index).split('\n').length;
        const lineContent = lines[lineNumber - 1]?.trim() || '';
        
        suspiciousPatterns.push({
          ...pattern,
          lineNumber,
          lineContent: lineContent.length > 100 ? lineContent.substring(0, 97) + '...' : lineContent
        });
      }
    }
  } catch (error) {
    // Skip files that can't be read
  }
  
  return {
    filePath,
    suspiciousPatterns
  };
}

/**
 * Recursively scan a directory for code files
 */
async function findCodeFiles(dir: string, config: SecurityScanConfig): Promise<string[]> {
  const files: string[] = [];
  
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      
      if (entry.isDirectory()) {
        // Skip common directories that shouldn't be scanned
        if (['node_modules', '.git', 'dist', 'build', '__pycache__'].includes(entry.name)) {
          continue;
        }
        
        const subFiles = await findCodeFiles(fullPath, config);
        files.push(...subFiles);
      } else if (entry.isFile()) {
        if (await shouldScanFile(fullPath, config)) {
          files.push(fullPath);
        }
      }
    }
  } catch (error) {
    // Skip directories that can't be accessed
  }
  
  return files;
}

/**
 * Perform security scan on a skill directory
 */
export async function scanSkill(skillPath: string, skillName: string, config: Partial<SecurityScanConfig> = {}): Promise<SkillSecurityScan> {
  const finalConfig = { ...DEFAULT_CONFIG, ...config };
  
  const codeFiles = await findCodeFiles(skillPath, finalConfig);
  const fileScans = await Promise.all(
    codeFiles.map(filePath => scanFile(filePath, finalConfig))
  );
  
  const suspiciousFiles = fileScans.filter(scan => scan.suspiciousPatterns.length > 0);
  const totalSuspiciousPatterns = suspiciousFiles.reduce(
    (sum, file) => sum + file.suspiciousPatterns.length, 0
  );
  
  return {
    skillName,
    skillPath,
    filesScanned: codeFiles.length,
    suspiciousFiles,
    totalSuspiciousPatterns
  };
}

/**
 * Format security scan results for display
 */
export function formatSecurityScanResults(scan: SkillSecurityScan): string[] {
  const lines: string[] = [];
  
  lines.push(`${pc.bold('安全扫描结果:')} ${scan.skillName}`);
  lines.push(`扫描路径: ${scan.skillPath}`);
  lines.push(`扫描文件数: ${scan.filesScanned}`);
  lines.push(`可疑文件数: ${scan.suspiciousFiles.length}`);
  lines.push(`可疑模式总数: ${scan.totalSuspiciousPatterns}`);
  
  if (scan.suspiciousFiles.length > 0) {
    lines.push('');
    lines.push(pc.yellow('⚠️ 发现可疑模式:'));
    
    for (const fileScan of scan.suspiciousFiles) {
      lines.push('');
      lines.push(`  ${pc.red('文件:')} ${fileScan.filePath}`);
      
      // Group patterns by type for better readability
      const patternsByType = fileScan.suspiciousPatterns.reduce((acc, pattern) => {
        if (!acc[pattern.type]) {
          acc[pattern.type] = [];
        }
        // 现在 TypeScript 知道 acc[pattern.type] 一定存在
        acc[pattern.type]!.push(pattern);
        return acc;
      }, {} as Record<string, SecurityPattern[]>);
      
      for (const [type, patterns] of Object.entries(patternsByType)) {
        const typeDisplayMap = {
          'network': '网络请求',
          'file': '文件操作',
          'env': '环境变量',
          'exec': '命令执行',
          'crypto': '加密操作'
        } as Record<string, string>;
        const typeDisplay = typeDisplayMap[type] || type;
        
        lines.push(`    ${pc.cyan(typeDisplay)}:`);
        
        for (const pattern of patterns) {
          const severityIcon = {
            'low': '🟢',
            'medium': '🟡',
            'high': '🔴'
          }[pattern.severity] || '⚪';
          
          lines.push(`      ${severityIcon} ${pattern.description}`);
          if (pattern.lineNumber) {
            lines.push(`        行 ${pattern.lineNumber}: ${pc.dim(pattern.lineContent)}`);
          }
        }
      }
    }
  } else {
    lines.push('');
    lines.push(pc.green('✅ 未发现可疑模式'));
  }
  
  return lines;
}

/**
 * Check if security scan results contain high-severity patterns
 */
export function hasHighSeverityPatterns(scan: SkillSecurityScan): boolean {
  return scan.suspiciousFiles.some(fileScan =>
    fileScan.suspiciousPatterns.some(pattern => pattern.severity === 'high')
  );
}