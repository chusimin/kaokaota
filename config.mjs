// 所有可调的设置都从环境变量或同目录的 .env 读取。写法见 .env.example。
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const here = fileURLToPath(new URL('.', import.meta.url));
if (existsSync(here + '.env')) process.loadEnvFile(here + '.env');
const { env } = process;
const dir = (value) => (value ? resolve(here, value) : '');

export const port = Number(env.STUDIO_PORT || 15501);
export const home = dir(env.DATA_DIR) || resolve(here, 'data');
export const yunfanDir = dir(env.YUNFAN_DIR);
export const promptfooDir = dir(env.PROMPTFOO_DIR);
// 填了 MODEL_BASE_URL 就用兼容 OpenAI 的接口出题和判分，不填就用本机的 Codex CLI。
export const api = env.MODEL_BASE_URL
  ? {
      endpoint: env.MODEL_BASE_URL.replace(/\/+$/, '') + '/chat/completions',
      model: env.MODEL_NAME || '',
      key: env.MODEL_API_KEY || '',
    }
  : null;
