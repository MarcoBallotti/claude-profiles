## Your accounts. Your machine.

Open **Settings → Updates** on macOS to check for launcher updates and refresh custom Dock copies from the installed Claude Desktop app. Running profiles ask for confirmation before restarting.

- Profile manager and system tray for Claude Desktop and Claude Code.
- Native launch plans for macOS, Windows and Linux.
- Existing personal setup preserved; automatic migration from the original macOS app.
- Selective preference copying, import in place, and non-destructive remove/restore.
- Local-only renderer, no telemetry, no credential extraction.

Download the archive or installer for your architecture. macOS: DMG or ZIP. Windows: setup or portable EXE. Linux: AppImage or DEB. `SHA256SUMS.txt` lists archive checksums.

On macOS, copy Claude Profiles to a writable Applications folder. After the first installation, the app checks the GitHub `main-builds` pre-release for successful Apple Silicon and Intel builds. Click the cloud button at the bottom of the sidebar to download, install and restart. Hover or focus it to see progress and the estimated time remaining.

On macOS, **Profile icon** replaces **Color**. Saved icons appear in the sidebar and profile header. To use them in the Dock too, enable **Use this icon and a custom name in the Dock**. Choose a Dock name and preview the original Claude icon or a colored background in the grid. Select **Custom** for a color picker with a live preview. When you reopen that profile, the launcher uses a locally signed copy of Claude Desktop. macOS may ask you to sign in again. The launcher rebuilds the copy when your installed Claude Desktop changes.

**Preview limitations:** builds and core tests run on native CI runners. Interactive sign-in and multi-instance compatibility have not been verified with every Claude version and installation channel. Desktop profile separation is an experimental compatibility mechanism, not a stable Anthropic API. Desktop and CLI require separate first-time logins. Linux Desktop availability follows the official Ubuntu/Debian beta. Builds are not Apple-notarized or Windows code-signed.

Please report compatibility findings with your OS, Claude version and installation channel, without including account credentials or private logs.
