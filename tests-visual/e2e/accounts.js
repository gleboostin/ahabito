// Test-only values for the end-to-end server, which starts on an empty
// temporary database for every run. They exist nowhere else.
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const E2E_PORT = 4176;
export const E2E_ADMIN = { username: 'e2e_admin', password: 'e2e-admin-password-2026' };
export const E2E_PASSWORD = 'e2e-learner-password-2026';
export const e2eDatabase = () => join(tmpdir(), `ahabito-e2e-${process.pid}-${Date.now()}`, 'ahabito.sqlite');
