# Build Instructions

This guide explains how to create a standalone executable for the Cloudflare Tunnel Manager.

## Prerequisites

1. **Node.js** (v16 or later) installed
2. **Git** (for version control)
3. All dependencies installed: `npm install`

## Build Commands

### Portable Executable (Recommended for Distribution)

Creates a single `.exe` file with no installation required:

```bash
npm run build-portable
```

This creates: `dist/Cloudflare Tunnel Manager-1.0.0-Portable.exe`

**Features:**
- ✅ Single executable file (~150-200 MB)
- ✅ No installation required
- ✅ Runs from any location
- ✅ Self-contained (includes Node.js and all dependencies)
- ✅ Creates a temporary directory on first run
- ⚠️ Users still need cloudflared.exe installed separately

### NSIS Installer

Creates a traditional Windows installer:

```bash
npm run build-installer
```

This creates: `dist/Cloudflare Tunnel Manager-1.0.0-x64.exe` (installer)

**Features:**
- ✅ Traditional Windows installation
- ✅ Start Menu shortcuts
- ✅ Desktop shortcut
- ✅ Add/Remove Programs entry
- ✅ Uninstaller included

### Build Both

Build both portable and installer versions:

```bash
npm run build
```

## What's Included in the Build

The standalone executable includes:
- ✅ Electron runtime
- ✅ Node.js runtime
- ✅ All application code
- ✅ All UI assets (HTML, CSS, JS)
- ✅ Configuration management
- ❌ **NOT included:** cloudflared.exe (must be installed separately)

## Build Output

All builds are created in the `dist/` folder:

```
dist/
├── Cloudflare Tunnel Manager-1.0.0-Portable.exe    (Portable version)
├── Cloudflare Tunnel Manager-1.0.0-x64.exe         (NSIS installer)
└── win-unpacked/                                    (Unpacked files for testing)
```

## File Sizes

- **Portable .exe**: ~150-200 MB (includes full Electron runtime)
- **NSIS Installer**: ~150-200 MB (compressed installer)
- **Installed size**: ~200-250 MB

## External Dependencies

Users will still need to install **cloudflared** separately:

### Cloudflared Installation Options

**Option 1: Direct Download**
- Download from: https://github.com/cloudflare/cloudflared/releases
- Install `cloudflared-windows-amd64.msi`

**Option 2: Package Managers**
```bash
# Using winget
winget install cloudflare.cloudflared

# Using Chocolatey
choco install cloudflared
```

The application includes:
- ✅ Cloudflared installation checker
- ✅ Installation guide (built-in help)
- ✅ Download links in diagnostics tab

## Distribution

### For End Users

**Portable Version (Recommended):**
1. Download `Cloudflare Tunnel Manager-1.0.0-Portable.exe`
2. Place it in any folder (e.g., Desktop, Documents)
3. Double-click to run
4. No installation needed!

**Installer Version:**
1. Download `Cloudflare Tunnel Manager-1.0.0-x64.exe`
2. Run the installer
3. Follow installation wizard
4. Launch from Start Menu or Desktop shortcut

### What Users Need to Know

📋 **Requirements:**
- ✅ Windows 10/11 (64-bit)
- ✅ Cloudflared installed (app will guide them)
- ✅ Pre-configured Cloudflare tunnel

## Testing the Build

After building, test the executable:

1. **Close any running instances** of the app
2. **Navigate to the dist folder**
3. **Run the portable exe** or install using the NSIS installer
4. **Verify all features work:**
   - Connection tab loads
   - Diagnostics tab functions
   - Help guides open
   - Settings are saved

## Troubleshooting

### Build Fails

**Issue:** `electron-builder not found`
**Solution:** Run `npm install` to install dependencies

**Issue:** `Icon file not found`
**Solution:** Create `build/icon.png` (256x256 PNG) or remove icon reference

### Large File Size

The ~150-200 MB size is normal for Electron apps because they include:
- Chromium browser engine (~100 MB)
- Node.js runtime (~20 MB)
- Your application code (~1 MB)

To reduce size:
- ✅ Already using maximum compression
- ✅ Already using asar packaging
- ✅ Already excluding development files
- ✅ This is as small as it gets for a standalone Electron app

### Antivirus Warnings

Some antivirus software may flag the executable as suspicious (false positive):
- This is common with unsigned executables
- Solution: Sign the executable with a code signing certificate
- Or: Users can add an exception in their antivirus

## Code Signing (Optional)

For production distribution, consider code signing to avoid antivirus warnings:

1. Purchase a code signing certificate
2. Configure in package.json:

```json
"win": {
  "certificateFile": "path/to/certificate.pfx",
  "certificatePassword": "password"
}
```

## Continuous Integration (Optional)

You can automate builds using GitHub Actions or similar CI/CD tools.

Example GitHub Actions workflow:
- Build on every release tag
- Upload artifacts automatically
- Sign executables in CI

## Advanced Configuration

All build settings are in `package.json` under the `"build"` section.

For more options, see: https://www.electron.build/

## Summary

✅ **Portable exe** = Best for quick distribution, no installation
✅ **NSIS installer** = Best for professional deployment
✅ Both options are **standalone** (no Node.js installation required)
⚠️ Users must still install **cloudflared separately**
