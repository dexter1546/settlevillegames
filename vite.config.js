import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Ne nyisson uj lapot indulaskor - a mar nyitott lapot frissited.
  server: { open: false },
  base: './',
});
