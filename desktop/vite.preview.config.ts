import { resolve } from 'path';
import { defineConfig } from 'vite';

// The character window is a plain page in the payload and cannot use the React
// renderer bundle. The Live2D SDK is therefore built a second time into a
// single file that the page loads next to the Cubism core.
export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src/renderer/src'),
      '@framework': resolve(__dirname, 'src/renderer/WebSDK/Framework/src'),
      '@cubismsdksamples': resolve(__dirname, 'src/renderer/WebSDK/src'),
    },
  },
  build: {
    outDir: 'out/preview',
    emptyOutDir: true,
    lib: {
      entry: resolve(__dirname, 'src/renderer/src/preview/index.ts'),
      name: 'CompanionPreview',
      formats: ['iife'],
      fileName: () => 'preview.js',
    },
  },
});
