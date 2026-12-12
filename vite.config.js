import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  resolve: { dedupe: ['three'] },
  // 不預先打包 three 系列，確保 three / three/webgpu / three/tsl 共用同一份核心（路徑追蹤需要）
  optimizeDeps: { exclude: ['three', 'three-gpu-pathtracer', 'three-mesh-bvh'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 }
});
