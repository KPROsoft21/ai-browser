const Anthropic = require('@anthropic-ai/sdk');

class Agent {
  constructor(mainWindow) {
    this.mainWindow = mainWindow;
    this.stopped = false;
    this.running = false;
    this.client = null;
  }

  getClient() {
    if (!process.env.ANTHROPIC_API_KEY) return null;
    if (!this.client) {
      this.client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    }
    return this.client;
  }

  stop() {
    this.stopped = true;
    if (this.running) this.sendStatus('Stopped', 'stopped');
  }

  sendStatus(message, type = 'thinking') {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send('ai-status', { message, type });
    }
  }

  async waitForLoad(webContents, timeout = 5000) {
    return new Promise((resolve) => {
      if (!webContents.isLoading()) { setTimeout(resolve, 200); return; }
      const timer = setTimeout(resolve, timeout);
      webContents.once('did-stop-loading', () => {
        clearTimeout(timer);
        setTimeout(resolve, 400);
      });
    });
  }

  async getPageContext(webContents) {
    try {
      return await webContents.executeJavaScript(`
        (() => {
          const seen = new Set();
          const elements = [];
          const sel = 'a[href], button, input, select, textarea, [role="button"], [role="link"], [role="menuitem"], [role="option"], [role="tab"], [role="checkbox"], [role="radio"], [role="searchbox"], [contenteditable="true"]';

          document.querySelectorAll(sel).forEach((el, rawIdx) => {
            const rect = el.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;

            const text = [
              el.innerText,
              el.value,
              el.placeholder,
              el.getAttribute('aria-label'),
              el.getAttribute('title'),
              el.getAttribute('alt'),
              el.getAttribute('name'),
              el.getAttribute('data-testid'),
            ].filter(Boolean).join(' ').replace(/\\s+/g, ' ').trim().slice(0, 120);

            const key = \`\${el.tagName}|\${el.type}|\${Math.round(rect.x)}|\${Math.round(rect.y)}\`;
            if (seen.has(key)) return;
            seen.add(key);

            elements.push({
              i: rawIdx,
              tag: el.tagName.toLowerCase(),
              type: el.type || '',
              text: text || '(no text)',
              href: el.href ? el.href.slice(0, 80) : '',
              visible: rect.top >= -100 && rect.top < window.innerHeight + 100,
            });
          });

          return {
            title: document.title,
            url: location.href,
            elements: elements.slice(0, 120),
          };
        })()
      `);
    } catch {
      return { title: 'Page', url: webContents.getURL(), elements: [] };
    }
  }

  async clickElement(webContents, index) {
    return webContents.executeJavaScript(`
      (() => {
        const sel = 'a[href], button, input, select, textarea, [role="button"], [role="link"], [role="menuitem"], [role="option"], [role="tab"], [role="checkbox"], [role="radio"], [role="searchbox"], [contenteditable="true"]';
        const el = document.querySelectorAll(sel)[${Number(index)}];
        if (!el) return 'Element not found';
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        el.focus();
        if (el.tagName === 'A' && el.href && !el.href.startsWith('javascript')) {
          window.location.href = el.href;
        } else {
          el.click();
        }
        return 'clicked';
      })()
    `);
  }

  async typeText(webContents, index, text, pressEnter) {
    const indexStr = index !== undefined ? `document.querySelectorAll('a[href], button, input, select, textarea, [role="button"], [role="link"], [role="menuitem"], [role="option"], [role="tab"], [role="checkbox"], [role="radio"], [role="searchbox"], [contenteditable="true"]')[${Number(index)}]` : 'document.activeElement';
    return webContents.executeJavaScript(`
      (() => {
        const el = ${indexStr};
        if (!el) return 'Element not found';
        el.scrollIntoView({ block: 'center' });
        el.focus();

        // Handle contentEditable
        if (el.contentEditable === 'true') {
          el.innerText = ${JSON.stringify(text)};
          el.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          // Use native setter to bypass React synthetic events
          const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value') ||
                               Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value');
          if (nativeSetter && nativeSetter.set) {
            nativeSetter.set.call(el, ${JSON.stringify(text)});
          } else {
            el.value = ${JSON.stringify(text)};
          }
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }

        if (${pressEnter ? 'true' : 'false'}) {
          const opts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true };
          el.dispatchEvent(new KeyboardEvent('keydown', opts));
          el.dispatchEvent(new KeyboardEvent('keypress', opts));
          el.dispatchEvent(new KeyboardEvent('keyup', opts));
          el.closest('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        }
        return 'typed';
      })()
    `);
  }

  async executeCommand(command, webContents) {
    const client = this.getClient();
    if (!client) {
      this.sendStatus('Set ANTHROPIC_API_KEY in your .env file to use AI', 'error');
      return;
    }
    if (this.running) return;

    this.running = true;
    this.stopped = false;
    this.sendStatus(`Thinking about: "${command}"`, 'thinking');

    const tools = [
      {
        name: 'navigate',
        description: 'Navigate the browser to a URL',
        input_schema: {
          type: 'object',
          properties: { url: { type: 'string', description: 'Full URL (include https://)' } },
          required: ['url'],
        },
      },
      {
        name: 'get_page',
        description: 'Get the current page title, URL, and all interactive elements with their numeric indices. Call this before clicking or typing so you know which index to use.',
        input_schema: { type: 'object', properties: {} },
      },
      {
        name: 'click',
        description: 'Click an element by its numeric index from get_page results',
        input_schema: {
          type: 'object',
          properties: {
            index: { type: 'integer', description: 'Element index (i) from get_page output' },
            reason: { type: 'string', description: 'What you are clicking (shown to user)' },
          },
          required: ['index', 'reason'],
        },
      },
      {
        name: 'type',
        description: 'Type text into an input field. Optionally specify element index to focus it first.',
        input_schema: {
          type: 'object',
          properties: {
            text: { type: 'string', description: 'Text to type' },
            index: { type: 'integer', description: 'Optional: element index to click/focus before typing' },
            press_enter: { type: 'boolean', description: 'Press Enter after typing to submit' },
          },
          required: ['text'],
        },
      },
      {
        name: 'scroll',
        description: 'Scroll the page to reveal more content',
        input_schema: {
          type: 'object',
          properties: {
            direction: { type: 'string', enum: ['up', 'down'] },
            amount: { type: 'integer', description: 'Pixels to scroll (default: 400)' },
          },
          required: ['direction'],
        },
      },
      {
        name: 'wait',
        description: 'Wait for page to load or for content to appear after an action',
        input_schema: {
          type: 'object',
          properties: { ms: { type: 'integer', description: 'Milliseconds to wait (100–3000)' } },
          required: ['ms'],
        },
      },
      {
        name: 'done',
        description: 'Mark the task as complete or report that it cannot be done',
        input_schema: {
          type: 'object',
          properties: {
            message: { type: 'string', description: 'Summary for the user' },
            success: { type: 'boolean' },
          },
          required: ['message', 'success'],
        },
      },
    ];

    const system = `You are an AI agent that controls a real web browser to complete tasks for the user.

Guidelines:
- Always call get_page first to see what's on screen, then act based on what you find
- Use element indices (i) from get_page output — they refer to the real DOM elements
- After clicking a link or navigating, call get_page again to see the updated page
- For logins: find username field → type → find password field → type → click submit/login
- For searches: find the search box → type query → press Enter (or click search button)
- For forms: fill each field in order, then submit
- If something doesn't work, try scrolling to find more elements, or try get_page again
- Be concise in your reasoning; act efficiently
- Call done when finished or when you genuinely cannot proceed`;

    const messages = [
      {
        role: 'user',
        content: `Task: ${command}\n\nCurrent page: ${webContents.getURL()}`,
      },
    ];

    let iter = 0;
    const MAX = 30;

    while (!this.stopped && iter < MAX) {
      iter++;

      let response;
      try {
        response = await client.messages.create({
          model: 'claude-sonnet-4-6',
          max_tokens: 4096,
          system,
          tools,
          messages,
        });
      } catch (err) {
        this.sendStatus(`API error: ${err.message}`, 'error');
        break;
      }

      messages.push({ role: 'assistant', content: response.content });

      if (response.stop_reason === 'end_turn') {
        const text = response.content.find((c) => c.type === 'text')?.text || 'Done.';
        this.sendStatus(text.slice(0, 120), 'done');
        break;
      }

      if (response.stop_reason !== 'tool_use') break;

      const results = [];

      for (const block of response.content) {
        if (block.type !== 'tool_use') continue;
        if (this.stopped) break;

        const { id, name, input } = block;
        let result = '';

        try {
          switch (name) {
            case 'navigate': {
              this.sendStatus(`Navigating to ${input.url}`, 'action');
              await webContents.loadURL(input.url);
              await this.waitForLoad(webContents);
              result = `Navigated to ${webContents.getURL()}`;
              break;
            }
            case 'get_page': {
              this.sendStatus('Reading page...', 'action');
              const ctx = await this.getPageContext(webContents);
              const lines = ctx.elements.map(
                (e) =>
                  `[${e.i}] <${e.tag}${e.type ? ` type="${e.type}"` : ''}> ${e.text}${e.href ? ` (→ ${e.href})` : ''}${e.visible ? '' : ' [off-screen]'}`
              );
              result = `Title: ${ctx.title}\nURL: ${ctx.url}\nElements (${lines.length}):\n${lines.join('\n')}`;
              break;
            }
            case 'click': {
              this.sendStatus(`Clicking: ${input.reason}`, 'action');
              const r = await this.clickElement(webContents, input.index);
              await new Promise((res) => setTimeout(res, 600));
              await this.waitForLoad(webContents, 3000);
              result = `${r} element [${input.index}]`;
              break;
            }
            case 'type': {
              this.sendStatus(`Typing: "${input.text.slice(0, 40)}${input.text.length > 40 ? '…' : ''}"`, 'action');
              const r = await this.typeText(webContents, input.index, input.text, input.press_enter);
              await new Promise((res) => setTimeout(res, 400));
              if (input.press_enter) await this.waitForLoad(webContents, 3000);
              result = r;
              break;
            }
            case 'scroll': {
              const px = input.amount || 400;
              await webContents.executeJavaScript(
                `window.scrollBy({ top: ${input.direction === 'down' ? px : -px}, behavior: 'smooth' })`
              );
              await new Promise((res) => setTimeout(res, 400));
              result = `Scrolled ${input.direction} ${px}px`;
              break;
            }
            case 'wait': {
              const ms = Math.min(Math.max(input.ms || 1000, 100), 3000);
              this.sendStatus(`Waiting for page...`, 'action');
              await new Promise((res) => setTimeout(res, ms));
              result = `Waited ${ms}ms`;
              break;
            }
            case 'done': {
              this.sendStatus(input.message, input.success ? 'done' : 'error');
              this.stopped = true;
              result = 'Task ended';
              break;
            }
            default:
              result = `Unknown tool: ${name}`;
          }
        } catch (err) {
          result = `Error: ${err.message}`;
        }

        results.push({ type: 'tool_result', tool_use_id: id, content: result });
      }

      if (this.stopped) break;
      if (results.length > 0) messages.push({ role: 'user', content: results });
    }

    if (iter >= MAX && !this.stopped) {
      this.sendStatus('Reached step limit — task may be incomplete', 'error');
    }

    this.running = false;
  }
}

module.exports = Agent;
