// 要放在所有测试的第一行导入。测试只写临时目录，不读 .env 里的真实数据和模型设置。
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
process.env.DATA_DIR = mkdtempSync(tmpdir() + '/pingjing-');
for (const key of ['YUNFAN_DIR', 'PROMPTFOO_DIR', 'MODEL_BASE_URL', 'MODEL_NAME', 'MODEL_API_KEY'])
  process.env[key] = '';
