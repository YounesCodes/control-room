import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import { satteri } from "@astrojs/markdown-satteri";

import { capabilityLink } from "./src/capabilities.mjs";
import { codeStyle } from "./src/code-style.mjs";
import { wrapTables } from "./src/table-plugin.mjs";

export default defineConfig({
  site: "https://younescodes.github.io",
  base: "/control-room",
  markdown: { processor: satteri({ hastPlugins: [wrapTables] }) },
  redirects: {
    "/start-here/introduction": "/control-room/",
    "/start-here/requirements": "/control-room/start-here/installation/#what-the-host-needs",
    "/inspection/overview": "/control-room/inspection/services/",
    "/workspaces": "/control-room/terminal/",
    "/help/faq": "/control-room/reference/security/",
  },
  integrations: [
    starlight({
      title: "Control Room",
      description:
        "Documentation for Control Room, a desktop SSH client that shows what is running on your hosts.",
      logo: {
        src: "./src/assets/control-room-logo.svg",
        alt: "Control Room",
      },
      favicon: "/app-icon.svg",
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: "https://github.com/YounesCodes/control-room",
        },
      ],
      expressiveCode: codeStyle,
      customCss: ["./src/styles/custom.css"],
      components: {
        PageTitle: "./src/components/PageTitle.astro",
        TableOfContents: "./src/components/TableOfContents.astro",
        MobileTableOfContents: "./src/components/MobileTableOfContents.astro",
      },
      editLink: {
        baseUrl: "https://github.com/YounesCodes/control-room/edit/main/docs/",
      },
      disable404Route: true,
      lastUpdated: true,
      tableOfContents: {
        minHeadingLevel: 2,
        maxHeadingLevel: 3,
      },
      sidebar: [
        { label: "Home", link: "/" },
        {
          label: "Get started",
          collapsed: false,
          items: [
            { label: "Quick start", slug: "start-here/quick-start" },
            { label: "Install and requirements", slug: "start-here/installation" },
          ],
        },
        {
          label: "Work",
          collapsed: false,
          items: [
            { label: "Connections", slug: "connections" },
            capabilityLink("Terminals and tabs", "terminal"),
            { label: "Local terminals", slug: "local-terminals" },
            capabilityLink("Command history", "tools/history"),
            capabilityLink("Scratchpad", "tools/scratchpad"),
            capabilityLink("Host metrics", "tools/metrics"),
          ],
        },
        {
          label: "Host views",
          collapsed: false,
          items: [
            capabilityLink("Files", "files"),
            capabilityLink("Systemd", "inspection/services"),
            capabilityLink("Ports", "inspection/ports"),
            capabilityLink("Docker", "inspection/docker"),
            capabilityLink("Logs", "inspection/logs"),
          ],
        },
        {
          label: "Reference",
          collapsed: false,
          items: [
            { label: "Settings", slug: "reference/settings" },
            { label: "Security and storage", slug: "reference/security" },
            { label: "Keyboard shortcuts", slug: "reference/keyboard-shortcuts" },
            { label: "Troubleshooting", slug: "help/troubleshooting" },
          ],
        },
      ],
    }),
  ],
});
