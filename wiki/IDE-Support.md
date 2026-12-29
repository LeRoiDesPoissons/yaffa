# IDE Support & Language Server (`yaffa-lsp`)

Yaffa ships two complementary editor integrations powered by the same TypeScript Language Service engine:

1. **VS Code Extension (`vscode-yaffa.vsix`)** — Auto-installed on `yarn add @leroidespoissons/yaffa` (or manually via `yaffa setup-ide`) for **VS Code, Cursor, Windsurf, Antigravity, and VSCodium**.
2. **Universal LSP Server (`yaffa-lsp --stdio`)** — Shipped directly in `node_modules/.bin/yaffa-lsp` for **Neovim, Zed, Helix, Sublime Text, Emacs, and JetBrains (WebStorm / IntelliJ IDEA)**.

## Supported Features in `.component.html`

- **TypeScript & JSDoc Hover Tooltips**: Hover component fields, getters, methods, `*for` loop items, custom component tags, `@Prop()`/`@Emit()` bindings, and pipes.
- **Smart Autocomplete**: Component members, nested object properties, child `@Prop()`/`@Emit()` bindings, Yaffa directives (`*if`, `*for`, `[class.]`, `[style.]`, `[attr.]`, `[formControl]`), pipes after `|`, and registered routes in `<router-link to="...">`.
- **Go to Definition**: Jump from template expressions or custom component tags directly to `.ts` declarations.
- **Live Diagnostics**: Inline errors for unknown custom elements, invalid `<router-link to>` paths, and TypeScript expression errors.

---

## VS Code / Cursor / Windsurf / Antigravity

Installing `@leroidespoissons/yaffa` runs `postinstall` to install the bundled `.vsix` automatically (set `YAFFA_SKIP_IDE_SETUP=1` to skip). You can also run:

```bash
yaffa setup-ide
# Or target a specific editor binary:
yaffa setup-ide --editor cursor
```

---

## Neovim (`vim.lsp.config`, Neovim 0.11+)

```lua
vim.lsp.config('yaffa_lsp', {
  cmd = { 'npx', 'yaffa-lsp', '--stdio' },
  filetypes = { 'html' },
  root_markers = { 'tsconfig.json', 'package.json' },
})
vim.lsp.enable('yaffa_lsp')
```

---

## Zed (`settings.json`)

```json
{
  "lsp": {
    "yaffa-lsp": {
      "binary": {
        "path": "npx",
        "arguments": ["yaffa-lsp", "--stdio"]
      }
    }
  },
  "languages": {
    "HTML": {
      "language_servers": ["yaffa-lsp", "..."]
    }
  }
}
```

---

## Helix (`~/.config/helix/languages.toml`)

```toml
[language-server.yaffa-lsp]
command = "npx"
args = ["yaffa-lsp", "--stdio"]

[[language]]
name = "html"
language-servers = ["yaffa-lsp", "vscode-html-language-server"]
```

---

## Sublime Text (`LSP.sublime-settings`)

```json
{
  "clients": {
    "yaffa-lsp": {
      "enabled": true,
      "command": ["npx", "yaffa-lsp", "--stdio"],
      "selector": "text.html.basic"
    }
  }
}
```

---

## Emacs (`eglot`)

```elisp
(with-eval-after-load 'eglot
  (add-to-list 'eglot-server-programs
               '(html-mode . ("npx" "yaffa-lsp" "--stdio"))))
```

---

## JetBrains (WebStorm / IntelliJ IDEA / Rider)

1. Install the free **LSP4IJ** plugin from the JetBrains Marketplace.
2. Go to **Settings → Languages & Frameworks → Language Servers → Add (`+`)**:
   - **Name**: `Yaffa LSP`
   - **Command**: `npx yaffa-lsp --stdio`
   - **Mappings → File name patterns**: `*.component.html`
