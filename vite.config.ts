import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'pdf-core', test: /node_modules[\\/](pdf-lib|jszip|@pdf-lib)/ },
            { name: 'pdf-render', test: /node_modules[\\/]pdfjs-dist/ },
            { name: 'dnd-kit', test: /node_modules[\\/]@dnd-kit/ },
          ],
        },
      },
    },
  },
});
