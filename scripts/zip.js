/**
 * ZIP 패키징 스크립트
 *
 * dist/ 폴더가 있으면 dist를, 없으면 소스를 직접 패키징.
 * 출력: clean-velog-v{version}.zip
 */
const fs = require('fs');
const path = require('path');
const archiver = require('archiver');

const pkg = require('../package.json');
const version = pkg.version;

const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const sourceDir = fs.existsSync(distDir) ? distDir : rootDir;

const outFile = path.join(rootDir, 'clean-velog-v' + version + '.zip');
const output = fs.createWriteStream(outFile);
const archive = archiver('zip', { zlib: { level: 9 } });

output.on('close', function () {
  console.log('Created: ' + outFile + ' (' + (archive.pointer() / 1024).toFixed(1) + ' KB)');
});

archive.on('error', function (err) { throw err; });

archive.pipe(output);

if (sourceDir === distDir) {
  archive.directory(distDir, false);
} else {
  // 소스 직접 패키징 — 불필요한 파일 제외
  var excludes = ['node_modules', '.git', '.github', 'scripts', 'test', 'package.json',
                  'package-lock.json', 'vite.config.js', '.gitignore', '*.zip'];

  archive.glob('**/*', {
    cwd: rootDir,
    ignore: excludes.concat(excludes.map(function (e) { return e + '/**'; })),
  });
}

archive.finalize();
