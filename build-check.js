/**
 * Build Prerequisites Checker
 * Run this before building to verify everything is ready
 */

const fs = require('fs');
const path = require('path');

console.log('🔍 Checking build prerequisites...\n');

let hasErrors = false;

// Check Node.js version
const nodeVersion = process.version;
const majorVersion = parseInt(nodeVersion.slice(1).split('.')[0]);
console.log(`✓ Node.js version: ${nodeVersion}`);
if (majorVersion < 16) {
  console.error('  ❌ Node.js 16 or later is required');
  hasErrors = true;
}

// Check package.json
if (fs.existsSync('package.json')) {
  console.log('✓ package.json found');
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));

  if (pkg.devDependencies['electron-builder']) {
    console.log('✓ electron-builder configured');
  } else {
    console.error('  ❌ electron-builder not found in devDependencies');
    hasErrors = true;
  }
} else {
  console.error('❌ package.json not found');
  hasErrors = true;
}

// Check node_modules
if (fs.existsSync('node_modules')) {
  console.log('✓ node_modules exists');
} else {
  console.error('❌ node_modules not found - run "npm install"');
  hasErrors = true;
}

// Check source files
const requiredFiles = [
  'src/main/index.js',
  'src/preload/preload.js',
  'src/renderer/index.html'
];

let allFilesExist = true;
requiredFiles.forEach(file => {
  if (fs.existsSync(file)) {
    console.log(`✓ ${file} exists`);
  } else {
    console.error(`❌ ${file} not found`);
    allFilesExist = false;
    hasErrors = true;
  }
});

// Check icon (optional but recommended)
if (fs.existsSync('build/icon.png')) {
  console.log('✓ build/icon.png exists');
} else {
  console.warn('⚠ build/icon.png not found (optional - default icon will be used)');
}

// Summary
console.log('\n' + '='.repeat(50));
if (hasErrors) {
  console.error('❌ Build check FAILED - fix errors above before building');
  process.exit(1);
} else {
  console.log('✅ Build check PASSED - ready to build!');
  console.log('\nBuild commands:');
  console.log('  npm run build-portable   - Create portable .exe');
  console.log('  npm run build-installer  - Create NSIS installer');
  console.log('  npm run build            - Create both');
  console.log('  npm run build-linux      - Create Linux AppImage + .deb');
  process.exit(0);
}
