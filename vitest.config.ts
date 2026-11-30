import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    restoreMocks: true,
    // MCU 0.4 ships extensionless internal imports; resolve it as Vite does in the app.
    server: { deps: { inline: ['@material/material-color-utilities'] } },
  },
});
