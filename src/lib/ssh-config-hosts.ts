import type { SshConfigHost } from "../types";

export const HOST_SUGGESTION_LIMIT = 6;

export function isSavedHost(host: SshConfigHost, savedDestinations: readonly string[]) {
  const alias = host.alias.toLowerCase();
  return savedDestinations.some((destination) => destination.trim().toLowerCase() === alias);
}

export function unsavedHosts(
  hosts: readonly SshConfigHost[],
  savedDestinations: readonly string[],
) {
  return hosts.filter((host) => !isSavedHost(host, savedDestinations));
}

export function hostSuggestions(
  hosts: readonly SshConfigHost[],
  savedDestinations: readonly string[],
  query: string,
) {
  const needle = query.trim().toLowerCase();
  if (hosts.some((host) => host.alias.toLowerCase() === needle)) return [];
  return unsavedHosts(hosts, savedDestinations)
    .filter(
      (host) =>
        !needle ||
        host.alias.toLowerCase().includes(needle) ||
        host.hostName?.toLowerCase().includes(needle),
    )
    .slice(0, HOST_SUGGESTION_LIMIT);
}

export function hostSummary(host: SshConfigHost) {
  const target = `${host.user ? `${host.user}@` : ""}${host.hostName ?? host.alias}${
    host.port ? `:${host.port}` : ""
  }`;
  const summary = [
    target === host.alias ? "" : target,
    host.proxyJump ? `via ${host.proxyJump}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return summary;
}

export function filterHosts(hosts: readonly SshConfigHost[], query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...hosts];
  return hosts.filter(
    (host) =>
      host.alias.toLowerCase().includes(needle) ||
      host.hostName?.toLowerCase().includes(needle) ||
      host.user?.toLowerCase().includes(needle),
  );
}
