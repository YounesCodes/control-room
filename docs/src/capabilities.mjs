export const capabilities = {
  terminal: "terminal",
  files: "files",
  "inspection/services": "systemd",
  "inspection/ports": "ports",
  "inspection/docker": "docker",
  "inspection/logs": "logs",
  "tools/history": "history",
};

export function capabilityLink(label, slug) {
  return { label, slug, attrs: { "data-capability": capabilities[slug] } };
}
