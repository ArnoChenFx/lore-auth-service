/**
 * admin-panel.ts — Browser-based administration console for Lore Auth Service
 *
 * Served at GET /admin. It uses the admin REST endpoints:
 *   POST   /auth/login                          — admin sign-in (access + refresh tokens)
 *   POST   /auth/refresh                        — refresh access token
 *   GET    /admin/users                         — list users
 *   POST   /admin/users                         — create user
 *   DELETE /admin/users/:name                   — delete user
 *   GET    /admin/resources                     — list repositories & explicit assignments
 *   POST   /admin/resources                     — register existing repository
 *   PATCH  /admin/resources/:id                 — rename registered repository
 *   PUT    /admin/resources/:id/users/:username — replace repository permissions
 *
 * All HTML, CSS, and JS remain embedded so the service stays completely dependency-free.
 */

export const ADMIN_PANEL_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light dark">
  <meta name="description" content="Lore Auth Service administration console for managing users, repositories, and Lore permissions">
  <title>Lore Auth — Administration</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #f4f6f9;
      --bg-accent: radial-gradient(circle at 50% 0%, rgba(33, 86, 216, 0.05), transparent 55%);
      --surface: #ffffff;
      --surface-raised: #ffffff;
      --surface-muted: #f5f7fa;
      --surface-hover: #edf0f5;
      --text: #111827;
      --text-secondary: #374151;
      --muted: #647082;
      --subtle: #98a2b3;
      --border: #e3e7ee;
      --border-strong: #cdd4df;
      --accent: #2156d8;
      --accent-hover: #1945b5;
      --accent-soft: #edf3ff;
      --accent-border: #bfd3ff;
      --danger: #c4281c;
      --danger-soft: #fef2f2;
      --danger-border: #f6c4c0;
      --success: #16794c;
      --success-soft: #ecfdf3;
      --success-border: #b7ebd0;
      --amber: #9a5b13;
      --amber-soft: #fff8eb;
      --amber-border: #f5d89e;
      --shadow: 0 1px 2px rgba(15, 23, 42, 0.04), 0 10px 28px rgba(15, 23, 42, 0.05);
      --shadow-modal: 0 24px 64px rgba(15, 23, 42, 0.22);
      --focus: rgba(33, 86, 216, 0.2);
      --sans: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
      --mono: ui-monospace, SFMono-Regular, "Cascadia Code", Menlo, Consolas, monospace;
    }
    :root[data-theme="dark"] {
      color-scheme: dark;
      --bg: #0e1014;
      --bg-accent: radial-gradient(circle at 50% 0%, rgba(107, 155, 255, 0.07), transparent 52%);
      --surface: #15181f;
      --surface-raised: #171b23;
      --surface-muted: #1e232d;
      --surface-hover: #252b37;
      --text: #f3f5f8;
      --text-secondary: #d4dbe6;
      --muted: #939eae;
      --subtle: #667184;
      --border: #262c37;
      --border-strong: #3a4252;
      --accent: #6b9bff;
      --accent-hover: #87afff;
      --accent-soft: #1b2844;
      --accent-border: #324a7d;
      --danger: #f89892;
      --danger-soft: #2e191b;
      --danger-border: #5e2a2e;
      --success: #69d99c;
      --success-soft: #132920;
      --success-border: #214e3a;
      --amber: #f5c969;
      --amber-soft: #2b2213;
      --amber-border: #594520;
      --shadow: 0 1px 2px rgba(0, 0, 0, 0.28), 0 16px 38px rgba(0, 0, 0, 0.34);
      --shadow-modal: 0 28px 72px rgba(0, 0, 0, 0.56);
      --focus: rgba(107, 155, 255, 0.26);
    }
    * { box-sizing: border-box; }
    html { min-width: 320px; }
    body {
      margin: 0;
      min-height: 100vh;
      background-color: var(--bg);
      background-image: var(--bg-accent);
      color: var(--text);
      font-family: var(--sans);
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
      transition: background-color 0.2s ease, color 0.2s ease;
    }
    button, input, select { font: inherit; }
    button:focus-visible, input:focus-visible, select:focus-visible {
      outline: 3px solid var(--focus);
      outline-offset: 1px;
    }

    /* ── Header ── */
    .app-header {
      position: sticky;
      top: 0;
      z-index: 20;
      border-bottom: 1px solid var(--border);
      background: var(--surface);
    }
    .app-header__inner {
      width: min(1160px, calc(100% - 40px));
      min-height: 68px;
      margin: 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .brand { display: flex; align-items: center; gap: 10px; }
    .brand-name {
      margin: 0;
      font-size: 16px;
      font-weight: 700;
      letter-spacing: -0.02em;
      line-height: 1.2;
    }
    .brand-context {
      margin: 2px 0 0;
      color: var(--muted);
      font: 500 10.5px/1.3 var(--mono);
      letter-spacing: 0.09em;
      text-transform: uppercase;
    }
    .header-actions { display: flex; align-items: center; gap: 8px; }
    .session-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      height: 36px;
      padding: 0 12px;
      border: 1px solid var(--border);
      border-radius: 999px;
      background: var(--surface-muted);
      color: var(--text-secondary);
      font-size: 12.5px;
      font-weight: 500;
    }
    .session-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--success);
    }
    .icon-btn {
      width: 36px;
      min-width: 36px;
      height: 36px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0;
      border: 1px solid var(--border);
      border-radius: 9px;
      background: var(--surface-muted);
      color: var(--muted);
      cursor: pointer;
      transition: border-color 0.15s ease, color 0.15s ease, background-color 0.15s ease;
    }
    .icon-btn:hover {
      border-color: var(--border-strong);
      background: var(--surface-hover);
      color: var(--text);
    }
    .icon-btn svg {
      width: 16px;
      height: 16px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.75;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .theme-toggle__sun { display: none; }
    :root[data-theme="dark"] .theme-toggle__moon { display: none; }
    :root[data-theme="dark"] .theme-toggle__sun { display: block; }

    /* ── Main container ── */
    .container {
      width: min(1160px, calc(100% - 40px));
      margin: 0 auto;
      padding: 32px 0 56px;
    }
    .page-heading {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 20px;
      margin-bottom: 22px;
    }
    .kicker {
      margin: 0 0 6px;
      color: var(--accent);
      font: 600 11px/1 var(--mono);
      letter-spacing: 0.11em;
      text-transform: uppercase;
    }
    h1 {
      margin: 0;
      font-size: clamp(24px, 3.4vw, 32px);
      font-weight: 700;
      line-height: 1.15;
      letter-spacing: -0.03em;
    }
    .subtitle { margin: 7px 0 0; color: var(--muted); font-size: 14px; }

    /* ── Cards ── */
    .card {
      background: var(--surface-raised);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 22px;
      margin-bottom: 16px;
      box-shadow: var(--shadow);
    }
    .login-card {
      width: min(100%, 440px);
      padding: 30px;
      border-radius: 16px;
    }
    .login-card__eyebrow {
      margin: 0 0 6px;
      color: var(--accent);
      font: 600 10.5px/1.2 var(--mono);
      letter-spacing: 0.12em;
      text-transform: uppercase;
    }
    .login-actions {
      display: flex;
      justify-content: flex-end;
      margin-top: 8px;
    }
    .login-actions .btn-primary { width: 100%; height: 44px; font-size: 14px; }

    /* 登录态隐藏控制台标题，并让登录卡片占据视口的视觉中心。 */
    body[data-view="login"] .container {
      min-height: calc(100vh - 69px);
      padding-block: 32px;
      display: grid;
      place-items: center;
    }
    body[data-view="login"] .page-heading,
    body[data-view="login"] .header-dashboard-only { display: none !important; }
    body[data-view="login"] .login-card { margin: 0; }

    .card-heading {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 16px;
    }
    .card-heading h2, .card-heading h3 {
      margin: 0;
      font-size: 16.5px;
      font-weight: 650;
      letter-spacing: -0.015em;
    }
    .card-heading p { margin: 4px 0 0; color: var(--muted); font-size: 13px; }
    .count-chip {
      display: inline-flex;
      align-items: center;
      padding: 3px 9px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface-muted);
      color: var(--muted);
      font: 600 11.5px/1.3 var(--mono);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    /* ── Stats Strip ── */
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 14px;
      margin-bottom: 16px;
    }
    .stat-card {
      background: var(--surface-raised);
      border: 1px solid var(--border);
      border-radius: 13px;
      padding: 16px 18px;
      box-shadow: var(--shadow);
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .stat-label {
      color: var(--muted);
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.01em;
    }
    .stat-value-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 10px;
    }
    .stat-value {
      font-size: 28px;
      font-weight: 700;
      letter-spacing: -0.03em;
      line-height: 1.15;
      font-variant-numeric: tabular-nums;
    }
    .stat-meta {
      color: var(--muted);
      font-size: 12px;
      font-variant-numeric: tabular-nums;
    }

    /* ── Forms & Inputs ── */
    label {
      display: block;
      margin-bottom: 6px;
      color: var(--text-secondary);
      font-size: 12.5px;
      font-weight: 600;
    }
    input[type="text"], input[type="password"], select {
      width: 100%;
      height: 41px;
      padding: 0 12px;
      background: var(--surface-muted);
      border: 1px solid var(--border-strong);
      border-radius: 9px;
      color: var(--text);
      font-size: 13.5px;
      transition: border-color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease;
    }
    input[type="text"]:hover, input[type="password"]:hover, select:hover { border-color: var(--muted); }
    input[type="text"]:focus, input[type="password"]:focus, select:focus {
      border-color: var(--accent);
      background: var(--surface);
      box-shadow: 0 0 0 3px var(--focus);
      outline: none;
    }
    input::placeholder { color: var(--subtle); }
    .select-wrap { position: relative; }
    .select-wrap select {
      appearance: none;
      padding-right: 36px;
      cursor: pointer;
    }
    .select-chevron {
      position: absolute;
      right: 11px;
      top: 50%;
      transform: translateY(-50%);
      width: 16px;
      height: 16px;
      color: var(--muted);
      pointer-events: none;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.9;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .password-field { position: relative; }
    .password-field input { padding-right: 40px; }
    .password-eye {
      position: absolute;
      right: 5px;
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
    }
    .password-eye:hover { background: var(--surface-hover); color: var(--text); }
    .password-eye svg {
      width: 16px;
      height: 16px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.75;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .password-eye .eye-off { display: none; }
    .password-eye[aria-pressed="true"] .eye-on { display: none; }
    .password-eye[aria-pressed="true"] .eye-off { display: block; }
    input[type="checkbox"] {
      width: 16px;
      height: 16px;
      margin: 0;
      accent-color: var(--accent);
      flex-shrink: 0;
      cursor: pointer;
    }
    .field { margin-bottom: 16px; }
    .row { display: flex; gap: 10px; align-items: center; }
    .row > input { flex: 1; min-width: 0; }
    .dashboard-grid {
      display: grid;
      grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
      gap: 16px;
    }
    .dashboard-grid .card { margin-bottom: 0; }
    .span-full { grid-column: 1 / -1; }
    .check-label {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      height: 41px;
      margin: 0;
      padding: 0 12px;
      border: 1px solid var(--border-strong);
      border-radius: 9px;
      background: var(--surface-muted);
      color: var(--text);
      font-size: 13px;
      font-weight: 500;
      white-space: nowrap;
      cursor: pointer;
      transition: border-color 0.15s ease, background-color 0.15s ease;
    }
    .check-label:hover { border-color: var(--muted); }

    /* ── Repository Access Editor ── */
    .access-config-row {
      display: grid;
      grid-template-columns: minmax(200px, 1.2fr) minmax(180px, 0.9fr) auto;
      align-items: end;
      gap: 12px;
      margin-bottom: 16px;
    }
    .access-actions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      margin: 0;
    }
    .presets-bar {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 16px;
      padding: 10px 12px;
      border: 1px solid var(--border);
      border-radius: 10px;
      background: var(--surface-muted);
    }
    .presets-label {
      color: var(--muted);
      font-size: 12px;
      font-weight: 600;
      margin-right: 4px;
    }
    .preset-btn {
      min-height: 30px;
      padding: 0 10px;
      border: 1px solid var(--border-strong);
      border-radius: 7px;
      background: var(--surface);
      color: var(--text-secondary);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
    }
    .preset-btn:hover {
      background: var(--surface-hover);
      border-color: var(--muted);
      color: var(--text);
    }
    .preset-btn.is-active {
      background: var(--accent-soft);
      border-color: var(--accent-border);
      color: var(--accent);
    }
    .preset-btn--clear {
      margin-left: auto;
      color: var(--muted);
    }

    .perm-groups {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
      margin-bottom: 20px;
    }
    .perm-group {
      border: 1px solid var(--border);
      border-radius: 11px;
      padding: 13px;
      background: var(--surface-muted);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .perm-group__title {
      margin: 0 0 2px;
      color: var(--muted);
      font: 700 10.5px/1.2 var(--mono);
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    .perm-item {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      margin: 0;
      padding: 9px 10px;
      border: 1px solid var(--border);
      border-radius: 9px;
      background: var(--surface);
      color: var(--text);
      font-weight: 500;
      cursor: pointer;
      transition: border-color 0.14s ease, background-color 0.14s ease;
    }
    .perm-item:hover { border-color: var(--border-strong); }
    .perm-item:has(input:checked) {
      border-color: var(--accent-border);
      background: var(--accent-soft);
    }
    .perm-item input { margin-top: 2px; }
    .perm-item__body {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .perm-item__top {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }
    .perm-item__name {
      font-size: 13px;
      font-weight: 600;
      color: var(--text);
      line-height: 1.25;
    }
    .perm-item__code {
      font: 600 10.5px/1.2 var(--mono);
      color: var(--accent);
      background: var(--surface-muted);
      padding: 1px 5px;
      border-radius: 4px;
    }
    .perm-item:has(input:checked) .perm-item__code {
      background: var(--surface);
    }
    .perm-item__desc {
      font-size: 11.5px;
      color: var(--muted);
      line-height: 1.35;
    }

    /* ── Code & Badges ── */
    code {
      color: var(--accent);
      font-family: var(--mono);
      font-size: 11.5px;
      word-break: break-all;
    }
    .id-cell {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-top: 2px;
    }
    .copy-btn {
      min-height: 22px;
      padding: 0 6px;
      border: 1px solid var(--border);
      border-radius: 5px;
      background: var(--surface-muted);
      color: var(--muted);
      font: 600 10.5px/1 var(--sans);
      cursor: pointer;
      transition: border-color 0.14s ease, color 0.14s ease, background-color 0.14s ease;
    }
    .copy-btn:hover {
      border-color: var(--border-strong);
      background: var(--surface-hover);
      color: var(--text);
    }
    .badge-list { display: flex; flex-wrap: wrap; gap: 5px; }
    .badge {
      display: inline-flex;
      align-items: center;
      padding: 3px 8px;
      border: 1px solid var(--accent-border);
      border-radius: 6px;
      background: var(--accent-soft);
      color: var(--accent);
      font: 600 11px/1.2 var(--mono);
      letter-spacing: 0.02em;
    }
    .badge--neutral {
      border-color: var(--border-strong);
      background: var(--surface-muted);
      color: var(--text-secondary);
      font-family: var(--sans);
    }
    .badge--privileged {
      border-color: var(--amber-border);
      background: var(--amber-soft);
      color: var(--amber);
    }
    .badge--danger {
      border-color: var(--danger-border);
      background: var(--danger-soft);
      color: var(--danger);
    }

    /* ── Buttons ── */
    button {
      min-height: 38px;
      padding: 0 14px;
      border: 1px solid transparent;
      border-radius: 9px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, transform 0.08s ease;
    }
    button:active { transform: translateY(1px); }
    .btn-primary {
      background: var(--accent);
      color: #ffffff;
      height: 41px;
      padding-inline: 16px;
      white-space: nowrap;
    }
    :root[data-theme="dark"] .btn-primary { color: #0b1220; }
    .btn-primary:hover { background: var(--accent-hover); }
    .btn-secondary {
      background: var(--surface);
      border-color: var(--border-strong);
      color: var(--text);
      white-space: nowrap;
    }
    .btn-secondary:hover { background: var(--surface-hover); }
    .btn-sm { min-height: 30px; height: 30px; padding: 0 10px; font-size: 12px; border-radius: 7px; }
    .btn-danger {
      min-height: 30px;
      height: 30px;
      padding-inline: 10px;
      font-size: 12px;
      border-radius: 7px;
      background: transparent;
      border-color: var(--border-strong);
      color: var(--danger);
      white-space: nowrap;
    }
    .btn-danger:hover { background: var(--danger-soft); border-color: var(--danger-border); }
    .button-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }

    /* ── Tables ── */
    .table-wrap { width: 100%; overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; margin-top: 4px; }
    th, td {
      text-align: left;
      padding: 12px 10px;
      border-bottom: 1px solid var(--border);
      font-size: 13.5px;
      vertical-align: middle;
    }
    th {
      color: var(--muted);
      font: 700 10.5px/1.2 var(--mono);
      letter-spacing: 0.08em;
      text-transform: uppercase;
      white-space: nowrap;
    }
    td.num { font-variant-numeric: tabular-nums; color: var(--muted); }
    tbody tr:last-child td { border-bottom: 0; }
    tbody tr:hover { background: var(--surface-muted); }
    .repo-title { font-weight: 600; color: var(--text); }
    .empty-cell {
      padding: 24px 12px;
      text-align: center;
      color: var(--muted);
      font-size: 13px;
    }

    /* ── Modal & Toast ── */
    .hidden { display: none !important; }
    .message {
      position: fixed;
      z-index: 40;
      right: 24px;
      bottom: 24px;
      max-width: min(400px, calc(100% - 32px));
      padding: 13px 16px;
      border: 1px solid currentColor;
      border-radius: 11px;
      box-shadow: var(--shadow-modal);
      font-size: 13.5px;
      font-weight: 500;
      animation: message-in 0.18s ease-out both;
    }
    .message.error { background: var(--danger-soft); border-color: var(--danger-border); color: var(--danger); }
    .message.success { background: var(--success-soft); border-color: var(--success-border); color: var(--success); }

    .modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 30;
      background: rgba(10, 14, 22, 0.52);
      display: grid;
      place-items: center;
      padding: 20px;
    }
    .modal-card {
      width: min(100%, 420px);
      background: var(--surface-raised);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 24px;
      box-shadow: var(--shadow-modal);
      animation: message-in 0.16s ease-out both;
    }
    .modal-card h3 { margin: 0 0 6px; font-size: 17px; font-weight: 650; }
    .modal-card p { margin: 0 0 18px; color: var(--muted); font-size: 13px; }
    .modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px; }

    @keyframes message-in {
      from { opacity: 0; transform: translateY(6px); }
      to { opacity: 1; transform: translateY(0); }
    }

    /* ── Responsive ── */
    @media (max-width: 980px) {
      .perm-groups { grid-template-columns: 1fr; }
      .access-config-row { grid-template-columns: 1fr 1fr; }
      .access-actions { grid-column: 1 / -1; justify-content: flex-start; }
    }
    @media (max-width: 820px) {
      .dashboard-grid { grid-template-columns: 1fr; }
      .stats-grid { grid-template-columns: 1fr; }
      .span-full { grid-column: auto; }
      .row { align-items: stretch; flex-direction: column; }
      .row .check-label { width: 100%; }
      .row button { width: 100%; }
      .session-pill { display: none; }
    }
    @media (max-width: 560px) {
      .app-header__inner, .container { width: min(100% - 28px, 1160px); }
      .container { padding-top: 24px; }
      .page-heading { align-items: flex-start; flex-direction: column; }
      .access-config-row { grid-template-columns: 1fr; }
      .access-actions { grid-column: auto; }
      .card { padding: 18px 16px; }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { scroll-behavior: auto !important; transition: none !important; animation: none !important; }
    }
  </style>
  <script>
    // 在页面绘制前恢复主题与语言，避免刷新时出现状态跳变。
    (function restorePreferences() {
      const savedTheme = localStorage.getItem('lore_auth_admin_theme');
      const systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      document.documentElement.dataset.theme = savedTheme || (systemPrefersDark ? 'dark' : 'light');
      const savedLanguage = localStorage.getItem('lore_auth_admin_language');
      const language = savedLanguage === 'zh' ? 'zh' : 'en';
      document.documentElement.dataset.language = language;
      document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
    })();
  </script>
</head>
<body data-view="login">
  <header class="app-header">
    <div class="app-header__inner">
      <div class="brand">
        <div>
          <p class="brand-name">Lore Auth</p>
          <p class="brand-context">Identity &amp; ReBAC control plane</p>
        </div>
      </div>
      <div class="header-actions">
        <span id="currentUser" class="session-pill header-dashboard-only"></span>
        <button class="btn-secondary btn-sm header-dashboard-only" type="button" onclick="refreshDashboard()" data-i18n="refresh">Refresh</button>
        <button class="btn-secondary btn-sm header-dashboard-only" type="button" onclick="logout()" data-i18n="signOut">Sign out</button>
        <button id="languageToggle" class="icon-btn" type="button" aria-label="切换为中文">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9"></circle>
            <path d="M3 12h18M12 3c2.4 2.5 3.6 5.5 3.6 9s-1.2 6.5-3.6 9c-2.4-2.5-3.6-5.5-3.6-9S9.6 5.5 12 3z"></path>
          </svg>
        </button>
        <button id="themeToggle" class="icon-btn" type="button" aria-label="Switch to dark mode" aria-pressed="false">
          <svg class="theme-toggle__moon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 15.2A8.5 8.5 0 0 1 8.8 4a8.5 8.5 0 1 0 11.2 11.2z"></path>
          </svg>
          <svg class="theme-toggle__sun" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="3.5"></circle>
            <path d="M12 2.5v2M12 19.5v2M4.8 4.8l1.4 1.4M17.8 17.8l1.4 1.4M2.5 12h2M19.5 12h2M4.8 19.2l1.4-1.4M17.8 6.2l1.4-1.4"></path>
          </svg>
        </button>
      </div>
    </div>
  </header>

  <main class="container">
    <div class="page-heading">
      <div>
        <p class="kicker">Administration</p>
        <h1 data-i18n="pageTitle">Authentication administration</h1>
        <p class="subtitle" data-i18n="pageSubtitle">Manage users, repositories, and fine-grained Lore permissions.</p>
      </div>
    </div>

    <div id="message" class="message hidden" role="status" aria-live="polite"></div>

    <!-- 登录区：管理员会话建立后自动切换至控制台。 -->
    <div id="loginCard" class="card login-card">
      <p class="login-card__eyebrow">Lore Auth Console</p>
      <div class="card-heading">
        <div>
          <h2 data-i18n="loginTitle">Administrator sign in</h2>
          <p data-i18n="loginDescription">Use an administrator account to continue.</p>
        </div>
      </div>
      <form onsubmit="login(); return false">
        <div class="field">
          <label for="username" data-i18n="username">Username</label>
          <input id="username" type="text" placeholder="Enter your username" data-i18n-placeholder="usernamePlaceholder" autocomplete="username">
        </div>
        <div class="field">
          <label for="password" data-i18n="password">Password</label>
          <div class="password-field">
            <input id="password" type="password" placeholder="Enter your password" data-i18n-placeholder="passwordPlaceholder" autocomplete="current-password">
            <button id="loginPasswordToggle" class="password-eye" type="button" aria-label="Show password" aria-pressed="false">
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
        <div class="login-actions">
          <button class="btn-primary" type="submit" data-i18n="signIn">Sign in</button>
        </div>
      </form>
    </div>

    <!-- 管理控制台 -->
    <div id="dashboard" class="hidden">
      <section class="stats-grid" aria-label="Overview">
        <div class="stat-card">
          <span class="stat-label" data-i18n="statUsers">Accounts</span>
          <div class="stat-value-row">
            <span id="statUsersCount" class="stat-value">0</span>
            <span id="statAdminsMeta" class="stat-meta"></span>
          </div>
        </div>
        <div class="stat-card">
          <span class="stat-label" data-i18n="statRepositories">Registered repositories</span>
          <div class="stat-value-row">
            <span id="statReposCount" class="stat-value">0</span>
            <span class="stat-meta" data-i18n="statReposMeta">ReBAC / user.v1</span>
          </div>
        </div>
        <div class="stat-card">
          <span class="stat-label" data-i18n="statAssignments">Explicit access rules</span>
          <div class="stat-value-row">
            <span id="statAssignmentsCount" class="stat-value">0</span>
            <span class="stat-meta" data-i18n="statAssignmentsMeta">9 Lore actions</span>
          </div>
        </div>
      </section>

      <div class="dashboard-grid">
        <section class="card">
          <div class="card-heading">
            <div>
              <h3 data-i18n="createUserTitle">Create user</h3>
              <p data-i18n="createUserDescription">Add a new account with a password of at least 8 characters.</p>
            </div>
          </div>
          <form class="row" onsubmit="createUser(); return false">
            <input id="newUsername" type="text" placeholder="Username" data-i18n-placeholder="newUsernamePlaceholder" data-i18n-aria-label="newUsernameLabel" aria-label="New username" autocomplete="off">
            <input id="newPassword" type="password" placeholder="Initial password (min 8 chars)" data-i18n-placeholder="newPasswordPlaceholder" data-i18n-aria-label="newPasswordLabel" aria-label="New user password" autocomplete="new-password">
            <label class="check-label">
              <input id="newIsAdmin" type="checkbox"> <span data-i18n="administrator">Administrator</span>
            </label>
            <button class="btn-primary" type="submit" data-i18n="create">Create</button>
          </form>
        </section>

        <section class="card">
          <div class="card-heading">
            <div>
              <h3 data-i18n="registerRepositoryTitle">Register existing repository</h3>
              <p data-i18n="registerRepositoryDescription">Register legacy repositories created before authentication was enabled.</p>
            </div>
          </div>
          <form class="row" onsubmit="registerResource(); return false">
            <input id="resourceId" type="text" placeholder="urc-… repository ID" data-i18n-placeholder="repositoryIdPlaceholder" data-i18n-aria-label="repositoryIdLabel" aria-label="Repository ID">
            <input id="resourceName" type="text" placeholder="Repository name" data-i18n-placeholder="repositoryName" data-i18n-aria-label="repositoryName" aria-label="Repository name">
            <button class="btn-primary" type="submit" data-i18n="register">Register</button>
          </form>
        </section>

        <section class="card span-full">
          <div class="card-heading">
            <div>
              <h3 data-i18n="usersTitle">Users</h3>
              <p data-i18n="usersDescription">Review account roles and creation timestamps.</p>
            </div>
            <span id="usersCountChip" class="count-chip">0</span>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr><th>ID</th><th data-i18n="username">Username</th><th data-i18n="role">Role</th><th data-i18n="created">Created</th><th data-i18n="actions">Actions</th></tr>
              </thead>
              <tbody id="usersTable"></tbody>
            </table>
          </div>
        </section>

        <section class="card span-full">
          <div class="card-heading">
            <div>
              <h3 data-i18n="repositoriesTitle">Registered repositories</h3>
              <p data-i18n="repositoriesDescription">All repositories tracked by Lore Auth. Rename entries or jump directly to their access rules.</p>
            </div>
            <span id="reposCountChip" class="count-chip">0</span>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr><th data-i18n="repository">Repository</th><th data-i18n="created">Created</th><th data-i18n="actions">Actions</th></tr>
              </thead>
              <tbody id="repositoriesTable"></tbody>
            </table>
          </div>
        </section>

        <section id="accessSection" class="card span-full">
          <div class="card-heading">
            <div>
              <h3 data-i18n="repositoryAccessTitle">Repository access</h3>
              <p data-i18n="repositoryAccessDescription">Select a repository and user, pick a preset or toggle individual Lore permissions, then save.</p>
            </div>
            <span id="assignmentsCountChip" class="count-chip">0</span>
          </div>

          <div class="access-config-row">
            <div class="access-field">
              <label for="accessResource" data-i18n="repository">Repository</label>
              <div class="select-wrap">
                <select id="accessResource"></select>
                <svg class="select-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"></path></svg>
              </div>
            </div>
            <div class="access-field">
              <label for="accessUser" data-i18n="user">User</label>
              <div class="select-wrap">
                <select id="accessUser"></select>
                <svg class="select-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"></path></svg>
              </div>
            </div>
            <div class="access-actions">
              <button class="btn-primary" type="button" onclick="saveAccess()" data-i18n="saveAccess">Save access</button>
            </div>
          </div>

          <div class="presets-bar" role="group" aria-label="Permission presets">
            <span class="presets-label" data-i18n="quickPresets">Quick presets</span>
            <button class="preset-btn" type="button" data-preset="readonly" onclick="applyPreset('readonly')" data-i18n="presetReadOnly">Read only</button>
            <button class="preset-btn" type="button" data-preset="contributor" onclick="applyPreset('contributor')" data-i18n="presetContributor">Contributor</button>
            <button class="preset-btn" type="button" data-preset="maintainer" onclick="applyPreset('maintainer')" data-i18n="presetMaintainer">Branch maintainer</button>
            <button class="preset-btn" type="button" data-preset="owner" onclick="applyPreset('owner')" data-i18n="presetOwner">Owner / Full</button>
            <button class="preset-btn preset-btn--clear" type="button" data-preset="clear" onclick="applyPreset('clear')" data-i18n="presetClear">Clear all</button>
          </div>

          <div class="perm-groups">
            <div class="perm-group">
              <p class="perm-group__title" data-i18n="groupCore">Core access</p>
              <label class="perm-item">
                <input id="permissionRead" type="checkbox" data-permission="read">
                <span class="perm-item__body">
                  <span class="perm-item__top"><span class="perm-item__name" data-i18n="read">Read</span><span class="perm-item__code">read</span></span>
                  <span class="perm-item__desc" data-i18n="descRead">Clone, browse, and read repository history.</span>
                </span>
              </label>
              <label class="perm-item">
                <input id="permissionWrite" type="checkbox" data-permission="write">
                <span class="perm-item__body">
                  <span class="perm-item__top"><span class="perm-item__name" data-i18n="write">Write</span><span class="perm-item__code">write</span></span>
                  <span class="perm-item__desc" data-i18n="descWrite">Push commits, create and modify branches.</span>
                </span>
              </label>
            </div>

            <div class="perm-group">
              <p class="perm-group__title" data-i18n="groupGovernance">Governance &amp; branches</p>
              <label class="perm-item">
                <input id="permissionOwner" type="checkbox" data-permission="owner">
                <span class="perm-item__body">
                  <span class="perm-item__top"><span class="perm-item__name" data-i18n="owner">Owner</span><span class="perm-item__code">owner</span></span>
                  <span class="perm-item__desc" data-i18n="descOwner">Delete, rename, force-unlock, and edit unmergeable rules.</span>
                </span>
              </label>
              <label class="perm-item">
                <input id="permissionAdmin" type="checkbox" data-permission="admin">
                <span class="perm-item__body">
                  <span class="perm-item__top"><span class="perm-item__name" data-i18n="admin">Admin</span><span class="perm-item__code">admin</span></span>
                  <span class="perm-item__desc" data-i18n="descAdmin">Repository-level administration and ReBAC management.</span>
                </span>
              </label>
              <label class="perm-item">
                <input id="permissionPushProtected" type="checkbox" data-permission="push-protected">
                <span class="perm-item__body">
                  <span class="perm-item__top"><span class="perm-item__name" data-i18n="pushProtected">Push protected</span><span class="perm-item__code">push-protected</span></span>
                  <span class="perm-item__desc" data-i18n="descPushProtected">Push directly to protected branches.</span>
                </span>
              </label>
              <label class="perm-item">
                <input id="permissionSetProtected" type="checkbox" data-permission="set-protected">
                <span class="perm-item__body">
                  <span class="perm-item__top"><span class="perm-item__name" data-i18n="setProtected">Set protected</span><span class="perm-item__code">set-protected</span></span>
                  <span class="perm-item__desc" data-i18n="descSetProtected">Protect or unprotect branches (with write).</span>
                </span>
              </label>
            </div>

            <div class="perm-group">
              <p class="perm-group__title" data-i18n="groupAdvanced">Operations &amp; advanced</p>
              <label class="perm-item">
                <input id="permissionObliterate" type="checkbox" data-permission="obliterate">
                <span class="perm-item__body">
                  <span class="perm-item__top"><span class="perm-item__name" data-i18n="obliterate">Obliterate</span><span class="perm-item__code">obliterate</span></span>
                  <span class="perm-item__desc" data-i18n="descObliterate">Permanently erase file data via lore file obliterate.</span>
                </span>
              </label>
              <label class="perm-item">
                <input id="permissionMigrate" type="checkbox" data-permission="migrate">
                <span class="perm-item__body">
                  <span class="perm-item__top"><span class="perm-item__name" data-i18n="migrate">Migrate</span><span class="perm-item__code">migrate</span></span>
                  <span class="perm-item__desc" data-i18n="descMigrate">Apply LockService admin locks during migrations.</span>
                </span>
              </label>
              <label class="perm-item">
                <input id="permissionPresign" type="checkbox" data-permission="presign">
                <span class="perm-item__body">
                  <span class="perm-item__top"><span class="perm-item__name" data-i18n="presign">Presign</span><span class="perm-item__code">presign</span></span>
                  <span class="perm-item__desc" data-i18n="descPresign">Vend presigned HTTP content download URLs.</span>
                </span>
              </label>
            </div>
          </div>

          <div class="table-wrap">
            <table>
              <thead>
                <tr><th data-i18n="repository">Repository</th><th data-i18n="user">User</th><th data-i18n="permissions">Permissions</th><th data-i18n="actions">Actions</th></tr>
              </thead>
              <tbody id="resourcesTable"></tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  </main>

  <!-- 仓库重命名弹窗 -->
  <div id="renameModal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="renameModalTitle">
    <div class="modal-card">
      <h3 id="renameModalTitle" data-i18n="renameRepositoryTitle">Rename repository</h3>
      <p id="renameModalSubtitle"></p>
      <form onsubmit="submitRename(); return false">
        <div class="field">
          <label for="renameInput" data-i18n="newRepositoryName">New repository name</label>
          <input id="renameInput" type="text" autocomplete="off">
        </div>
        <div class="modal-actions">
          <button class="btn-secondary" type="button" onclick="closeRenameModal()" data-i18n="cancel">Cancel</button>
          <button class="btn-primary" type="submit" data-i18n="save">Save</button>
        </div>
      </form>
    </div>
  </div>

  <!-- 用户删除确认弹窗 -->
  <div id="deleteModal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="deleteModalTitle">
    <div class="modal-card">
      <h3 id="deleteModalTitle" data-i18n="deleteUserTitle">Delete user</h3>
      <p id="deleteModalBody"></p>
      <div class="modal-actions">
        <button class="btn-secondary" type="button" onclick="closeDeleteModal()" data-i18n="cancel">Cancel</button>
        <button class="btn-danger" type="button" id="confirmDeleteBtn" data-i18n="delete">Delete</button>
      </div>
    </div>
  </div>

  <script>
    const tokenKey = 'lore_auth_admin_token';
    const refreshKey = 'lore_auth_admin_refresh';
    const usernameKey = 'lore_auth_admin_user';
    const themeKey = 'lore_auth_admin_theme';
    const languageKey = 'lore_auth_admin_language';

    const ALL_PERMISSIONS = [
      'read',
      'write',
      'owner',
      'admin',
      'push-protected',
      'set-protected',
      'obliterate',
      'migrate',
      'presign'
    ];
    const PRIVILEGED_PERMISSIONS = new Set(['owner', 'admin', 'push-protected', 'set-protected', 'migrate', 'presign']);
    const DANGER_PERMISSIONS = new Set(['obliterate']);
    const PRESETS = {
      readonly: ['read'],
      contributor: ['read', 'write'],
      maintainer: ['read', 'write', 'push-protected', 'set-protected'],
      owner: [...ALL_PERMISSIONS],
      clear: []
    };

    const translations = {
      en: {
        documentTitle: 'Lore Auth — Administration',
        pageTitle: 'Authentication administration',
        pageSubtitle: 'Manage users, repositories, and fine-grained Lore permissions.',
        loginTitle: 'Administrator sign in',
        loginDescription: 'Use an administrator account to continue.',
        username: 'Username',
        usernamePlaceholder: 'Enter your username',
        password: 'Password',
        passwordPlaceholder: 'Enter your password',
        signIn: 'Sign in',
        refresh: 'Refresh',
        signOut: 'Sign out',
        statUsers: 'Accounts',
        statAdmins: '{count} admin',
        statRepositories: 'Registered repositories',
        statReposMeta: 'ReBAC & lore.user.v1',
        statAssignments: 'Explicit access rules',
        statAssignmentsMeta: '9 Lore actions',
        createUserTitle: 'Create user',
        createUserDescription: 'Add a new account with a password of at least 8 characters.',
        newUsernamePlaceholder: 'Username',
        newUsernameLabel: 'New username',
        newPasswordPlaceholder: 'Initial password (min 8 chars)',
        newPasswordLabel: 'New user password',
        administrator: 'Administrator',
        create: 'Create',
        registerRepositoryTitle: 'Register existing repository',
        registerRepositoryDescription: 'Register legacy repositories created before authentication was enabled.',
        repositoryIdPlaceholder: 'urc-… repository ID',
        repositoryIdLabel: 'Repository ID',
        repositoryName: 'Repository name',
        register: 'Register',
        usersTitle: 'Users',
        usersDescription: 'Review account roles and creation timestamps.',
        repositoriesTitle: 'Registered repositories',
        repositoriesDescription: 'All repositories tracked by Lore Auth. Rename entries or jump directly to their access rules.',
        role: 'Role',
        created: 'Created',
        actions: 'Actions',
        repositoryAccessTitle: 'Repository access',
        repositoryAccessDescription: 'Select a repository and user, pick a preset or toggle individual Lore permissions, then save.',
        repository: 'Repository',
        user: 'User',
        quickPresets: 'Quick presets',
        presetReadOnly: 'Read only',
        presetContributor: 'Contributor',
        presetMaintainer: 'Branch maintainer',
        presetOwner: 'Owner / Full',
        presetClear: 'Clear all',
        groupCore: 'Core access',
        groupGovernance: 'Governance & branches',
        groupAdvanced: 'Operations & advanced',
        read: 'Read',
        write: 'Write',
        owner: 'Owner',
        admin: 'Admin',
        pushProtected: 'Push protected',
        setProtected: 'Set protected',
        obliterate: 'Obliterate',
        migrate: 'Migrate',
        presign: 'Presign',
        descRead: 'Clone, browse, and read repository history.',
        descWrite: 'Push commits, create and modify branches.',
        descOwner: 'Delete, rename, force-unlock, and edit unmergeable rules.',
        descAdmin: 'Repository-level administration and ReBAC management.',
        descPushProtected: 'Push directly to protected branches.',
        descSetProtected: 'Protect or unprotect branches (with write).',
        descObliterate: 'Permanently erase file data via lore file obliterate.',
        descMigrate: 'Apply LockService admin locks during migrations.',
        descPresign: 'Vend presigned HTTP content download URLs.',
        saveAccess: 'Save access',
        permissions: 'Permissions',
        rename: 'Rename',
        manageAccess: 'Manage access',
        edit: 'Edit',
        copy: 'Copy',
        copied: 'Copied',
        renameRepositoryTitle: 'Rename repository',
        newRepositoryName: 'New repository name',
        deleteUserTitle: 'Delete user',
        cancel: 'Cancel',
        save: 'Save',
        switchToDark: 'Switch to dark mode',
        switchToLight: 'Switch to light mode',
        switchLanguage: '切换为中文',
        showPassword: 'Show password',
        hidePassword: 'Hide password',
        currentAdministrator: '{username}',
        ordinaryUser: 'User',
        delete: 'Delete',
        noRepositories: 'No repositories registered yet.',
        noAccess: 'No explicit repository access has been configured.',
        refreshTokenMissing: 'Refresh token is missing.',
        refreshFailed: 'Could not refresh the session.',
        sessionExpired: 'Your session has expired. Please sign in again.',
        requestFailed: 'Request failed.',
        credentialsRequired: 'Enter your username and password.',
        loginFailed: 'Sign in failed.',
        repositoryRequired: 'Enter a repository ID and name.',
        repositoryRegistered: 'Repository registered.',
        repositoryNameRequired: 'Enter a repository name.',
        repositoryRenamed: 'Repository renamed.',
        selectionRequired: 'Select a repository and user first.',
        accessUpdated: 'Repository access updated.',
        userRequired: 'Enter a username and password.',
        userCreated: 'User created.',
        deleteConfirm: 'Delete user “{username}”? Active identity tokens and refresh tokens will be revoked immediately.',
        userDeleted: 'User deleted.'
      },
      zh: {
        documentTitle: 'Lore Auth — 认证服务管理',
        pageTitle: '认证服务管理',
        pageSubtitle: '管理用户、已登记仓库与细粒度 Lore 仓库权限。',
        loginTitle: '管理员登录',
        loginDescription: '使用管理员账号继续访问控制台。',
        username: '用户名',
        usernamePlaceholder: '请输入用户名',
        password: '密码',
        passwordPlaceholder: '请输入密码',
        signIn: '登录控制台',
        refresh: '刷新数据',
        signOut: '退出登录',
        statUsers: '账号总数',
        statAdmins: '{count} 位管理员',
        statRepositories: '已登记仓库',
        statReposMeta: 'ReBAC / lore.user.v1',
        statAssignments: '显式授权规则',
        statAssignmentsMeta: '支持 9 项 Lore 权限',
        createUserTitle: '创建用户',
        createUserDescription: '添加新账号，密码至少 8 位字符。',
        newUsernamePlaceholder: '用户名',
        newUsernameLabel: '新用户名称',
        newPasswordPlaceholder: '初始密码（至少 8 位）',
        newPasswordLabel: '新用户密码',
        administrator: '管理员',
        create: '创建',
        registerRepositoryTitle: '登记现有仓库',
        registerRepositoryDescription: '登记启用认证前已创建的旧仓库。',
        repositoryIdPlaceholder: 'urc-… 仓库 ID',
        repositoryIdLabel: '仓库 ID',
        repositoryName: '仓库名称',
        register: '登记',
        usersTitle: '用户列表',
        usersDescription: '查看账号角色与创建时间。',
        repositoriesTitle: '已登记仓库',
        repositoriesDescription: '查看所有已纳入 Lore Auth 管理的仓库，支持直接重命名或跳转配置权限。',
        role: '角色',
        created: '创建时间',
        actions: '操作',
        repositoryAccessTitle: '仓库访问权限',
        repositoryAccessDescription: '选择仓库与用户，可使用快捷预设或按需勾选单项 Lore 权限后保存。',
        repository: '仓库',
        user: '用户',
        quickPresets: '快捷预设',
        presetReadOnly: '只读',
        presetContributor: '常规协作者',
        presetMaintainer: '分支维护者',
        presetOwner: '所有者 / 全部',
        presetClear: '清空全部',
        groupCore: '基础访问',
        groupGovernance: '治理与分支保护',
        groupAdvanced: '运维与高级能力',
        read: '读取',
        write: '写入',
        owner: '所有者',
        admin: '管理',
        pushProtected: '推送受保护分支',
        setProtected: '设置分支保护',
        obliterate: '擦除',
        migrate: '迁移锁',
        presign: '预签名链接',
        descRead: '克隆、浏览和读取仓库历史内容。',
        descWrite: '推送提交、创建和修改普通分支。',
        descOwner: '删除、重命名仓库、强制解锁及编辑 unmergeable 规则。',
        descAdmin: '仓库级管理操作与 ReBAC 资源管理。',
        descPushProtected: '直接向受保护分支推送提交。',
        descSetProtected: '无需 owner/admin 即可保护或取消保护分支（需配合 write）。',
        descObliterate: '通过 lore file obliterate 永久擦除文件数据。',
        descMigrate: '迁移期间通过 LockService 施加管理员锁。',
        descPresign: '签发预签名 HTTP 内容下载链接。',
        saveAccess: '保存访问权限',
        permissions: '权限',
        rename: '重命名',
        manageAccess: '配置权限',
        edit: '编辑',
        copy: '复制',
        copied: '已复制',
        renameRepositoryTitle: '重命名仓库',
        newRepositoryName: '新仓库名称',
        deleteUserTitle: '删除用户',
        cancel: '取消',
        save: '保存',
        switchToDark: '切换为暗色模式',
        switchToLight: '切换为亮色模式',
        switchLanguage: 'Switch to English',
        showPassword: '显示密码',
        hidePassword: '隐藏密码',
        currentAdministrator: '{username}',
        ordinaryUser: '普通用户',
        delete: '删除',
        noRepositories: '暂无已登记的仓库。',
        noAccess: '暂无明确配置的仓库访问权限。',
        refreshTokenMissing: '缺少刷新令牌。',
        refreshFailed: '刷新登录状态失败。',
        sessionExpired: '登录状态已过期，请重新登录。',
        requestFailed: '请求失败。',
        credentialsRequired: '请输入用户名和密码。',
        loginFailed: '登录失败。',
        repositoryRequired: '请填写仓库 ID 和仓库名称。',
        repositoryRegistered: '仓库登记成功。',
        repositoryNameRequired: '请输入仓库名称。',
        repositoryRenamed: '仓库名称已更新。',
        selectionRequired: '请先选择仓库和用户。',
        accessUpdated: '仓库访问权限已更新。',
        userRequired: '请填写用户名和密码。',
        userCreated: '用户创建成功。',
        deleteConfirm: '确定删除用户“{username}”吗？其身份令牌与刷新令牌将立即失效。',
        userDeleted: '用户已删除。'
      }
    };

    let isRefreshing = false;
    let refreshPromise = null;
    let toastTimer = null;
    let usersCache = [];
    let resourcesCache = [];
    let assignmentsCache = [];
    let pendingRenameId = null;
    let pendingDeleteUsername = null;

    // 管理 Token 仅保留在当前标签页会话中，关闭标签页后自动清除。
    let currentUsername = sessionStorage.getItem(usernameKey) || '';

    function t(key, values = {}) {
      const language = document.documentElement.dataset.language === 'zh' ? 'zh' : 'en';
      let value = translations[language][key] || translations.en[key] || key;
      Object.entries(values).forEach(([name, replacement]) => {
        value = value.replace('{' + name + '}', String(replacement));
      });
      return value;
    }

    function permissionCheckboxes() {
      return [...document.querySelectorAll('input[data-permission]')];
    }

    function applyLanguage() {
      const language = document.documentElement.dataset.language === 'zh' ? 'zh' : 'en';
      document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
      document.title = t('documentTitle');
      document.querySelectorAll('[data-i18n]').forEach(element => {
        element.textContent = t(element.dataset.i18n);
      });
      document.querySelectorAll('[data-i18n-placeholder]').forEach(element => {
        element.placeholder = t(element.dataset.i18nPlaceholder);
      });
      document.querySelectorAll('[data-i18n-aria-label]').forEach(element => {
        element.setAttribute('aria-label', t(element.dataset.i18nAriaLabel));
      });

      const languageButton = document.getElementById('languageToggle');
      languageButton.setAttribute('aria-label', t('switchLanguage'));
      languageButton.setAttribute('title', t('switchLanguage'));
      syncThemeToggle();
      syncLoginPasswordToggle();
      updateCurrentUserLabel();
      renderStats();
      renderUsersTable();
      renderRepositoriesTable();
      renderResourcesTable();
      updateAccessOptions();
    }

    function updateCurrentUserLabel() {
      const el = document.getElementById('currentUser');
      if (!currentUsername) {
        el.innerHTML = '';
        return;
      }
      el.innerHTML = '<span class="session-dot" aria-hidden="true"></span><span>' +
        escapeHtml(t('currentAdministrator', { username: currentUsername })) + '</span>';
    }

    function syncThemeToggle() {
      const isDark = document.documentElement.dataset.theme === 'dark';
      const button = document.getElementById('themeToggle');
      button.setAttribute('aria-pressed', String(isDark));
      button.setAttribute('aria-label', isDark ? t('switchToLight') : t('switchToDark'));
      button.setAttribute('title', isDark ? t('switchToLight') : t('switchToDark'));
    }

    function syncLoginPasswordToggle() {
      const toggle = document.getElementById('loginPasswordToggle');
      if (!toggle) return;
      const visible = toggle.getAttribute('aria-pressed') === 'true';
      const label = visible ? t('hidePassword') : t('showPassword');
      toggle.setAttribute('aria-label', label);
      toggle.setAttribute('title', label);
    }

    document.getElementById('themeToggle').addEventListener('click', function() {
      const nextTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = nextTheme;
      localStorage.setItem(themeKey, nextTheme);
      syncThemeToggle();
    });

    document.getElementById('languageToggle').addEventListener('click', function() {
      const nextLanguage = document.documentElement.dataset.language === 'zh' ? 'en' : 'zh';
      document.documentElement.dataset.language = nextLanguage;
      localStorage.setItem(languageKey, nextLanguage);
      applyLanguage();
    });

    document.getElementById('loginPasswordToggle').addEventListener('click', function() {
      const input = document.getElementById('password');
      const nextVisible = input.type === 'password';
      input.type = nextVisible ? 'text' : 'password';
      this.setAttribute('aria-pressed', String(nextVisible));
      syncLoginPasswordToggle();
    });

    function showMessage(text, type = 'error') {
      const el = document.getElementById('message');
      el.textContent = text;
      el.className = 'message ' + type;
      el.classList.remove('hidden');
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => el.classList.add('hidden'), 4200);
    }

    function getAccessToken() {
      return sessionStorage.getItem(tokenKey);
    }

    function setTokens(accessToken, refreshToken) {
      if (accessToken) sessionStorage.setItem(tokenKey, accessToken);
      if (refreshToken) sessionStorage.setItem(refreshKey, refreshToken);
    }

    async function refreshAccessToken() {
      if (isRefreshing) return refreshPromise;
      isRefreshing = true;
      refreshPromise = (async function() {
        const refreshToken = sessionStorage.getItem(refreshKey);
        if (!refreshToken) throw new Error(t('refreshTokenMissing'));
        const res = await fetch('/auth/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: refreshToken })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || t('refreshFailed'));
        setTokens(data.token, data.refresh_token);
        return data.token;
      })();
      try {
        return await refreshPromise;
      } finally {
        isRefreshing = false;
        refreshPromise = null;
      }
    }

    async function request(url, options = {}, retry = true) {
      const res = await fetch(url, {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + getAccessToken()
        },
        ...options
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 401 && retry && sessionStorage.getItem(refreshKey)) {
        try {
          await refreshAccessToken();
          return request(url, options, false);
        } catch (refreshErr) {
          logout();
          throw new Error(t('sessionExpired'));
        }
      }

      if (!res.ok) throw new Error(data.error || t('requestFailed'));
      return data;
    }

    async function login() {
      const username = document.getElementById('username').value.trim();
      const password = document.getElementById('password').value;
      if (!username || !password) return showMessage(t('credentialsRequired'));

      try {
        const res = await fetch('/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || t('loginFailed'));

        setTokens(data.token, data.refresh_token);
        sessionStorage.setItem(usernameKey, data.user.username);
        currentUsername = data.user.username;
        document.getElementById('password').value = '';
        enterDashboard();
      } catch (err) {
        showMessage(err.message);
      }
    }

    function logout() {
      sessionStorage.removeItem(tokenKey);
      sessionStorage.removeItem(refreshKey);
      sessionStorage.removeItem(usernameKey);
      currentUsername = '';
      document.body.dataset.view = 'login';
      document.getElementById('loginCard').classList.remove('hidden');
      document.getElementById('dashboard').classList.add('hidden');
      updateCurrentUserLabel();
    }

    function enterDashboard() {
      document.body.dataset.view = 'dashboard';
      document.getElementById('loginCard').classList.add('hidden');
      document.getElementById('dashboard').classList.remove('hidden');
      updateCurrentUserLabel();
      refreshDashboard();
    }

    async function refreshDashboard() {
      await Promise.all([loadUsers(), loadResources()]);
    }

    function renderStats() {
      const adminCount = usersCache.filter(user => user.is_admin).length;
      document.getElementById('statUsersCount').textContent = String(usersCache.length);
      document.getElementById('statAdminsMeta').textContent = t('statAdmins', { count: adminCount });
      document.getElementById('statReposCount').textContent = String(resourcesCache.length);
      document.getElementById('statAssignmentsCount').textContent = String(assignmentsCache.length);
      document.getElementById('usersCountChip').textContent = String(usersCache.length);
      document.getElementById('reposCountChip').textContent = String(resourcesCache.length);
      document.getElementById('assignmentsCountChip').textContent = String(assignmentsCache.length);
    }

    async function loadUsers() {
      try {
        const data = await request('/admin/users');
        usersCache = data.users;
        renderStats();
        renderUsersTable();
        updateAccessOptions();
      } catch (err) {
        showMessage(err.message);
        if (err.message.includes('invalid') || err.message.includes('expired')) logout();
      }
    }

    function renderUsersTable() {
      const tbody = document.getElementById('usersTable');
      tbody.innerHTML = '';
      usersCache.forEach(user => {
        const tr = document.createElement('tr');
        const actionCell = user.username === currentUsername ? '' :
          '<button class="btn-danger" type="button" data-delete-user="' + escapeHtml(user.username) + '">' + escapeHtml(t('delete')) + '</button>';
        tr.innerHTML = '<td class="num">' + user.id + '</td>' +
          '<td><strong>' + escapeHtml(user.username) + '</strong></td>' +
          '<td>' + (user.is_admin
            ? '<span class="badge">' + escapeHtml(t('administrator')) + '</span>'
            : '<span class="badge badge--neutral">' + escapeHtml(t('ordinaryUser')) + '</span>') + '</td>' +
          '<td class="num">' + formatDate(user.created_at) + '</td>' +
          '<td>' + actionCell + '</td>';
        tbody.appendChild(tr);
      });
    }

    async function loadResources() {
      try {
        const data = await request('/admin/resources');
        resourcesCache = data.resources || [];
        assignmentsCache = data.assignments || [];
        renderStats();
        renderRepositoriesTable();
        renderResourcesTable();
        updateAccessOptions();
        syncPermissionCheckboxes();
      } catch (err) {
        showMessage(err.message);
      }
    }

    function renderRepositoriesTable() {
      const tbody = document.getElementById('repositoriesTable');
      tbody.innerHTML = '';
      if (!resourcesCache.length) {
        const tr = document.createElement('tr');
        tr.innerHTML = '<td colspan="3" class="empty-cell">' + escapeHtml(t('noRepositories')) + '</td>';
        tbody.appendChild(tr);
        return;
      }
      resourcesCache.forEach(resource => {
        const tr = document.createElement('tr');
        tr.innerHTML =
          '<td><div class="repo-title">' + escapeHtml(resource.resource_name) + '</div>' +
          '<div class="id-cell"><code>' + escapeHtml(resource.resource_id) + '</code>' +
          '<button class="copy-btn" type="button" data-copy-id="' + escapeHtml(resource.resource_id) + '">' + escapeHtml(t('copy')) + '</button></div></td>' +
          '<td class="num">' + formatDate(resource.created_at) + '</td>' +
          '<td><div class="button-row">' +
          '<button class="btn-secondary btn-sm" type="button" data-rename-id="' + escapeHtml(resource.resource_id) + '">' + escapeHtml(t('rename')) + '</button>' +
          '<button class="btn-secondary btn-sm" type="button" data-focus-repo="' + escapeHtml(resource.resource_id) + '">' + escapeHtml(t('manageAccess')) + '</button>' +
          '</div></td>';
        tbody.appendChild(tr);
      });
    }

    function badgeClassForPermission(permission) {
      if (DANGER_PERMISSIONS.has(permission)) return 'badge badge--danger';
      if (PRIVILEGED_PERMISSIONS.has(permission)) return 'badge badge--privileged';
      return 'badge';
    }

    function renderResourcesTable() {
      const tbody = document.getElementById('resourcesTable');
      tbody.innerHTML = '';
      if (!assignmentsCache.length) {
        const tr = document.createElement('tr');
        tr.innerHTML = '<td colspan="4" class="empty-cell">' + escapeHtml(t('noAccess')) + '</td>';
        tbody.appendChild(tr);
        return;
      }
      assignmentsCache.forEach(assignment => {
        const resource = resourcesCache.find(item => item.resource_id === assignment.resource_id);
        const tr = document.createElement('tr');
        const ordered = [...assignment.permission].sort((a, b) => ALL_PERMISSIONS.indexOf(a) - ALL_PERMISSIONS.indexOf(b));
        tr.innerHTML =
          '<td><div class="repo-title">' + escapeHtml(resource ? resource.resource_name : assignment.resource_id) + '</div>' +
          '<code>' + escapeHtml(assignment.resource_id) + '</code></td>' +
          '<td><strong>' + escapeHtml(assignment.username) + '</strong></td>' +
          '<td><div class="badge-list">' + ordered.map(item =>
            '<span class="' + badgeClassForPermission(item) + '">' + escapeHtml(item) + '</span>'
          ).join('') + '</div></td>' +
          '<td><button class="btn-secondary btn-sm" type="button" data-edit-repo="' + escapeHtml(assignment.resource_id) + '" data-edit-user="' + escapeHtml(assignment.username) + '">' + escapeHtml(t('edit')) + '</button></td>';
        tbody.appendChild(tr);
      });
    }

    function updateAccessOptions() {
      const resourceSelect = document.getElementById('accessResource');
      const userSelect = document.getElementById('accessUser');
      const previousResource = resourceSelect.value;
      const previousUser = userSelect.value;

      resourceSelect.innerHTML = '';
      resourcesCache.forEach(resource => {
        resourceSelect.add(new Option(resource.resource_name + ' · ' + resource.resource_id, resource.resource_id));
      });
      userSelect.innerHTML = '';
      usersCache.forEach(user => {
        userSelect.add(new Option(user.username + (user.is_admin ? ' · ' + t('administrator') : ''), user.username));
      });
      if (resourcesCache.some(item => item.resource_id === previousResource)) {
        resourceSelect.value = previousResource;
      }
      if (usersCache.some(item => item.username === previousUser)) {
        userSelect.value = previousUser;
      }
    }

    function selectedPermissions() {
      return permissionCheckboxes()
        .filter(input => input.checked)
        .map(input => input.dataset.permission);
    }

    function syncPresetHighlight() {
      const current = new Set(selectedPermissions());
      document.querySelectorAll('.preset-btn[data-preset]').forEach(button => {
        const key = button.dataset.preset;
        const target = PRESETS[key] || [];
        const matches = key !== 'clear' && target.length === current.size && target.every(p => current.has(p));
        button.classList.toggle('is-active', matches);
      });
    }

    function applyPreset(name) {
      const target = new Set(PRESETS[name] || []);
      permissionCheckboxes().forEach(input => {
        input.checked = target.has(input.dataset.permission);
      });
      syncPresetHighlight();
    }

    function syncPermissionCheckboxes() {
      const resourceId = document.getElementById('accessResource').value;
      const username = document.getElementById('accessUser').value;
      const assignment = assignmentsCache.find(
        item => item.resource_id === resourceId && item.username === username
      );
      const permissions = new Set(assignment ? assignment.permission : []);
      permissionCheckboxes().forEach(input => {
        input.checked = permissions.has(input.dataset.permission);
      });
      syncPresetHighlight();
    }

    document.getElementById('accessResource').addEventListener('change', syncPermissionCheckboxes);
    document.getElementById('accessUser').addEventListener('change', syncPermissionCheckboxes);
    permissionCheckboxes().forEach(input => {
      input.addEventListener('change', syncPresetHighlight);
    });

    async function registerResource() {
      const resourceId = document.getElementById('resourceId').value.trim();
      const resourceName = document.getElementById('resourceName').value.trim();
      if (!resourceId || !resourceName) {
        return showMessage(t('repositoryRequired'));
      }
      try {
        await request('/admin/resources', {
          method: 'POST',
          body: JSON.stringify({ resource_id: resourceId, resource_name: resourceName })
        });
        document.getElementById('resourceId').value = '';
        document.getElementById('resourceName').value = '';
        showMessage(t('repositoryRegistered'), 'success');
        await loadResources();
      } catch (err) {
        showMessage(err.message);
      }
    }

    async function saveAccess() {
      const resourceId = document.getElementById('accessResource').value;
      const username = document.getElementById('accessUser').value;
      if (!resourceId || !username) {
        return showMessage(t('selectionRequired'));
      }
      const permissions = selectedPermissions();
      try {
        await request(
          '/admin/resources/' + encodeURIComponent(resourceId) + '/users/' + encodeURIComponent(username),
          { method: 'PUT', body: JSON.stringify({ permissions }) }
        );
        showMessage(t('accessUpdated'), 'success');
        await loadResources();
      } catch (err) {
        showMessage(err.message);
      }
    }

    function openRenameModal(resourceId) {
      const resource = resourcesCache.find(item => item.resource_id === resourceId);
      if (!resource) return;
      pendingRenameId = resourceId;
      document.getElementById('renameModalSubtitle').textContent = resource.resource_id;
      const input = document.getElementById('renameInput');
      input.value = resource.resource_name;
      document.getElementById('renameModal').classList.remove('hidden');
      input.focus();
      input.select();
    }

    function closeRenameModal() {
      pendingRenameId = null;
      document.getElementById('renameModal').classList.add('hidden');
    }

    async function submitRename() {
      const name = document.getElementById('renameInput').value.trim();
      if (!pendingRenameId || !name) return showMessage(t('repositoryNameRequired'));
      try {
        await request('/admin/resources/' + encodeURIComponent(pendingRenameId), {
          method: 'PATCH',
          body: JSON.stringify({ resource_name: name })
        });
        closeRenameModal();
        showMessage(t('repositoryRenamed'), 'success');
        await loadResources();
      } catch (err) {
        showMessage(err.message);
      }
    }

    function openDeleteModal(username) {
      pendingDeleteUsername = username;
      document.getElementById('deleteModalBody').textContent = t('deleteConfirm', { username });
      document.getElementById('deleteModal').classList.remove('hidden');
    }

    function closeDeleteModal() {
      pendingDeleteUsername = null;
      document.getElementById('deleteModal').classList.add('hidden');
    }

    document.getElementById('confirmDeleteBtn').addEventListener('click', async function() {
      const username = pendingDeleteUsername;
      if (!username) return;
      closeDeleteModal();
      try {
        await request('/admin/users/' + encodeURIComponent(username), { method: 'DELETE' });
        showMessage(t('userDeleted'), 'success');
        await refreshDashboard();
      } catch (err) {
        showMessage(err.message);
      }
    });

    document.addEventListener('keydown', function(event) {
      if (event.key === 'Escape') {
        closeRenameModal();
        closeDeleteModal();
      }
    });

    document.getElementById('usersTable').addEventListener('click', function(e) {
      const btn = e.target.closest('button[data-delete-user]');
      if (!btn) return;
      const username = btn.getAttribute('data-delete-user');
      if (username) openDeleteModal(username);
    });

    document.getElementById('repositoriesTable').addEventListener('click', async function(e) {
      const copyBtn = e.target.closest('button[data-copy-id]');
      if (copyBtn) {
        const id = copyBtn.getAttribute('data-copy-id');
        if (navigator.clipboard && id) {
          await navigator.clipboard.writeText(id).catch(() => undefined);
          copyBtn.textContent = t('copied');
          setTimeout(() => { copyBtn.textContent = t('copy'); }, 1500);
        }
        return;
      }
      const renameBtn = e.target.closest('button[data-rename-id]');
      if (renameBtn) {
        openRenameModal(renameBtn.getAttribute('data-rename-id'));
        return;
      }
      const focusBtn = e.target.closest('button[data-focus-repo]');
      if (focusBtn) {
        const resourceId = focusBtn.getAttribute('data-focus-repo');
        document.getElementById('accessResource').value = resourceId;
        syncPermissionCheckboxes();
        document.getElementById('accessSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });

    document.getElementById('resourcesTable').addEventListener('click', function(e) {
      const editBtn = e.target.closest('button[data-edit-repo]');
      if (!editBtn) return;
      document.getElementById('accessResource').value = editBtn.getAttribute('data-edit-repo');
      document.getElementById('accessUser').value = editBtn.getAttribute('data-edit-user');
      syncPermissionCheckboxes();
      document.getElementById('accessSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    async function createUser() {
      const username = document.getElementById('newUsername').value.trim();
      const password = document.getElementById('newPassword').value;
      const isAdmin = document.getElementById('newIsAdmin').checked;
      if (!username || !password) return showMessage(t('userRequired'));

      try {
        await request('/admin/users', {
          method: 'POST',
          body: JSON.stringify({ username, password, is_admin: isAdmin })
        });
        document.getElementById('newUsername').value = '';
        document.getElementById('newPassword').value = '';
        document.getElementById('newIsAdmin').checked = false;
        showMessage(t('userCreated'), 'success');
        loadUsers();
      } catch (err) {
        showMessage(err.message);
      }
    }

    function escapeHtml(str) {
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function formatDate(iso) {
      if (!iso) return '-';
      const d = new Date(iso);
      const locale = document.documentElement.dataset.language === 'zh' ? 'zh-CN' : 'en-US';
      return isNaN(d.getTime()) ? iso : d.toLocaleString(locale);
    }

    applyLanguage();

    if (sessionStorage.getItem(tokenKey)) {
      enterDashboard();
    }
  </script>
</body>
</html>`;

/**
 * Serve the admin panel HTML page.
 */
export function handleAdminPanel(): Response {
  return new Response(ADMIN_PANEL_HTML, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
    },
  });
}
