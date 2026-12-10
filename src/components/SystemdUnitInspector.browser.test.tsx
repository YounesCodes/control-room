import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SystemdUnitInspector } from "./SystemdUnitInspector";
import { systemdInspection } from "../test/systemd-fixtures";
import "../styles.css";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("lets property values and command code be selected for copying", () => {
  const unitId = "worker.service";
  render(
    <SystemdUnitInspector
      connectionId="selection-test"
      unitId={unitId}
      summary={null}
      revision={0}
      result={{
        value: systemdInspection(unitId, {
          Restart: "on-failure",
          ExecStart: "{ path=/usr/bin/worker ; argv[]=/usr/bin/worker --serve }",
        }),
        fetchedAt: Date.now(),
        loading: false,
        error: null,
      }}
      initialViewState={{ configuration: false, advanced: true, effective: false, scroll: {} }}
      onRefresh={vi.fn()}
      onViewLogs={vi.fn()}
    />,
  );
  const label = screen.getByText("Restart policy");
  // Chromium reports the inherited "none"; WebKit reports "auto".
  expect(["none", "auto"]).toContain(getComputedStyle(label).userSelect);
  expect(getComputedStyle(label.nextElementSibling!).userSelect).toBe("text");
  expect(getComputedStyle(screen.getByLabelText("ExecStart")).userSelect).toBe("text");
});
