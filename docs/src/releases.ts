import type { Loader } from "astro/loaders";
import { z } from "astro/zod";

export const releasesUrl = "https://github.com/YounesCodes/control-room/releases";
const releasesApi = "https://api.github.com/repos/YounesCodes/control-room/releases?per_page=100";

interface GitHubRelease {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
  html_url: string;
  body: string | null;
}

export interface ReleaseNotes {
  version: string;
  date: string;
  url: string;
  notes: string;
}

export function releaseNotes(body: string): string {
  const sections = body.replace(/\r\n/g, "\n").split(/^(?=## )/m);
  const whatsNew = sections.find((section) => /^## what[’']s new\s*$/im.test(section));
  const kept = whatsNew
    ? whatsNew.replace(/^## .*\n?/, "")
    : sections.filter((section) => !/^## download/i.test(section)).join("");
  return kept.trim();
}

export function publishedReleases(releases: GitHubRelease[]): ReleaseNotes[] {
  return releases
    .flatMap((release) =>
      release.draft || release.prerelease || !release.published_at
        ? []
        : [
            {
              version: release.tag_name,
              date: release.published_at,
              url: release.html_url,
              notes: releaseNotes(release.body ?? ""),
            },
          ],
    )
    .sort((left, right) => right.date.localeCompare(left.date));
}

export async function fetchReleases(token = process.env.GITHUB_TOKEN): Promise<ReleaseNotes[]> {
  const response = await fetch(releasesApi, {
    headers: {
      Accept: "application/vnd.github+json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  return publishedReleases((await response.json()) as GitHubRelease[]);
}

export function releaseAnchor(version: string): string {
  return version.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

export function releaseDate(date: string): string {
  return new Date(date).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });
}

export function changelogMarkdown(releases: ReleaseNotes[]): string {
  if (!releases.length) return `See the [releases on GitHub](${releasesUrl}).`;
  return releases
    .map(({ version, date, notes }) => `## ${version}\n\n${releaseDate(date)}\n\n${notes}`)
    .join("\n\n");
}

export function releasesLoader(): Loader {
  return {
    name: "github-releases",
    schema: z.object({
      version: z.string(),
      date: z.string(),
      url: z.string(),
      notes: z.string(),
    }),
    async load({ store, renderMarkdown, logger }) {
      store.clear();
      try {
        for (const release of await fetchReleases()) {
          store.set({
            id: release.version,
            data: { ...release },
            rendered: await renderMarkdown(release.notes),
          });
        }
      } catch (error) {
        store.clear();
        logger.warn(`Changelog links to GitHub instead: ${String(error)}`);
      }
    },
  };
}
