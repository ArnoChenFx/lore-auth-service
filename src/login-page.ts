/**
 * login-page.ts — Lore 系统浏览器认证页面
 *
 * 页面不保存 Token、不设置登录 Cookie，也不向桌面应用做自定义协议回调。提交成功后
 * 只批准一次短期会话，Lore Client 会通过 gRPC 轮询领取 JWT。
 */

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

interface LocalizedText {
  en: string;
  zh: string;
}

function pageShell(title: LocalizedText, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="description" content="Lore Remote Identity browser session authorization">
  <title>${escapeHtml(title.en)} · Lore Auth</title>
  <script>
    // 首次访问跟随系统主题；用户手动选择后优先恢复本地偏好。
    (function restoreTheme() {
      const savedTheme = localStorage.getItem('lore_auth_theme');
      const systemTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      document.documentElement.dataset.theme =
        savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : systemTheme;
    })();
  </script>
  <style>
    :root {
      color-scheme: light;
      --bg: #f4f6f9;
      --bg-accent: radial-gradient(circle at 50% 0%, rgba(33, 86, 216, 0.06), transparent 62%);
      --panel: #ffffff;
      --panel-muted: #f7f8fa;
      --panel-hover: #eef1f6;
      --ink: #111827;
      --intro: #4b5563;
      --label: #374151;
      --muted: #6b7280;
      --subtle: #9ca3af;
      --line: #e3e7ee;
      --line-strong: #cdd4df;
      --input-bg: #f9fafb;
      --input-focus: #ffffff;
      --input-hover: #9aa5b6;
      --accent: #2156d8;
      --accent-strong: #1945b5;
      --button-ink: #ffffff;
      --focus-accent: #2156d8;
      --focus: rgba(33, 86, 216, 0.2);
      --green: #16794c;
      --green-soft: #ecfdf3;
      --green-line: #b7ebd0;
      --red: #c4281c;
      --message-bg: #fef2f2;
      --message-line: #f6c4c0;
      --message-text: #991b1b;
      --footer: #6b7280;
      --shadow: 0 1px 2px rgba(15, 23, 42, 0.04), 0 18px 42px rgba(15, 23, 42, 0.08);
      --sans: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
      --mono: ui-monospace, SFMono-Regular, "Cascadia Code", Menlo, Consolas, monospace;
    }
    :root[data-theme="dark"] {
      color-scheme: dark;
      --bg: #0e1014;
      --bg-accent: radial-gradient(circle at 50% 0%, rgba(107, 155, 255, 0.08), transparent 60%);
      --panel: #161920;
      --panel-muted: #1c2029;
      --panel-hover: #232834;
      --ink: #f3f5f8;
      --intro: #b7c0ce;
      --label: #d4dbe6;
      --muted: #939eae;
      --subtle: #677284;
      --line: #272c36;
      --line-strong: #39404f;
      --input-bg: #12151b;
      --input-focus: #161a22;
      --input-hover: #535d70;
      --accent: #6b9bff;
      --accent-strong: #87afff;
      --button-ink: #0b1220;
      --focus-accent: #6b9bff;
      --focus: rgba(107, 155, 255, 0.26);
      --green: #69d99c;
      --green-soft: #132920;
      --green-line: #214e3a;
      --red: #f89892;
      --message-bg: #2b1819;
      --message-line: #5b292c;
      --message-text: #fecaca;
      --footer: #7d8798;
      --shadow: 0 1px 2px rgba(0, 0, 0, 0.3), 0 24px 56px rgba(0, 0, 0, 0.42);
    }
    * { box-sizing: border-box; }
    html, body { min-height: 100%; }
    body {
      margin: 0;
      background-color: var(--bg);
      background-image: var(--bg-accent);
      color: var(--ink);
      font-family: var(--sans);
      -webkit-font-smoothing: antialiased;
      display: grid;
      place-items: center;
      padding: 24px;
      transition: background-color 0.2s ease, color 0.2s ease;
    }
    .frame {
      width: min(100%, 456px);
      border: 1px solid var(--line);
      border-radius: 16px;
      overflow: hidden;
      background: var(--panel);
      box-shadow: var(--shadow);
      animation: arrive 0.28s cubic-bezier(0.16, 1, 0.3, 1) both;
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding: 20px 24px;
      border-bottom: 1px solid var(--line);
      background: var(--panel);
    }
    .eyebrow {
      margin: 0 0 4px;
      color: var(--muted);
      font: 600 10px/1.2 var(--mono);
      letter-spacing: 0.14em;
      text-transform: uppercase;
    }
    h1 {
      margin: 0;
      font-size: 19px;
      font-weight: 650;
      letter-spacing: -0.02em;
      line-height: 1.25;
    }
    .header-status {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }
    .live {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 8px;
      border-radius: 999px;
      border: 1px solid var(--green-line);
      background: var(--green-soft);
      color: var(--green);
      font: 600 10px/1 var(--mono);
      letter-spacing: 0.06em;
    }
    .live-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: currentColor;
    }
    .language-toggle, .theme-toggle {
      width: 34px;
      height: 34px;
      padding: 0;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: var(--panel-muted);
      color: var(--muted);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }
    .language-toggle svg, .theme-toggle svg {
      width: 16px;
      height: 16px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.7;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .theme-toggle__icon {
      width: 16px;
      height: 16px;
      display: grid;
      place-items: center;
    }
    .theme-toggle__icon svg { grid-area: 1 / 1; }
    .theme-toggle__sun { display: none; }
    :root[data-theme="dark"] .theme-toggle__moon { display: none; }
    :root[data-theme="dark"] .theme-toggle__sun { display: block; }
    .language-toggle:hover, .theme-toggle:hover {
      background: var(--panel-hover);
      border-color: var(--line-strong);
      color: var(--ink);
    }
    .language-toggle:focus-visible, .theme-toggle:focus-visible {
      outline: 3px solid var(--focus);
      outline-offset: 1px;
    }
    main { padding: 26px 24px 28px; }
    .intro {
      margin: 0 0 22px;
      color: var(--intro);
      font-size: 13.5px;
      line-height: 1.65;
    }
    .field { margin-bottom: 16px; }
    .field:last-of-type { margin-bottom: 22px; }
    label {
      display: block;
      margin: 0 0 7px;
      color: var(--label);
      font-size: 12.5px;
      font-weight: 600;
      letter-spacing: 0.01em;
    }
    .input-wrap { position: relative; }
    input[type="text"], input[type="password"] {
      width: 100%;
      height: 44px;
      border: 1px solid var(--line-strong);
      border-radius: 10px;
      outline: 0;
      background: var(--input-bg);
      color: var(--ink);
      padding: 0 13px;
      font: 14px/1.2 var(--sans);
      transition: border-color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease;
    }
    .input-wrap--password input { padding-right: 44px; }
    input[type="text"]:hover, input[type="password"]:hover { border-color: var(--input-hover); }
    input[type="text"]:focus, input[type="password"]:focus {
      border-color: var(--focus-accent);
      box-shadow: 0 0 0 3px var(--focus);
      background: var(--input-focus);
    }
    input:-webkit-autofill,
    input:-webkit-autofill:hover {
      -webkit-text-fill-color: var(--ink);
      -webkit-box-shadow: 0 0 0 1000px var(--input-bg) inset;
      caret-color: var(--ink);
    }
    input:-webkit-autofill:focus {
      -webkit-text-fill-color: var(--ink);
      -webkit-box-shadow: 0 0 0 1000px var(--input-focus) inset;
      caret-color: var(--ink);
    }
    .password-toggle {
      position: absolute;
      right: 6px;
      top: 50%;
      transform: translateY(-50%);
      width: 32px;
      height: 32px;
      padding: 0;
      border: 0;
      border-radius: 7px;
      background: transparent;
      color: var(--muted);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: background-color 0.15s ease, color 0.15s ease;
    }
    .password-toggle:hover { background: var(--panel-hover); color: var(--ink); }
    .password-toggle:focus-visible { outline: 2px solid var(--focus-accent); outline-offset: 1px; }
    .password-toggle svg {
      width: 17px;
      height: 17px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.75;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .password-toggle .eye-off { display: none; }
    .password-toggle[aria-pressed="true"] .eye-on { display: none; }
    .password-toggle[aria-pressed="true"] .eye-off { display: block; }
    .btn-submit {
      width: 100%;
      height: 44px;
      border: 1px solid transparent;
      border-radius: 10px;
      background: var(--accent);
      color: var(--button-ink);
      font: 600 14px/1 var(--sans);
      letter-spacing: 0.01em;
      cursor: pointer;
      transition: background-color 0.15s ease, transform 0.08s ease;
    }
    .btn-submit:hover { background: var(--accent-strong); }
    .btn-submit:active { transform: translateY(1px); }
    .btn-submit:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }
    .message {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      margin: 0 0 18px;
      padding: 12px 13px;
      border: 1px solid var(--message-line);
      border-radius: 10px;
      background: var(--message-bg);
      color: var(--message-text);
      font-size: 13px;
      line-height: 1.5;
    }
    .message svg {
      width: 17px;
      height: 17px;
      flex-shrink: 0;
      margin-top: 1px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.85;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .status-view {
      padding: 10px 4px 6px;
      text-align: center;
    }
    .status-icon {
      width: 56px;
      height: 56px;
      margin: 0 auto 18px;
      border-radius: 50%;
      display: grid;
      place-items: center;
    }
    .status-icon--success {
      border: 1px solid var(--green-line);
      background: var(--green-soft);
      color: var(--green);
    }
    .status-icon--error {
      border: 1px solid var(--message-line);
      background: var(--message-bg);
      color: var(--red);
    }
    .status-icon svg {
      width: 26px;
      height: 26px;
      fill: none;
      stroke: currentColor;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .status-view h2 {
      margin: 0 0 10px;
      font-size: 19px;
      font-weight: 650;
      letter-spacing: -0.02em;
    }
    .status-view p {
      margin: 0;
      color: var(--muted);
      font-size: 13.5px;
      line-height: 1.65;
    }
    footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 13px 24px;
      border-top: 1px solid var(--line);
      background: var(--panel-muted);
      color: var(--footer);
      font: 500 10.5px/1.3 var(--mono);
      letter-spacing: 0.05em;
    }
    @keyframes arrive {
      from { opacity: 0; transform: translateY(8px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @media (prefers-reduced-motion: reduce) {
      .frame { animation: none; }
      * { transition: none !important; }
    }
    @media (max-width: 440px) {
      body { padding: 14px; }
      header, main, footer { padding-inline: 18px; }
      .live { display: none; }
    }
  </style>
</head>
<body>
  <section class="frame" aria-labelledby="page-title">
    <header>
      <div>
        <p class="eyebrow">Lore Remote Identity</p>
        <h1 id="page-title" data-en="${escapeHtml(title.en)}" data-zh="${escapeHtml(title.zh)}">${escapeHtml(title.en)}</h1>
      </div>
      <div class="header-status">
        <span class="live"><span class="live-dot" aria-hidden="true"></span>SECURE</span>
        <button id="languageToggle" class="language-toggle" type="button" aria-label="切换为中文">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9"></circle>
            <path d="M3 12h18M12 3c2.4 2.5 3.6 5.5 3.6 9s-1.2 6.5-3.6 9c-2.4-2.5-3.6-5.5-3.6-9S9.6 5.5 12 3z"></path>
          </svg>
        </button>
        <button id="themeToggle" class="theme-toggle" type="button" aria-label="Switch to dark mode" aria-pressed="false">
          <span class="theme-toggle__icon" aria-hidden="true">
            <svg class="theme-toggle__moon" viewBox="0 0 24 24">
              <path d="M20 15.2A8.5 8.5 0 0 1 8.8 4a8.5 8.5 0 1 0 11.2 11.2z"></path>
            </svg>
            <svg class="theme-toggle__sun" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="3.5"></circle>
              <path d="M12 2.5v2M12 19.5v2M4.8 4.8l1.4 1.4M17.8 17.8l1.4 1.4M2.5 12h2M19.5 12h2M4.8 19.2l1.4-1.4M17.8 6.2l1.4-1.4"></path>
            </svg>
          </span>
        </button>
      </div>
    </header>
    <main>${body}</main>
    <footer><span>AUTHN / BROWSER SESSION</span><span>JWT · RS256</span></footer>
  </section>
  <script>
    // 认证页默认使用英文，仅在用户主动切换后恢复中文偏好。
    const languageKey = 'lore_auth_language';
    const themeKey = 'lore_auth_theme';
    const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
    const savedLanguage = localStorage.getItem(languageKey);
    let currentLanguage = savedLanguage === 'zh' ? 'zh' : 'en';

    // 同步主题按钮图标和无障碍文本；按钮描述下一步将执行的动作。
    function syncThemeToggle() {
      const isDark = document.documentElement.dataset.theme === 'dark';
      const label = currentLanguage === 'zh'
        ? (isDark ? '切换为亮色模式' : '切换为暗色模式')
        : (isDark ? 'Switch to light mode' : 'Switch to dark mode');
      const toggle = document.getElementById('themeToggle');
      toggle.setAttribute('aria-label', label);
      toggle.setAttribute('title', label);
      toggle.setAttribute('aria-pressed', String(isDark));
    }

    function syncPasswordToggle() {
      const toggle = document.getElementById('passwordToggle');
      if (!toggle) return;
      const visible = toggle.getAttribute('aria-pressed') === 'true';
      const label = currentLanguage === 'zh'
        ? (visible ? '隐藏密码' : '显示密码')
        : (visible ? 'Hide password' : 'Show password');
      toggle.setAttribute('aria-label', label);
      toggle.setAttribute('title', label);
    }

    /**
     * 文案直接存放在受服务端转义的数据属性中，不执行任何动态 HTML，
     * 从而在支持即时切换的同时避免把错误信息或用户名解释为标记。
     */
    function applyLanguage() {
      document.documentElement.lang = currentLanguage === 'zh' ? 'zh-CN' : 'en';
      document.querySelectorAll('[data-en][data-zh]').forEach(element => {
        element.textContent = element.dataset[currentLanguage];
      });
      const pageTitle = document.getElementById('page-title').dataset[currentLanguage];
      document.title = pageTitle + ' · Lore Auth';
      const toggle = document.getElementById('languageToggle');
      const label = currentLanguage === 'zh' ? 'Switch to English' : '切换为中文';
      toggle.setAttribute('aria-label', label);
      toggle.setAttribute('title', label);
      syncThemeToggle();
      syncPasswordToggle();
    }

    document.getElementById('languageToggle').addEventListener('click', function() {
      currentLanguage = currentLanguage === 'zh' ? 'en' : 'zh';
      localStorage.setItem(languageKey, currentLanguage);
      applyLanguage();
    });

    // 手动切换后保存偏好；未手动选择时继续响应操作系统主题变化。
    document.getElementById('themeToggle').addEventListener('click', function() {
      const nextTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = nextTheme;
      localStorage.setItem(themeKey, nextTheme);
      syncThemeToggle();
    });
    systemTheme.addEventListener('change', function(event) {
      if (localStorage.getItem(themeKey)) return;
      document.documentElement.dataset.theme = event.matches ? 'dark' : 'light';
      syncThemeToggle();
    });

    const passwordToggle = document.getElementById('passwordToggle');
    if (passwordToggle) {
      passwordToggle.addEventListener('click', function() {
        const input = document.getElementById('password');
        const nextVisible = input.type === 'password';
        input.type = nextVisible ? 'text' : 'password';
        passwordToggle.setAttribute('aria-pressed', String(nextVisible));
        syncPasswordToggle();
      });
    }
    applyLanguage();
  </script>
</body>
</html>`;
}

export interface LoginPageOptions {
  sessionCode: string;
  clientState: string;
  error?: LocalizedText;
}

export function renderLoginPage(options: LoginPageOptions): string {
  const error = options.error
    ? `<div class="message" role="alert"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 8v5M12 16.5h.01"></path></svg><span data-en="${escapeHtml(options.error.en)}" data-zh="${escapeHtml(options.error.zh)}">${escapeHtml(options.error.en)}</span></div>`
    : "";
  return pageShell(
    { en: "Authorize Lore Client", zh: "授权 Lore Client" },
    `<p class="intro" data-en="Sign in with your registered Lore account to approve this desktop session. Your credentials are sent only to the authentication service." data-zh="使用已注册的 Lore 账号批准本次桌面登录。凭据只会提交给认证服务。">Sign in with your registered Lore account to approve this desktop session. Your credentials are sent only to the authentication service.</p>
    ${error}
    <form method="post" action="/auth/session/approve">
      <input type="hidden" name="session_code" value="${escapeHtml(options.sessionCode)}">
      <input type="hidden" name="client_state" value="${escapeHtml(options.clientState)}">
      <div class="field">
        <label for="username" data-en="Username" data-zh="用户名">Username</label>
        <div class="input-wrap">
          <input id="username" name="username" type="text" required maxlength="128"
                 autocomplete="username" autofocus>
        </div>
      </div>
      <div class="field">
        <label for="password" data-en="Password" data-zh="密码">Password</label>
        <div class="input-wrap input-wrap--password">
          <input id="password" name="password" type="password" required maxlength="1024"
                 autocomplete="current-password">
          <button id="passwordToggle" class="password-toggle" type="button" aria-label="Show password" aria-pressed="false">
            <svg class="eye-on" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"></path>
              <circle cx="12" cy="12" r="2.8"></circle>
            </svg>
            <svg class="eye-off" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 3l18 18M10.6 10.6a2.5 2.5 0 0 0 3.5 3.5M9.9 5.2A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a16.8 16.8 0 0 1-3.3 4.3M6.3 6.3A17.6 17.6 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 4-.8"></path>
            </svg>
          </button>
        </div>
      </div>
      <button class="btn-submit" type="submit" data-en="Approve and sign in" data-zh="批准并登录">Approve and sign in</button>
    </form>`,
  );
}

export function renderLoginSuccess(username: string): string {
  return pageShell(
    { en: "Authentication complete", zh: "认证完成" },
    `<div class="status-view">
      <div class="status-icon status-icon--success" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path d="M5 13l4.2 4.2L19 7.5"></path>
        </svg>
      </div>
      <h2 data-en="Account ${escapeHtml(username)} authorized" data-zh="账号 ${escapeHtml(username)} 已授权">Account ${escapeHtml(username)} authorized</h2>
      <p data-en="Lore Client is receiving the secure credential. You may close this page." data-zh="Lore Client 正在领取安全凭据，现在可以关闭此页面。">Lore Client is receiving the secure credential. You may close this page.</p>
    </div>`,
  );
}

export function renderInvalidSession(
  message: LocalizedText = {
    en: "The authentication session is invalid or has expired. Return to Lore Client and try again.",
    zh: "登录会话无效或已经过期，请返回 Lore Client 重试。",
  },
): string {
  return pageShell(
    { en: "Session unavailable", zh: "会话不可用" },
    `<div class="status-view">
      <div class="status-icon status-icon--error" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="9"></circle>
          <path d="M12 8v5M12 16.5h.01"></path>
        </svg>
      </div>
      <h2 data-en="Authentication cannot continue" data-zh="无法继续认证">Authentication cannot continue</h2>
      <p data-en="${escapeHtml(message.en)}" data-zh="${escapeHtml(message.zh)}">${escapeHtml(message.en)}</p>
    </div>`,
  );
}
