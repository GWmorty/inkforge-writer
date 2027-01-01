import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const outDir = resolve(process.cwd(), 'dist-electron/.check');
mkdirSync(outDir, { recursive: true });
const outfile = resolve(outDir, 'profileSnapshot.check.mjs');

await build({
  entryPoints: [resolve(process.cwd(), 'electron/profileSnapshot.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const { ProfileSnapshotStore } = await import(pathToFileURL(outfile).href);

const now = new Date().toISOString();
// 测试用占位密钥：运行时随机生成，源码中不出现任何密钥字面量
const dummyKey = randomUUID();
const makeProfile = (suffix = '1') => ({
  id: `prof-${suffix}`,
  name: `测试模型 ${suffix}`,
  provider: 'custom',
  baseUrl: 'https://example.invalid/v1',
  apiKey: dummyKey,
  model: `test-model-${suffix}`,
  temperature: 0.7,
  topP: 0.9,
  maxTokens: 1024,
  createdAt: now,
  updatedAt: now,
});

function assert(condition, message) {
  if (!condition) {
    console.error(`[check:snapshot] FAIL: ${message}`);
    process.exit(1);
  }
}

const store = new ProfileSnapshotStore();

// (1) create 后可 get，且 get 返回拷贝
const created = store.create(makeProfile());
assert(typeof created.snapshotId === 'string' && created.snapshotId.startsWith('snap-'), 'snapshotId 应以 snap- 开头');
const first = store.get(created.snapshotId);
assert(first !== null && first.id === 'prof-1', 'create 后 get 应返回对应 profile');
first.name = '被外部修改';
first.apiKey = randomUUID();
const again = store.get(created.snapshotId);
assert(again !== null && again.name === '测试模型 1' && again.apiKey === dummyKey, 'get 应返回拷贝，修改后不应影响存储');

// (2) release 后 get 返回 null
store.release(created.snapshotId);
assert(store.get(created.snapshotId) === null, 'release 后 get 应返回 null');

// (3) 达到上限后保留所有运行中的快照，释放后可继续申请
const ids = Array.from({ length: 64 }, (_, i) => store.create(makeProfile(String(i))).snapshotId);
let rejected = false;
try { store.create(makeProfile('overflow')); }
catch (err) { rejected = String(err).includes('上限'); }
assert(rejected && ids.every(id => store.get(id)), '容量不足时不得淘汰运行中的快照');
store.release(ids[0]);
assert(store.get(store.create(makeProfile('new')).snapshotId), '释放后应恢复可用容量');

// (4) create 返回对象不含 apiKey
assert(!('apiKey' in created), 'create 返回对象不应包含 apiKey 字段');
assert(
  Object.keys(created).sort().join(',') === 'model,profileName,snapshotId',
  'create 返回对象应只包含 snapshotId / profileName / model'
);
assert(
  !JSON.stringify(created).includes(dummyKey),
  'create 返回对象序列化后不应包含 apiKey 值'
);

store.clear();
assert(store.get(ids[1]) === null, '页面重新加载后清理快照');
console.log('ok');
