// Isolate viewport tests from the application's server/auth Vite plugins.
export default {
  cacheDir: 'src/components/mindMap/.vitest-cache',
  test: { include: ['src/components/mindMap/*.test.{ts,tsx}'], cache: false },
}
