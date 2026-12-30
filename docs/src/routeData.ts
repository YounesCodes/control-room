import { defineRouteMiddleware } from "@astrojs/starlight/route-data";

import { sortedReleases } from "./changelog";
import { releaseAnchor } from "./releases";

export const onRequest = defineRouteMiddleware(async (context) => {
  const route = context.locals.starlightRoute;
  if (route.toc && route.entry.id === "reference/changelog") {
    for (const { data } of await sortedReleases()) {
      route.toc.items.push({
        depth: 2,
        slug: releaseAnchor(data.version),
        text: data.version,
        children: [],
      });
    }
  }
  const sections = route.toc?.items.flatMap((item) => [item, ...item.children]).length ?? 0;
  if (sections <= 1) route.toc = undefined;
});
