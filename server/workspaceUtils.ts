import path from 'node:path';

export interface WorkspaceNodeRecord {
  id: string;
  repo_id: string;
  path: string;
  type: 'file' | 'folder';
  language: string | null;
  content: string;
  updated_at: string;
  created_at: string;
}

export interface FileTreeNode {
  id: string;
  name: string;
  path: string;
  type: 'file' | 'folder';
  language: string | null;
  children?: FileTreeNode[];
}

/**
 * Strictly normalizes and validates a relative workspace file/folder path.
 * Blocks path traversal, absolute paths, backslashes, null bytes, and unsafe chars.
 */
export function normalizeWorkspacePath(rawPath: string): string | null {
  if (typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed || trimmed.length > 180) return null;
  if (trimmed.includes('\\') || trimmed.includes('\0') || trimmed.includes('//')) return null;

  const segments = trimmed.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') return null;
    if (!/^[a-zA-Z0-9._-]{1,80}$/.test(seg)) return null;
  }

  return segments.join('/');
}

/**
 * Verifies a resolved path stays strictly inside a target base directory.
 */
export function isPathConfined(baseDir: string, targetRelativePath: string): string | null {
  const normalized = normalizeWorkspacePath(targetRelativePath);
  if (!normalized) return null;
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, normalized);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

/**
 * Builds a deterministic sorted nested folder/file tree from flat DB records.
 * Folders sort alphabetically before files.
 */
export function buildFileTree(records: WorkspaceNodeRecord[]): FileTreeNode[] {
  const root: FileTreeNode[] = [];
  const nodeMap = new Map<string, FileTreeNode>();

  const sorted = [...records].sort((a, b) => {
    const depthA = a.path.split('/').length;
    const depthB = b.path.split('/').length;
    if (depthA !== depthB) return depthA - depthB;
    if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
    return a.path.localeCompare(b.path);
  });

  for (const rec of sorted) {
    const parts = rec.path.split('/');
    const name = parts[parts.length - 1];
    const node: FileTreeNode = {
      id: rec.id,
      name,
      path: rec.path,
      type: rec.type,
      language: rec.language,
      ...(rec.type === 'folder' ? { children: [] } : {}),
    };
    nodeMap.set(rec.path, node);

    if (parts.length === 1) {
      root.push(node);
    } else {
      const parentPath = parts.slice(0, -1).join('/');
      const parent = nodeMap.get(parentPath);
      if (parent && parent.type === 'folder') {
        parent.children = parent.children ?? [];
        parent.children.push(node);
      } else {
        root.push(node);
      }
    }
  }

  const sortChildren = (nodes: FileTreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const n of nodes) {
      if (n.children) sortChildren(n.children);
    }
  };
  sortChildren(root);
  return root;
}
