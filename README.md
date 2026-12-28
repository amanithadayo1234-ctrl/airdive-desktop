# AirDive Desktop for Windows 10/11

**AirDive Desktop** is a Skydive-style voice & vision AI computer-use agent that runs locally on your Windows PC. It sees your screen, draws click-through guidance on top of any Windows app, opens programs, and controls your real mouse and keyboard while you watch.

## Features

- **Real Windows Mouse, Keyboard & App Control:** Smooth DPI-aware cursor gliding, left/right/double click, drag-and-drop, scroll wheel, Unicode typing, Windows shortcuts (`Ctrl+L`, `Alt+Tab`, `Win+D`, etc.), and native app/folder/URL launching via a low-latency Win32 worker (zero C++ build tools required).
- **Floating Command Bar (`Ctrl + Space`):** Always-on-top glass pill floating at the top center of your monitor. Speak (`Alt + D`) or type commands from inside any app.
- **Click-Through Visual Overlay (`Guide` Mode):** Draws spotlight circles, curved arrows, and dismissible color sticky notes right over Chrome, Excel, VS Code, Photoshop, or Windows Settings while you click straight through underneath.
- **Instant Safety & Takeover Controls:**
  - **Physical Mouse Priority:** Move your real mouse while AirDive is acting and it immediately yields control.
  - **Global Emergency Stop:** Press **`Ctrl + Shift + X`** from any app (or tap **`Esc` twice** inside the bar).
  - **Safeguard Review Checkpoints:** Automatically pauses and asks **Approve Once / Deny & Stop** before sending messages, deleting files permanently, or submitting payments.
  - **Privacy Redaction Masks:** Shield passwords or private sidebars—active zones are painted solid black locally before frames are sent to any AI model.
- **Multi-Provider AI Support:**
  - **Google Gemini** (`gemini-helium` / `gemini-3.5-flash-lite`)
  - **OpenAI** (`gpt-4.1` / `gpt-4.1-mini`)
  - **Local / Offline Ollama** (`llama3.2-vision`, `qwen2.5vl`, `gemma3`, etc.)
  - **Instant Zero-Key Commands:** Try `open notepad`, `open chrome`, `open downloads`, `open youtube.com`, `note Hello world`, `press win+d`, or `clear` immediately before adding an API key.

## Quick Start on Windows 10 / 11

### Option 1: Download the Pre-Built Windows `.exe`
1. Open the **Actions** tab in this GitHub repository.
2. Click the latest **Build Windows Installer** run.
3. Download the **`AirDive-Windows-x64`** artifact—it includes both:
   - `AirDive-1.0.0-x64-nsis.exe` (standard Windows installer with Start Menu & Desktop shortcut)
   - `AirDive-1.0.0-x64-portable.exe` (run immediately without installing)

### Option 2: Run From Source (Node.js 20+)
```powershell
git clone https://github.com/amanithadayo1234-ctrl/airdive-desktop.git
cd airdive-desktop
npm install
npm start
```

To build your own `.exe` installer locally on Windows:
```powershell
npm run build:win
```

## Global Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl + Space` | Show / hide and focus the floating AirDive bar |
| `Ctrl + Shift + X` | **Emergency Stop** — immediately halt mouse/keyboard control |
| `Ctrl + Shift + G` | Toggle between **Guide** (draw-only) and **Act** (full control) |
| `Alt + D` | Toggle voice microphone while bar is focused |
| `Esc` ×2 | Quick halt while AirDive is active |

## First Setup
1. Launch **AirDive** — the sleek pill appears at the top center of your screen (and lives in your Windows System Tray).
2. Test instant local control right away: type `open notepad` or `note Hello from AirDive` and hit Enter.
3. Click the **Settings (gear)** icon on the right side of the bar to add your **Gemini API key**, **OpenAI API key**, or local **Ollama** model.
4. Start in **Guide** mode (or **Deliberate** cursor speed) while getting comfortable!
