import { cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "vitest/browser";
import { afterEach, expect, it } from "vitest";
import { InspectorDisclosure } from "./InspectorDisclosure";
import "../styles.css";

afterEach(() => {
  cleanup();
});

it("keeps native keyboard toggling for inspector sections", async () => {
  render(
    <InspectorDisclosure title="Mounts">
      <p>No mounts</p>
    </InspectorDisclosure>,
  );
  const summary = screen.getByText("Mounts");
  summary.focus();
  await userEvent.keyboard("{Enter}");
  expect(summary.closest("details")!.open).toBe(true);
  await userEvent.keyboard(" ");
  expect(summary.closest("details")!.open).toBe(false);
});
