# AI Browser

An AI-powered desktop web browser built with Electron and Claude. Type a natural language command and the AI agent navigates, clicks, types, and scrolls on your behalf.

![AI Browser screenshot](screenshots/screenshot.png)

## Features

- **AI agent** — describe a task in plain English and Claude completes it autonomously (up to 30 steps)
- **Multi-tab** browsing with favicons, loading indicators, and keyboard shortcuts
- **Unified address / AI bar** — press Enter to navigate, Ctrl+Enter to invoke the AI
- **Side panels** for browsing History and Bookmarks with search
- **Search engine picker** — Google, Bing, DuckDuckGo, or Brave
- Dark theme with native macOS traffic-light buttons

## Requirements

- [Node.js](https://nodejs.org) 18+
- An [Anthropic API key](https://console.anthropic.com)

## Getting started

```bash
# Install dependencies
npm install

# Add your API key
cp .env.example .env
# Edit .env and set ANTHROPIC_API_KEY=sk-ant-...

# Launch
npm start
```

## Usage

| Action | How |
|---|---|
| Navigate | Type a URL or search term → Enter |
| Ask AI | Type a task in the address bar → Ctrl+Enter |
| New tab | Ctrl+T or click + |
| Close tab | Ctrl+W |
| Stop AI | Click the stop button in the status toast |

**Example AI commands**
- `go to github.com and star the electron repo`
- `search for the latest iPhone on amazon and show me the price`
- `open reddit and find the top post in r/programming`

## Stack

- [Electron](https://www.electronjs.org) — desktop shell
- [Claude claude-sonnet-4-6](https://anthropic.com) — AI agent via the Anthropic SDK
- Vanilla JS / HTML / CSS — no frontend framework

## License

MIT
