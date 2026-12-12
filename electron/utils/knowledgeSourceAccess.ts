import fs from 'fs/promises';
import path from 'path';
import { expandUserPath } from './expandUserPath';

const KNOWLEDGE_SOURCE_EXTENSIONS = new Set([
  '.md', '.markdown', '.txt', '.csv', '.docx', '.xlsx', '.xls', '.pdf',
  '.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tif', '.tiff',
]);

function insideRoot(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/** 将消息中的相对来源重新约束到本轮知识根目录，拒绝路径穿越、符号链接逃逸和可执行文件。 */
export async function resolveKnowledgeSourcePath(rootInput: string, relativeInput: string): Promise<string> {
  if (!rootInput.trim() || !relativeInput.trim() || relativeInput.includes('\0')) throw new Error('知识来源路径无效');
  if (path.isAbsolute(relativeInput) || relativeInput.split(/[\\/]+/).includes('..')) throw new Error('知识来源路径越界');
  const root = await fs.realpath(path.resolve(expandUserPath(rootInput)));
  const candidate = path.resolve(root, relativeInput);
  if (!insideRoot(root, candidate)) throw new Error('知识来源路径越界');
  const resolved = await fs.realpath(candidate);
  if (!insideRoot(root, resolved)) throw new Error('知识来源符号链接越界');
  const stat = await fs.stat(resolved);
  if (!stat.isFile()) throw new Error('知识来源不是文件');
  if (!KNOWLEDGE_SOURCE_EXTENSIONS.has(path.extname(resolved).toLowerCase())) throw new Error('该来源类型不允许直接打开');
  return resolved;
}
