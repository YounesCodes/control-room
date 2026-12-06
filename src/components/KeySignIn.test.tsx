// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SavedConnection } from "../types";

const setUpKeySignIn = vi.hoisted(() => vi.fn());
vi.mock("../lib/api", () => ({ api: { setUpKeySignIn }, errorMessage: String }));
import { KeySignInForm, KeySignInState } from "./KeySignIn";

const connection = { id: "web", displayName: "Web server", username: "ana" } as SavedConnection;

afterEach(cleanup);

describe("key sign-in", () => {
  it("lets an unavailable host view set up a key or read again", async () => {
    const onSetUp = vi.fn();
    const onRetry = vi.fn();
    render(<KeySignInState onSetUp={onSetUp} onRetry={onRetry} />);
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Set up key sign-in" }));
    expect(onSetUp).toHaveBeenCalledOnce();
  });

  it("sends the password once and clears it after a failed setup", async () => {
    setUpKeySignIn.mockRejectedValueOnce("The host did not accept the password.");
    render(<KeySignInForm connection={connection} onClose={vi.fn()} onSuccess={vi.fn()} />);
    expect(screen.getByText(/password for ana on Web server once/)).toBeTruthy();
    const password = screen.getByLabelText(/^Password/) as HTMLInputElement;
    await userEvent.type(password, "secret");
    await userEvent.click(screen.getByRole("button", { name: "Set up key sign-in" }));
    expect(setUpKeySignIn).toHaveBeenCalledWith("web", "secret");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The host did not accept the password.",
    );
    expect(password.value).toBe("");
  });
});
