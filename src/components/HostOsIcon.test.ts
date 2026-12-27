import { describe, expect, it } from "vitest";
import { hostOsKind, hostOsLabel, windowsVersion, wslDistroKind } from "./HostOsIcon";

describe("hostOsKind", () => {
  it("recognizes macOS and Darwin with the same accessible name", () => {
    expect(hostOsKind("macos")).toBe("macos");
    expect(hostOsKind(" Darwin ")).toBe("macos");
    expect(hostOsLabel("darwin")).toBe("macOS host");
  });
  it("uses the detected product name for Windows versions without guessing from NT 10", () => {
    expect(windowsVersion("Microsoft Windows 10 Pro")).toBe("10");
    expect(windowsVersion("Microsoft Windows 11 Enterprise")).toBe("11");
    expect(windowsVersion("Microsoft Windows Server 2022")).toBeNull();
    expect(windowsVersion("10.0.26100")).toBeNull();
  });
  it("recognizes supported distro IDs without case or whitespace sensitivity", () => {
    expect(hostOsKind("debian")).toBe("debian");
    expect(hostOsKind(" Ubuntu ")).toBe("ubuntu");
    expect(hostOsKind(" WINDOWS ")).toBe("windows");
    expect(hostOsLabel("windows")).toBe("Windows host");
  });

  it("recognizes the names a picked icon is saved under", () => {
    for (const kind of ["mint", "alma", "oracle", "amazon", "macos"] as const)
      expect(hostOsKind(kind)).toBe(kind);
    expect(hostOsKind("constructor")).toBe("unknown");
  });

  it("maps the distro IDs /etc/os-release reports to their own marks", () => {
    expect(hostOsKind("fedora")).toBe("fedora");
    expect(hostOsKind("arch")).toBe("arch");
    expect(hostOsKind("archarm")).toBe("arch");
    expect(hostOsKind("opensuse-leap")).toBe("opensuse");
    expect(hostOsKind("opensuse-tumbleweed")).toBe("opensuse");
    expect(hostOsKind("sles")).toBe("suse");
    expect(hostOsKind("sled")).toBe("suse");
    expect(hostOsKind("suse")).toBe("suse");
    expect(hostOsKind("manjaro")).toBe("manjaro");
    expect(hostOsKind("ol")).toBe("oracle");
    expect(hostOsKind("amzn")).toBe("amazon");
    expect(hostOsKind("alpine")).toBe("alpine");
    expect(hostOsKind("linuxmint")).toBe("mint");
    expect(hostOsKind("kali")).toBe("kali");
    expect(hostOsKind("parrot")).toBe("parrot");
    expect(hostOsKind("rhel")).toBe("rhel");
    expect(hostOsKind("centos")).toBe("centos");
    expect(hostOsKind("rocky")).toBe("rocky");
    expect(hostOsKind("almalinux")).toBe("alma");
    expect(hostOsKind("nixos")).toBe("nixos");
  });

  it("names each recognized distribution honestly in the accessible label", () => {
    expect(hostOsLabel("fedora")).toBe("Fedora host");
    expect(hostOsLabel("arch")).toBe("Arch Linux host");
    expect(hostOsLabel("opensuse-leap")).toBe("openSUSE host");
    expect(hostOsLabel("alpine")).toBe("Alpine Linux host");
    expect(hostOsLabel("linuxmint")).toBe("Linux Mint host");
    expect(hostOsLabel("kali")).toBe("Kali Linux host");
    expect(hostOsLabel("parrot")).toBe("Parrot OS host");
    expect(hostOsLabel("rhel")).toBe("Red Hat Enterprise Linux host");
    expect(hostOsLabel("centos")).toBe("CentOS host");
    expect(hostOsLabel("rocky")).toBe("Rocky Linux host");
    expect(hostOsLabel("almalinux")).toBe("AlmaLinux host");
    expect(hostOsLabel("nixos")).toBe("NixOS host");
    expect(hostOsLabel("sles")).toBe("SUSE Linux Enterprise host");
    expect(hostOsLabel("manjaro")).toBe("Manjaro host");
    expect(hostOsLabel("ol")).toBe("Oracle Linux host");
    expect(hostOsLabel("amzn")).toBe("Amazon Linux host");
  });

  it("uses a neutral fallback when the distro is missing or unrecognized", () => {
    expect(hostOsKind(null)).toBe("unknown");
    expect(hostOsKind("gentoo")).toBe("unknown");
  });

  it("names a detected distro even when it uses the neutral mark", () => {
    expect(hostOsLabel("gentoo")).toBe("gentoo host");
    expect(hostOsLabel(null)).toBe("Host OS not detected");
  });
});

describe("wslDistroKind", () => {
  it("recognizes the distribution names WSL registers, with or without a version", () => {
    expect(wslDistroKind("Ubuntu")).toBe("ubuntu");
    expect(wslDistroKind("Ubuntu-24.04")).toBe("ubuntu");
    expect(wslDistroKind("Debian")).toBe("debian");
    expect(wslDistroKind("kali-linux")).toBe("kali");
    expect(wslDistroKind("ParrotOS")).toBe("parrot");
    expect(wslDistroKind("openSUSE-Tumbleweed")).toBe("opensuse");
    expect(wslDistroKind("SUSE-Linux-Enterprise-15-SP6")).toBe("suse");
    expect(wslDistroKind("OracleLinux_9_5")).toBe("oracle");
    expect(wslDistroKind("AlmaLinux-9")).toBe("alma");
    expect(wslDistroKind("archlinux")).toBe("arch");
    expect(wslDistroKind("FedoraLinux-42")).toBe("fedora");
  });

  it("leaves an unrecognized distribution without a logo", () => {
    expect(wslDistroKind("my-dev-box")).toBeNull();
  });
});
