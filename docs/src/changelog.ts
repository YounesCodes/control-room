import { getCollection } from "astro:content";

export async function sortedReleases() {
  return (await getCollection("releases")).sort((left, right) =>
    right.data.date.localeCompare(left.data.date),
  );
}
