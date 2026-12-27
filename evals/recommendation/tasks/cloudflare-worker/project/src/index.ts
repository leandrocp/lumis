import { formPage, pastePage } from "./pages";

interface Paste {
  text: string;
  language: string;
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "POST") {
      const form = await request.formData();
      const paste: Paste = {
        text: String(form.get("text")),
        language: String(form.get("language")),
      };
      const id = crypto.randomUUID();
      await env.PASTES.put(id, JSON.stringify(paste));
      return Response.redirect(`${url.origin}/${id}`, 303);
    }

    if (url.pathname === "/") return html(formPage());

    const paste = await env.PASTES.get<Paste>(url.pathname.slice(1), "json");
    if (!paste) return new Response("Not found", { status: 404 });
    return html(pastePage(paste.text));
  },
} satisfies ExportedHandler<Env>;

function html(body: string): Response {
  return new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });
}
