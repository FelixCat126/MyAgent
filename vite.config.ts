import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron';
import renderer from 'vite-plugin-electron-renderer';
import { resolve } from 'path';

const _dirname = dirname(fileURLToPath(import.meta.url));
const PRELOAD_SRC = join(_dirname, 'electron/preload.cjs');
const PRELOAD_OUT = join(_dirname, 'dist-electron/preload.cjs');
const PACK_WORKER_SRC = join(_dirname, 'electron/pack-runtime/worker.cjs');
const PACK_WORKER_OUT = join(_dirname, 'dist-electron/pack-runtime/worker.cjs');
const REMOTE_SHELL_SRC = join(_dirname, 'electron/remote-shell.html');
const REMOTE_SHELL_OUT = join(_dirname, 'dist-electron/remote-shell.html');
/** 与 electron-builder 桌面图标同源：优先 resources，其次 public（与 generate-app-icon 输出一致） */
const REMOTE_TOUCH_ICON_OUT = join(_dirname, 'dist-electron/remote-apple-touch-icon.png');
const REMOTE_MANIFEST_SRC = join(_dirname, 'electron/remote-manifest.webmanifest');
const REMOTE_MANIFEST_OUT = join(_dirname, 'dist-electron/remote-manifest.webmanifest');
const MEDIAPIPE_WASM_SRC = join(_dirname, 'node_modules/@mediapipe/tasks-vision/wasm');
const MEDIAPIPE_WASM_OUT = join(_dirname, 'dist/mediapipe-wasm');

function resolveDesktopIconForRemoteTouch(): string | null {
  const candidates = [
    join(_dirname, 'resources/icon.png'),
    join(_dirname, 'public/icon.png'),
  ];
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return null;
}

/** 打包会错误地生成 ESM 的 `import`，而 Electron 对 preload 使用 require 加载，故原样复制 CJS 源文件。 */
function copyPreloadCjs() {
  mkdirSync(dirname(PRELOAD_OUT), { recursive: true });
  copyFileSync(PRELOAD_SRC, PRELOAD_OUT);
  for (const file of ['preload-runtime.cjs', 'preload-documents.cjs', 'preload-quick-window.cjs', 'preload-voice-quick.cjs', 'preload-media.cjs']) {
    copyFileSync(join(_dirname, 'electron', file), join(_dirname, 'dist-electron', file));
  }
}

function copyPackRuntimeWorker() {
  mkdirSync(dirname(PACK_WORKER_OUT), { recursive: true });
  copyFileSync(PACK_WORKER_SRC, PACK_WORKER_OUT);
}

/** 把 MediaPipe Tasks Vision 的 wasm/JS 资源复制到 `dist/mediapipe-wasm/`，
 *  使 FilesetResolver 在 Electron 离线运行时能从同源相对路径加载，避免依赖外网。 */
function copyMediapipeWasm() {
  if (!existsSync(MEDIAPIPE_WASM_SRC)) {
    console.warn(
      '[vite] 未找到 @mediapipe/tasks-vision/wasm，跳过复制；手势识别功能将不可用'
    );
    return;
  }
  mkdirSync(MEDIAPIPE_WASM_OUT, { recursive: true });
  for (const f of readdirSync(MEDIAPIPE_WASM_SRC)) {
    copyFileSync(join(MEDIAPIPE_WASM_SRC, f), join(MEDIAPIPE_WASM_OUT, f));
  }
}

function copyRemoteShellHtml() {
  mkdirSync(dirname(REMOTE_SHELL_OUT), { recursive: true });
  copyFileSync(REMOTE_SHELL_SRC, REMOTE_SHELL_OUT);
  const iconSrc = resolveDesktopIconForRemoteTouch();
  if (iconSrc) {
    copyFileSync(iconSrc, REMOTE_TOUCH_ICON_OUT);
  } else {
    console.warn(
      '[vite] 未找到 resources/icon.png 或 public/icon.png，跳过复制 remote-apple-touch-icon（iOS 主屏幕图标将缺失）'
    );
  }
  if (existsSync(REMOTE_MANIFEST_SRC))
    copyFileSync(REMOTE_MANIFEST_SRC, REMOTE_MANIFEST_OUT);
}

function electronPreloadCopyPlugin(): Plugin {
  return {
    name: 'electron-preload-cjs-copy',
    buildStart() {
      copyPreloadCjs();
      copyPackRuntimeWorker();
      copyRemoteShellHtml();
      copyMediapipeWasm();
    },
    /**
     * vite 默认 emptyOutDir=true，会在 buildStart 之后清空 dist；
     * mediapipe-wasm 需要进入最终 dist/，必须在产物写出后再复制一次。
     */
    writeBundle() {
      copyPackRuntimeWorker();
      copyMediapipeWasm();
    },
    configureServer(server) {
      copyPreloadCjs();
      copyPackRuntimeWorker();
      copyRemoteShellHtml();
      copyMediapipeWasm();
      /**
       * dev 模式不会预先生成 dist/mediapipe-wasm/，渲染端的 FilesetResolver
       * 又必须能从同源 URL 拉到 wasm 与 JS；这里通过 middleware 把
       * `/mediapipe-wasm/*` 直接代理到 node_modules 内，开发态零配置可用。
       */
      server.middlewares.use('/mediapipe-wasm', (req, res, next) => {
        try {
          const reqPath = decodeURIComponent((req.url || '').split('?')[0]).replace(/^\/+/, '');
          if (!reqPath) {
            next();
            return;
          }
          const filePath = join(MEDIAPIPE_WASM_SRC, reqPath);
          if (!existsSync(filePath) || !statSync(filePath).isFile()) {
            next();
            return;
          }
          const isWasm = filePath.endsWith('.wasm');
          res.setHeader(
            'Content-Type',
            isWasm ? 'application/wasm' : 'application/javascript; charset=utf-8'
          );
          res.setHeader('Cache-Control', 'no-cache');
          createReadStream(filePath).pipe(res);
        } catch {
          next();
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    electronPreloadCopyPlugin(),
    electron([
      {
        // 主进程入口
        entry: 'electron/main.ts',
        vite: {
          build: {
            outDir: 'dist-electron',
            rollupOptions: {
              input: {
                main: 'electron/main.ts',
                documentAnalysisWorker: 'electron/workers/documentAnalysisWorker.ts',
              },
              /** ws 会通过 try/catch 加载可选原生模块；若不 external，打包会变成无法解析的静态 import */
              external: ['ws', 'bufferutil', 'utf-8-validate', 'pdfjs-dist', 'pdfjs-dist/legacy/build/pdf.mjs', '@napi-rs/canvas', 'tesseract.js', '@modelcontextprotocol/sdk', /^@modelcontextprotocol\/sdk\//],
              output: {
                manualChunks(id: string) {
                  if (id.includes('node_modules/exceljs')) return 'vendor-excel';
                  if (id.includes('node_modules/mammoth')) return 'vendor-mammoth';
                  if (id.includes('node_modules/axios')) return 'vendor-http';
                  return undefined;
                },
              },
            },
          },
        },
        onstart(options) {
          copyPreloadCjs();
          copyRemoteShellHtml();
          options.reload();
        },
      },
    ]),
    renderer(),
  ],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/') || id.includes('node_modules/scheduler/')) {
            return 'vendor-react';
          }
          if (
            id.includes('node_modules/react-markdown') ||
            id.includes('node_modules/remark-') ||
            id.includes('node_modules/rehype-') ||
            id.includes('node_modules/mdast-') ||
            id.includes('node_modules/micromark') ||
            id.includes('node_modules/unified') ||
            id.includes('node_modules/hast-') ||
            id.includes('node_modules/unist-') ||
            id.includes('node_modules/vfile')
          ) {
            return 'vendor-markdown';
          }
          if (id.includes('/src/i18n/')) {
            return 'app-i18n';
          }
          if (id.includes('/src/features/modelHub/')) {
            return 'app-model-hub';
          }
          if (id.includes('/src/agent/')) {
            return 'app-agent';
          }
          if (id.includes('node_modules/react-icons') || id.includes('node_modules/lucide-react')) {
            return 'vendor-icons';
          }
          if (id.includes('node_modules/antd') || id.includes('node_modules/@ant-design') || id.includes('node_modules/rc-')) {
            return 'vendor-antd';
          }
          if (id.includes('node_modules/highlight.js') || id.includes('node_modules/prismjs')) {
            return 'vendor-highlight';
          }
          if (id.includes('node_modules/docx') || id.includes('node_modules/pizzip') || id.includes('node_modules/fflate') || id.includes('node_modules/pdf-lib')) {
            return 'vendor-docs';
          }
          if (id.includes('node_modules/zustand') || id.includes('node_modules/decimal.js') || id.includes('node_modules/dayjs')) {
            return 'vendor-state';
          }
          return undefined;
        },
      },
    },
  },
  css: {
    postcss: './postcss.config.js',
  },
  server: {
    port: 5180,
    strictPort: true,
    /** electron-builder 输出目录在仓库内时会触发刷屏式热重载（如 LICENSES.chromium.html），开发时忽略 */
    watch: {
      ignored: ['**/release/**'],
    },
  },
});
