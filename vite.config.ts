import path from 'path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { handleDivarNodeRequest } from './server/divarService';

const divarApiPlugin = (): Plugin => {
  const attach = (middlewares: {
    use: (fn: (req: any, res: any, next: () => void) => void) => void;
  }) => {
    middlewares.use((req, res, next) => {
      const url: string = req.url || '';
      if (!url.startsWith('/api/')) return next();

      if (url.startsWith('/api/divar/')) {
        handleDivarNodeRequest(req, res)
          .then((handled) => {
            if (!handled) next();
          })
          .catch((err) => {
            console.error('Vite Divar middleware error:', err?.message || err);
            if (!res.headersSent) {
              res.statusCode = 502;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(
                JSON.stringify({ error: 'خطا در استعلام زنده از سایت دیوار.' })
              );
            }
          });
        return;
      }

      // Guard: when running plain `vite` / `vite preview` without `server.ts`,
      // never silently fall through to index.html for other /api/* paths.
      next();
    });
  };

  return {
    name: 'autolead-divar-api',
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
};

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      plugins: [react(), tailwindcss(), divarApiPlugin()],
      define: {
        'process.env.API_KEY': JSON.stringify(env.GEMINI_API_KEY),
        'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY)
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
