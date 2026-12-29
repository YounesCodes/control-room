export const capabilities = {
  "start-here/quick-start": "quick-start",
  "start-here/installation": "install",
  connections: "connections",
  terminal: "terminal",
  "local-terminals": "local-terminals",
  "tools/history": "history",
  "tools/scratchpad": "scratchpad",
  "tools/metrics": "metrics",
  files: "files",
  "inspection/services": "systemd",
  "inspection/ports": "ports",
  "inspection/docker": "docker",
  "inspection/logs": "logs",
  "reference/settings": "settings",
  "reference/security": "security",
  "reference/keyboard-shortcuts": "shortcuts",
  "reference/changelog": "changelog",
  "help/troubleshooting": "troubleshooting",
};

export function capabilityLink(label, slug) {
  return { label, slug, attrs: { "data-capability": capabilities[slug] } };
}

export function iconLink(label, link, icon) {
  return { label, link, attrs: { "data-capability": icon } };
}
