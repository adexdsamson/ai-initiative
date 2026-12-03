import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const frontendRoot = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  // Always load `.env*` from this folder even if the shell cwd is the monorepo root.
  root: frontendRoot,
  envDir: frontendRoot,
});
