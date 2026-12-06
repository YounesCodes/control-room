import type { APIRoute, GetStaticPaths } from "astro";
import type { CollectionEntry } from "astro:content";
import { contentType, docsPages, pageUrl, plainMarkdown } from "../llms";

export const getStaticPaths: GetStaticPaths = async () =>
  (await docsPages()).map((page) => ({ params: { slug: page.id }, props: { page } }));

export const GET: APIRoute<{ page: CollectionEntry<"docs"> }> = ({ props: { page } }) =>
  new Response(`# ${page.data.title}\n\n${plainMarkdown(page.body ?? "", pageUrl(page))}\n`, {
    headers: contentType(),
  });
