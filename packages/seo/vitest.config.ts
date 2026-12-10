import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Fixture builds must not print annotations into, or append to the job summary of, this repo's own CI run.
    env: { GITHUB_ACTIONS: '', GITHUB_STEP_SUMMARY: '' },
  },
});
