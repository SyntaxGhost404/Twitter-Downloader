import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const env = process.env;

export const config = {
  appName: 'Snag',
  port: Number(env.PORT) || 3000,
  host: env.HOST || '0.0.0.0',
  root: ROOT,
  publicDir: path.join(ROOT, 'public'),
  generatedDir: path.join(ROOT, 'public', 'generated'),
  dataDir: env.DATA_DIR ? path.resolve(env.DATA_DIR) : path.join(ROOT, 'data'),

  // Optional HTTP basic auth in front of everything (handy on a public host).
  accessUser: env.ACCESS_USER || 'snag',
  accessPassword: env.ACCESS_PASSWORD || '',

  // Lets the settings page change the stored X session. Off when a password
  // is configured but the request did not authenticate.
  allowSessionEdits: env.ALLOW_SESSION_EDITS !== '0',

  userAgent:
    env.X_USER_AGENT ||
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',

  ffmpeg: env.FFMPEG_PATH || 'ffmpeg',
  logRequests: env.LOG_REQUESTS === '1',
};
