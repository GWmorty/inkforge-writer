const { execFileSync } = require('node:child_process');
const path = require('node:path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const exeName = `${context.packager.appInfo.productFilename}.exe`;
  const exePath = path.join(context.appOutDir, exeName);
  const patchScript = path.resolve(__dirname, 'patch-exe-icon.mjs');
  execFileSync(process.execPath, [patchScript, exePath], { stdio: 'inherit' });
};
