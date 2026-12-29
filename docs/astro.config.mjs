import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import { satteri } from "@astrojs/markdown-satteri";

import { capabilityLink, iconLink } from "./src/capabilities.mjs";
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
      head: [
        {
          tag: "meta",
          attrs: {
            property: "og:image",
            content: "https://younescodes.github.io/control-room/og-image.png",
          },
        },
        {
          tag: "meta",
          attrs: {
            property: "og:image:width",
            content: "1280",
          },
        },
        {
          tag: "meta",
          attrs: {
            property: "og:image:height",
            content: "640",
          },
        },
        {
          tag: "meta",
          attrs: {
            property: "og:image:alt",
            content: "Control Room: See and run every server from one window.",
          },
        },
        {
          tag: "meta",
          attrs: {
            name: "twitter:card",
            content: "summary_large_image",
          },
        },
        {
          tag: "meta",
          attrs: {
            name: "twitter:image",
            content: "https://younescodes.github.io/control-room/og-image.png",
          },
        },
      ],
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
      routeMiddleware: "./src/routeData.ts",
      lastUpdated: true,
      tableOfContents: {
        minHeadingLevel: 2,
        maxHeadingLevel: 3,
      },
      sidebar: [
        iconLink("Home", "/", "home"),
        {
          label: "Get started",
          collapsed: false,
          items: [
            capabilityLink("Quick start", "start-here/quick-start"),
            capabilityLink("Install and requirements", "start-here/installation"),
          ],
        },
        {
          label: "Work",
          collapsed: false,
          items: [
            capabilityLink("Connections", "connections"),
            capabilityLink("Terminals and tabs", "terminal"),
            capabilityLink("Local terminals", "local-terminals"),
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
            capabilityLink("Settings", "reference/settings"),
            capabilityLink("Security and storage", "reference/security"),
            capabilityLink("Keyboard shortcuts", "reference/keyboard-shortcuts"),
            capabilityLink("Troubleshooting", "help/troubleshooting"),
            capabilityLink("Changelog", "reference/changelog"),
          ],
        },
      ],
    }),
  ],
});
