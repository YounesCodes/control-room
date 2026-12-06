import { defineRouteMiddleware } from "@astrojs/starlight/route-data";

export const onRequest = defineRouteMiddleware((context) => {
  const route = context.locals.starlightRoute;
  const sections = route.toc?.items.flatMap((item) => [item, ...item.children]).length ?? 0;
  if (sections <= 1) route.toc = undefined;
});
