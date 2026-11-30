import { defineConfig } from 'vite';

// https://vitejs.dev/config
// gRPC is bundled (not external): packaged builds don't ship node_modules, so an
// external module is missing at runtime ("Cannot find module '@grpc/grpc-js'").
export default defineConfig({
  build: {
    sourcemap: true,
  },
});
