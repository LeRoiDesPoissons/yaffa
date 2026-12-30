import { createStyleSheet, registerSharedStyles } from '@leroidespoissons/yaffa/core';

export function initSharedStyles() {
  registerSharedStyles(
    createStyleSheet(`
      .btn {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        padding: 0.45rem 0.9rem;
        border-radius: 0.5rem;
        border: 1px solid var(--border, #334155);
        background: var(--surface-2, #273549);
        color: var(--text, #f1f5f9);
        font: inherit;
        font-size: 0.875rem;
        font-weight: 500;
        cursor: pointer;
        transition: background 0.15s ease, border-color 0.15s ease;
      }
      .btn:hover { background: #334155; }
      .btn-primary {
        background: var(--accent, #38bdf8);
        border-color: var(--accent, #38bdf8);
        color: #0f172a;
        font-weight: 600;
      }
      .btn-primary:hover { background: var(--accent-hover, #0ea5e9); }
      .btn-danger {
        border-color: rgba(248, 113, 113, 0.4);
        color: var(--danger, #f87171);
      }
      .btn-danger:hover { background: rgba(248, 113, 113, 0.15); }
      .pill {
        display: inline-flex;
        align-items: center;
        padding: 0.15rem 0.55rem;
        border-radius: 999px;
        font-size: 0.75rem;
        font-weight: 600;
        background: rgba(56, 189, 248, 0.15);
        color: var(--accent, #38bdf8);
      }
      .input {
        width: 100%;
        padding: 0.5rem 0.75rem;
        border-radius: 0.5rem;
        border: 1px solid var(--border, #334155);
        background: var(--bg, #0f172a);
        color: var(--text, #f1f5f9);
        font: inherit;
        font-size: 0.9rem;
      }
      .input:focus {
        outline: 2px solid var(--accent, #38bdf8);
        outline-offset: 1px;
      }
    `)
  );
}
