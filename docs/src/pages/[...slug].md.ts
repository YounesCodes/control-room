import type { APIRoute, GetStaticPaths } from "astro";
import type { CollectionEntry } from "astro:content";
import { contentType, docsPages, pageMarkdown } from "../llms";

export const getStaticPaths: GetStaticPaths = async () =>
  (await docsPages()).map((page) => ({ params: { slug: page.id }, props: { page } }));

export const GET: APIRoute<{ page: CollectionEntry<"docs"> }> = async ({ props: { page } }) =>
  new Response(`# ${page.data.title}\n\n${await pageMarkdown(page)}\n`, {
    headers: contentType(),
  });
