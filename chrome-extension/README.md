# NEXUS Chrome New Tab Extension (Manifest V3)

This separate Manifest V3 extension replaces Chrome's default New Tab page with your NEXUS workspace.

## Security Model
- Stores only the HTTPS URL of your deployed NEXUS web app in `chrome.storage.local`.
- Never stores passwords, OAuth secrets, or Gemini API keys.
- Authentication is handled directly inside your NEXUS Firebase session.

## Installation (Developer Mode)
1. Open `chrome://extensions` in Google Chrome.
2. Enable **Developer mode** in the top right.
3. Click **Load unpacked** and select this `chrome-extension/` folder.
4. Open a new tab, paste your deployed NEXUS URL, and click **Connect Workspace**.
