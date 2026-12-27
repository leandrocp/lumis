const languages = ["javascript", "typescript", "python", "go", "rust", "sql", "yaml"];

export function formPage(): string {
  const options = languages.map((name) => `<option>${name}</option>`).join("");
  return page(`
    <form method="post">
      <select name="language" aria-label="Language">${options}</select>
      <textarea name="text" aria-label="Text" rows="20" cols="80"></textarea>
      <button>Save</button>
    </form>`);
}

export function pastePage(text: string): string {
  return page(`<pre>${escapeHtml(text)}</pre>`);
}

function page(body: string): string {
  return `<!doctype html><html lang="en"><title>Paste</title><body>${body}</body></html>`;
}

function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
