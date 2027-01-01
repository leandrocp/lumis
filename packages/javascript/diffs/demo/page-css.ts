/** The look of the demo page around the diff. */
export const PAGE_CSS = `
:root { color-scheme: light dark; --line: light-dark(#d0d7de, #3d444d); --muted: light-dark(#59636e, #9198a1); --accent: light-dark(#0969da, #4493f8); --page: light-dark(#fff, #0d1117); --raised: light-dark(#f6f8fa, #151b23); }
body { margin: 0 auto; padding: 24px 16px 64px; max-width: 1280px; background: var(--page); color: light-dark(#1f2328, #f0f6fc); font: 14px/1.5 system-ui, sans-serif; }
h1 { margin: 0 0 4px; font-size: 20px; }
header p { margin: 0 0 8px; }
header ul { margin: 0 0 16px; padding-left: 20px; color: var(--muted); }
.bar { position: sticky; top: 0; z-index: 1; display: flex; flex-wrap: wrap; gap: 4px 16px; align-items: center; margin-bottom: 12px; padding: 8px 0; border-bottom: 1px solid var(--line); background: var(--page); }
fieldset { display: flex; gap: 12px; margin: 0; padding: 0; border: 0; }
legend { float: left; margin-right: 12px; padding: 0; font-weight: 600; }
output { color: var(--muted); }
.comment { display: grid; gap: 8px; margin: 8px 12px; padding: 12px; border: 1px solid var(--line); border-radius: 6px; background: var(--raised); font: 14px/1.5 system-ui, sans-serif; }
.comment p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.comment textarea { box-sizing: border-box; width: 100%; min-height: 72px; padding: 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--page); color: inherit; font: inherit; resize: vertical; }
.actions { display: flex; gap: 8px; }
button { padding: 4px 12px; border: 1px solid var(--line); border-radius: 6px; background: var(--page); color: inherit; font: inherit; cursor: pointer; }
button:hover { border-color: var(--accent); }
button[type="submit"] { border-color: var(--accent); background: var(--accent); color: light-dark(#fff, #0d1117); }
`;
