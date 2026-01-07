# Cloudflare Personal Tunnel GUI

A Windows GUI application for managing Cloudflare tunnels with automatic RDP connection handling.

## Features

- Start Cloudflare tunnels with a simple GUI
- Automatically launch RDP when tunnel is established
- Auto-close tunnel when RDP session ends
- Save last used tunnel hostname
- DNS verification to ensure hostname points to Cloudflare
- Cloudflared installation checker
- Real-time process monitoring

## Prerequisites

- **Windows OS** (required for RDP functionality)
- **Node.js** (v16 or later)
- **Cloudflared** must be installed and available in PATH
  - Download from: https://github.com/cloudflare/cloudflared/releases
- **Cloudflare Tunnel** already configured (see setup guide below)

## Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/yourusername/cloudflare-personal-tunnel-gui.git
   cd cloudflare-personal-tunnel-gui
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Run the application:
   ```bash
   npm start
   ```

## Building Standalone Executables

This application can be built as a **completely standalone .exe** with no external dependencies (except cloudflared).

### Quick Build

**Portable Executable (Single .exe file):**
```bash
npm run build-portable
```

**Traditional Installer:**
```bash
npm run build-installer
```

**Both:**
```bash
npm run build
```

### Output

Builds are created in the `dist/` folder:
- `Cloudflare Tunnel Manager-1.0.0-Portable.exe` - Standalone portable app (~150-200 MB)
- `Cloudflare Tunnel Manager-1.0.0-x64.exe` - NSIS installer

### What's Included

The standalone executable includes:
- ✅ Electron runtime + Chromium
- ✅ Node.js runtime
- ✅ All application code and UI
- ✅ No installation of Node.js required
- ⚠️ Users still need to install cloudflared separately (app includes installation guide)

📖 **For detailed build instructions, see [BUILD.md](BUILD.md)**

## Usage

1. **Launch the application**
2. **Connection Tab:**
   - Enter your Cloudflare tunnel hostname (e.g., `username-business.biztechro.com`)
   - Click "Connect"
   - The tunnel will start and RDP will automatically launch
   - When you close the RDP session, the tunnel will automatically close

3. **Diagnostics Tab:**
   - Check if cloudflared is installed
   - Verify DNS points to Cloudflare IP ranges
   - Monitor running processes (cloudflared and RDP)

## Configuration

The application saves your last used hostname to:
```
C:\Users\<username>\AppData\Roaming\cloudflare-tunnel-gui\config.json
```

## Cloudflare Tunnel Setup

This application requires a pre-configured Cloudflare tunnel. Here's a summary of the setup process:

### Prerequisites
- Cloudflare account with a domain
- RDP enabled on the remote PC

### Initial Setup Steps

1. **Create Tunnel in Cloudflare Zero Trust:**
   - Navigate to Zero Trust → Networks → Tunnels
   - Create a Tunnel, select Cloudflared
   - Name it (e.g., `username-business-RDP`)
   - Download MSI installer

2. **Configure Public Hostname:**
   - Subdomain: `username-business`
   - Domain: `yourdomain.com`
   - Service Type: RDP
   - URL: `localhost:3389`

3. **Setup Access Policy:**
   - Go to Access → Applications
   - Add Self-Hosted application
   - Configure allowed emails
   - Set session duration (e.g., 6 hours)

4. **Install Cloudflared:**
   - Install MSI on both remote and client PCs
   - Run the provided command on the remote PC

5. **Use This GUI:**
   - Launch this application on the client PC
   - Enter your tunnel hostname
   - Connect and enjoy!

## Troubleshooting

### Cloudflared not found
- Ensure cloudflared is installed
- Verify it's in your system PATH
- Check installation using: `cloudflared --version`

### DNS doesn't resolve to Cloudflare
- Check your DNS settings in Cloudflare dashboard
- Wait for DNS propagation (can take a few minutes)
- Verify the hostname is correct

### RDP doesn't launch
- Ensure the tunnel is established first
- Check that mstsc.exe is available (built into Windows)
- Verify port 3388 is not already in use

### Tunnel disconnects unexpectedly
- Check cloudflared logs in the console (enable DevTools)
- Verify your Cloudflare access policy is active
- Ensure remote PC's cloudflared is running

## Development

### Project Structure
```
cloudflare-personal-tunnel-gui/
├── src/
│   ├── main/           # Electron main process
│   ├── preload/        # Preload scripts (security bridge)
│   └── renderer/       # UI (HTML/CSS/JS)
├── package.json
└── README.md
```

### Enable DevTools
Uncomment this line in `src/main/index.js`:
```javascript
mainWindow.webContents.openDevTools();
```

## Security

This application follows Electron security best practices:
- Context isolation enabled
- Node integration disabled in renderer
- Sandboxing enabled
- Preload script with contextBridge for IPC

## License

MIT License - See LICENSE file for details

## Contributing

Contributions are welcome! Please open an issue or submit a pull request.

## Credits

Built with Electron for managing Cloudflare tunnels and RDP connections.
