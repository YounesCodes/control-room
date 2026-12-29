import type { APIRoute } from "astro";
import { contentType, docsPages, pageMarkdown, pageUrl } from "../llms";

export const GET: APIRoute = async () => {
  const pages = await docsPages();
  const sections = await Promise.all(
    pages.map(
      async (page) =>
        `# ${page.data.title}\n\nSource: ${pageUrl(page)}\n\n${await pageMarkdown(page)}`,
    ),
  );
  return new Response(sections.join("\n\n---\n\n") + "\n", { headers: contentType() });
};
