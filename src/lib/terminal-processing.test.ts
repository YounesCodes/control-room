import { describe, expect, it, vi } from "vitest";
import { TerminalProcessing } from "./terminal-processing";

const bytes = (value: string) => new TextEncoder().encode(value);

const prompt = "dev@host:~$ ";
const busyLine = "";
const returnedLine = prompt;

describe("terminal command processing", () => {
  it.each(["", " ", "    ", "\t"])("stays idle when submitting blank input %j", (input) => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.input(bytes(input), prompt);
    tracker.input(bytes("\r"), `${prompt}${input}`);
    tracker.output(prompt);
    expect(changed).not.toHaveBeenCalled();
  });

  it("stays idle after an edited command is erased, then tracks the next command", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.input(bytes("sleep 60"), "$ ");
    tracker.input(bytes("\x15"), "$ sleep 60");
    tracker.input(bytes("\r"), "$ ");
    tracker.output("$ ");
    expect(changed).not.toHaveBeenCalled();
    tracker.input(bytes("sleep 60\r"), "$ ");
    tracker.output("$ ");
    expect(changed.mock.calls).toEqual([[true], [false]]);
  });

  it.each(["echo", "é", "😀"])("stays idle after backspacing all of %j", (input) => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.input(bytes(input), "$ ");
    tracker.input(bytes("\x7f".repeat(Array.from(input).length)), `$ ${input}`);
    tracker.input(bytes("\r"), "$ ");
    expect(changed).not.toHaveBeenCalled();
  });

  it("waits for the command-start marker instead of predicting activity on Enter", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.shellMarker("A");
    tracker.input(bytes(" \r"), "$ ");
    tracker.shellMarker("A");
    expect(changed).not.toHaveBeenCalled();
    tracker.input(bytes("sleep 60\r"), "$ ");
    expect(changed).not.toHaveBeenCalled();
    tracker.shellMarker("C");
    tracker.shellMarker("D;0");
    expect(changed.mock.calls).toEqual([[true], [false]]);
  });

  it("returns idle after submitting a command recalled with shell history", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.output("$ ");
    tracker.input(bytes("\x1b[A"), "$ ");
    tracker.input(bytes("\r"), "$ echo hello");
    tracker.output(busyLine);
    tracker.output("$ ");
    expect(changed.mock.calls).toEqual([[true], [false]]);
  });

  it("does not invent command activity before a shell prompt is available", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.input(bytes("\r"), null);
    expect(changed).not.toHaveBeenCalled();
    tracker.shellMarker("C");
    expect(changed).toHaveBeenCalledWith(true);
  });

  it("stays busy while the shell is not back at its prompt", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.input(bytes("sleep 60"), prompt);
    expect(changed).not.toHaveBeenCalled();
    tracker.input(bytes("\r"), prompt);
    expect(changed.mock.calls).toEqual([[true]]);
    tracker.output(busyLine);
    tracker.output(busyLine);
    expect(changed.mock.calls).toEqual([[true]]);
    tracker.output(returnedLine);
    expect(changed.mock.calls).toEqual([[true], [false]]);
  });
  it.each([
    ["dev@host:~$ ", "dev@host:/tmp$ "],
    ["PS C:\\Users\\dev> ", "PS D:\\work> "],
    ["C:\\Users\\dev>", "D:\\work>"],
    ["❯ ", "❯ "],
  ])("recognizes a returned %s prompt after changing directory", (before, after) => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.input(bytes("cd work\r"), before);
    tracker.output(after);
    expect(changed.mock.calls).toEqual([[true], [false]]);
  });

  it("uses shell markers for silent commands, multiline input and custom prompts", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.shellMarker("A");
    tracker.shellMarker("B");
    tracker.shellMarker("C");
    tracker.output("looks like the old prompt");
    expect(changed.mock.calls).toEqual([[true]]);
    tracker.shellMarker("D;1");
    expect(changed.mock.calls).toEqual([[true], [false]]);
    tracker.shellMarker("C");
    tracker.shellMarker("A");
    expect(changed.mock.calls).toEqual([[true], [false], [true], [false]]);
  });

  it("does not submit multiline bracketed paste, even when escape sequences are split", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    for (const part of ["\x1b[2", "00~first\rsecond\n", "\x1b[20", "1~"]) {
      tracker.input(bytes(part), "$ ");
    }
    expect(changed).not.toHaveBeenCalled();
    tracker.input(bytes("\r"), "$ firstsecond");
    tracker.output("$ ");
    expect(changed.mock.calls).toEqual([[true], [false]]);
  });

  it("does not stop a command on Ctrl+C until the shell actually returns", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.input(bytes("sleep 60\r"), prompt);
    tracker.input(bytes("\x03"), "");
    expect(changed.mock.calls).toEqual([[true]]);
    tracker.output(returnedLine);
    expect(changed.mock.calls).toEqual([[true], [false]]);
  });

  it("clears stale command state and shell markers on disconnect or reconnect", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.command(true);
    tracker.reset();
    tracker.input(bytes("pwd\r"), "$ ");
    tracker.output("$ ");
    expect(changed.mock.calls).toEqual([[true], [false], [true], [false]]);
  });
});

describe("terminal processing with an interactive program", () => {
  it.each(["agy.bat", "codex", "pi", "opencode", "claude", "gemini", "npx codex"])(
    "tracks %s working and idle on the main screen without shell markers",
    (command) => {
      const changed = vi.fn();
      const tracker = new TerminalProcessing(changed);
      tracker.input(bytes(`${command}\r`), prompt);
      tracker.output("❯ ", false, ["❯ "]);
      expect(changed).toHaveBeenLastCalledWith(false);
      tracker.input(bytes("build the app\r"), "❯ ");
      expect(changed).toHaveBeenLastCalledWith(false);
      tracker.output("❯ ", false, ["• Working (2s • esc to interrupt)", "❯ "]);
      expect(changed).toHaveBeenLastCalledWith(true);
      tracker.output("❯ ", false, ["• Working (60s • esc to interrupt)", "❯ "]);
      expect(changed).toHaveBeenLastCalledWith(true);
      tracker.output("❯ ", false, ["Done", "❯ ", "? for shortcuts"]);
      expect(changed).toHaveBeenLastCalledWith(false);
      tracker.output(prompt);
      tracker.input(bytes("sleep 60\r"), prompt);
      expect(changed).toHaveBeenLastCalledWith(true);
    },
  );

  it("tracks alternate-screen agent work without requiring progress integration", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.shellMarker("A");
    tracker.input(bytes("opencode\r"), prompt);
    tracker.shellMarker("C");
    tracker.output("", true, ["esc interrupt"]);
    expect(changed).toHaveBeenLastCalledWith(true);
    tracker.output("", true, ["Ask anything", "Enter to submit"]);
    expect(changed).toHaveBeenLastCalledWith(false);
  });

  it("stays idle at approval prompts and does not treat help as work", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.input(bytes("agy.bat\r"), prompt);
    tracker.output("", true, ["Working (esc to cancel)"]);
    expect(changed).toHaveBeenLastCalledWith(true);
    tracker.output("", true, ["Do you want to allow this command?", "esc to cancel"]);
    expect(changed).toHaveBeenLastCalledWith(false);
    tracker.output("", true, ["Enter to submit, Esc to cancel"]);
    expect(changed).toHaveBeenLastCalledWith(false);
  });

  it("keeps work active while AntiGravity erases and repaints its status footer", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.input(bytes("agy.bat\r"), prompt);
    tracker.output("> ", false, ["> ", "? for shortcuts"]);
    tracker.output("> ", false, ["> ", "esc to cancel"]);
    expect(changed).toHaveBeenLastCalledWith(true);
    for (let frame = 0; frame < 5; frame++) {
      tracker.output("> ", false, ["streaming reply", "────────", "> ", "────────"]);
      expect(changed).toHaveBeenLastCalledWith(true);
      tracker.output("> ", false, ["streaming reply", "> ", "esc to cancel"]);
    }
    expect(changed.mock.calls).toEqual([[true], [false], [true]]);
    tracker.output("> ", false, ["finished reply", "> ", "? for shortcuts"]);
    expect(changed).toHaveBeenLastCalledWith(false);
  });

  it("does not mistake Pi's startup help for active work", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.input(bytes("pi\r"), prompt);
    tracker.output("", false, ["esc interrupt · ctrl+c/ctrl+d clear/exit · / commands · ! bash"]);
    expect(changed).toHaveBeenLastCalledWith(false);
  });

  it("does not classify ordinary shell arguments as an agent launch", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.input(bytes("echo codex\r"), prompt);
    tracker.output("");
    expect(changed.mock.calls).toEqual([[true]]);
  });

  it.each(["4;0", "4;2", "4;4;50"])("stops for progress state %s", (state) => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.progress("4;1;20");
    tracker.output("", true);
    tracker.progress(state);
    tracker.output("", true);
    expect(changed.mock.calls).toEqual([[true], [false]]);
  });

  it.each(["notification", "4;5", "4;3;101", "4;1;NaN", "4;3;0;extra"])(
    "ignores unrelated or invalid OSC 9 payload %s",
    (data) => {
      const changed = vi.fn();
      const tracker = new TerminalProcessing(changed);
      expect(tracker.progress(data)).toBe(false);
      expect(changed).not.toHaveBeenCalled();
    },
  );

  it("resets agent progress on reconnect and returning shell markers", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.progress("4;3");
    tracker.reset();
    tracker.input(bytes("sleep 60\r"), prompt);
    tracker.output("");
    expect(changed).toHaveBeenLastCalledWith(true);
    tracker.progress("4;3");
    tracker.shellMarker("A");
    tracker.shellMarker("C");
    tracker.output("");
    expect(changed).toHaveBeenLastCalledWith(true);
    tracker.shellMarker("D;0");
    expect(changed).toHaveBeenLastCalledWith(false);
  });

  it("does not let a startup progress-clear marker disable ordinary shell commands", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.progress("4;0");
    tracker.input(bytes("sleep 60\r"), prompt);
    tracker.output("");
    expect(changed).toHaveBeenLastCalledWith(true);
  });

  it("keeps agent progress active across alternate-screen redraws and clears on completion", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.input(bytes("agy.bat\r"), prompt);
    tracker.progress("4;3");
    tracker.output("", true);
    tracker.output("", true);
    expect(changed).toHaveBeenLastCalledWith(true);
    tracker.progress("4;0");
    tracker.output("", true);
    expect(changed).toHaveBeenLastCalledWith(false);
  });

  it("clears main-screen agent activity without waiting for the outer shell prompt", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.shellMarker("C");
    tracker.progress("4;3");
    tracker.progress("4;0");
    tracker.output("❯ ");
    tracker.input(bytes("hello\r"), "❯ ");
    expect(changed.mock.calls).toEqual([[true], [false]]);
  });

  it("reads the status area only while a coding agent runs", () => {
    const status = vi.fn(() => ["esc to interrupt"]);
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.input(bytes("make\r"), prompt);
    tracker.output(busyLine, false, status);
    tracker.output(returnedLine, false, status);
    expect(status).not.toHaveBeenCalled();

    tracker.input(bytes("codex\r"), prompt);
    tracker.output("Welcome", true, status);
    expect(status).toHaveBeenCalledOnce();
    expect(changed).toHaveBeenLastCalledWith(true);
  });

  function launchAgent() {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.input(bytes("agent\r"), prompt);
    tracker.output("Welcome", true);
    return { changed, tracker };
  }

  it("stops spinning as soon as the agent takes the screen", () => {
    const { changed } = launchAgent();
    expect(changed.mock.calls).toEqual([[true], [false]]);
  });

  it("stays idle while an idle agent redraws its composer", () => {
    const { changed, tracker } = launchAgent();
    for (let frame = 0; frame < 20; frame++) {
      tracker.input(bytes("x"), "> ", true);
      tracker.output("> build the app", true);
    }
    expect(changed.mock.calls).toEqual([[true], [false]]);
  });

  it("only spins when the agent reports its own work through a marker", () => {
    const { changed, tracker } = launchAgent();
    tracker.input(bytes("build the app\r"), "> ", true);
    tracker.output("> ", true);
    expect(changed.mock.calls).toEqual([[true], [false]]);
    tracker.shellMarker("C");
    expect(changed.mock.calls).toEqual([[true], [false], [true]]);
    tracker.shellMarker("D;0");
    expect(changed.mock.calls).toEqual([[true], [false], [true], [false]]);
  });

  it("returns idle once the agent exits and the shell prompt comes back", () => {
    const { changed, tracker } = launchAgent();
    tracker.output(prompt);
    tracker.output(prompt);
    expect(changed.mock.calls).toEqual([[true], [false]]);
    tracker.input(bytes("ls\r"), prompt);
    expect(changed.mock.calls).toEqual([[true], [false], [true]]);
    tracker.output(busyLine);
    tracker.output(prompt);
    expect(changed.mock.calls).toEqual([[true], [false], [true], [false]]);
  });

  it("never spins for an agent whose screen hides the prompt", () => {
    const { changed, tracker } = launchAgent();
    for (let frame = 0; frame < 5; frame++) tracker.output("composer", true);
    tracker.output(prompt);
    tracker.output(prompt);
    expect(changed.mock.calls).toEqual([[true], [false]]);
  });

  it("does not read typing into an agent as a shell command", () => {
    const { changed, tracker } = launchAgent();
    tracker.input(bytes("build the app\r"), "> ", true);
    tracker.output("> ", true);
    expect(changed.mock.calls).toEqual([[true], [false]]);
  });

  it("stops when the program takes the screen", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.input(bytes("agent\r"), prompt);
    tracker.output("> ", true);
    expect(changed.mock.calls).toEqual([[true], [false]]);
    tracker.output("> ", true);
    expect(changed.mock.calls).toEqual([[true], [false]]);
  });

  it("keeps an ordinary full-screen program silent until it exits", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.input(bytes("vim\r"), prompt);
    tracker.output("~", true);
    tracker.output("~", true);
    tracker.output(prompt);
    tracker.output(prompt);
    expect(changed.mock.calls).toEqual([[true], [false]]);
  });
});

describe("commands submitted at the shell prompt", () => {
  const track = () => {
    const submitted = vi.fn();
    return { submitted, tracker: new TerminalProcessing(vi.fn(), undefined, submitted) };
  };

  it("reports the typed command once the shell echoes it", () => {
    const { submitted, tracker } = track();
    tracker.input(bytes("n"), prompt);
    tracker.input(bytes("pm run dev"), `${prompt}n`);
    tracker.input(bytes("\r"), `${prompt}npm run dev`);
    expect(submitted.mock.calls).toEqual([["npm run dev"]]);
  });

  it("keeps the typed word when the shell renders a suggestion after it", () => {
    const { submitted, tracker } = track();
    tracker.input(bytes("cl"), "PS C:\\> ");
    tracker.input(bytes("\r"), "PS C:\\> claude --resume");
    expect(submitted.mock.calls).toEqual([["cl"]]);
  });

  it("reads the rendered line after history recall or completion", () => {
    const { submitted, tracker } = track();
    tracker.input(bytes("\x1b[A"), prompt);
    tracker.input(bytes("\r"), `${prompt}htop -d 5`);
    tracker.output(prompt);
    tracker.input(bytes("vi\t"), prompt);
    tracker.input(bytes("\r"), `${prompt}vim notes.txt`);
    expect(submitted.mock.calls).toEqual([["htop -d 5"], ["vim notes.txt"]]);
  });

  it("never reports input the shell did not echo", () => {
    const { submitted, tracker } = track();
    tracker.input(bytes("secret-password"), "Password: ");
    tracker.input(bytes("\r"), "Password: ");
    expect(submitted).not.toHaveBeenCalled();
  });

  it("reports a command whose last screen row holds only the end of its last word", () => {
    const { submitted, tracker } = track();
    tracker.input(bytes("node server.js --name long-value & echo DONE"), prompt);
    tracker.input(bytes("\r"), "DONE");
    expect(submitted.mock.calls).toEqual([["node server.js --name long-value & echo DONE"]]);
  });

  it("does not report text the terminal never echoed", () => {
    const { submitted, tracker } = track();
    tracker.input(bytes("hunter2"), "Enter passphrase: ");
    tracker.input(bytes("\r"), "Enter passphrase: ");
    expect(submitted).not.toHaveBeenCalled();
  });

  it("ignores input to a running command or program, and blank or wrapped lines", () => {
    const { submitted, tracker } = track();
    tracker.input(bytes("python\r"), `${prompt}python`);
    expect(submitted.mock.calls).toEqual([["python"]]);
    tracker.output(">>> ");
    tracker.input(bytes("print(1)\r"), ">>> print(1)");
    tracker.output(prompt);
    tracker.input(bytes("\r"), prompt);
    tracker.input(bytes("\x1b[A"), prompt);
    tracker.input(bytes("\r"), "wrapped continuation of a long line");
    tracker.output(prompt);
    tracker.input(bytes("vim"), prompt, true);
    tracker.input(bytes("\r"), `${prompt}vim`, true);
    expect(submitted.mock.calls).toEqual([["python"]]);
  });

  it.each([
    ["e", `e${prompt}`, `e${prompt}echo READY`, prompt],
    ["", "C:\\>ec", "C:\\>echo READY", "C:\\>"],
  ])(
    "does not take input typed before the first prompt for the prompt (%j)",
    (afterFirst, rendering, line, returned) => {
      const changed = vi.fn();
      const submitted = vi.fn();
      const tracker = new TerminalProcessing(changed, undefined, submitted);
      tracker.input(bytes("e"), "");
      tracker.input(bytes("c"), afterFirst);
      tracker.input(bytes("ho READY"), rendering);
      tracker.input(bytes("\r"), line);
      tracker.output(busyLine);
      tracker.output(returned);
      expect(submitted).not.toHaveBeenCalled();
      expect(changed).not.toHaveBeenCalled();
      tracker.input(bytes("node"), returned);
      tracker.input(bytes("\r"), `${returned}node`);
      tracker.output(busyLine);
      expect(submitted.mock.calls).toEqual([["node"]]);
      tracker.output(returned);
      expect(changed.mock.calls).toEqual([[true], [false]]);
    },
  );

  it("still reports commands when shell markers own the busy state", () => {
    const { submitted, tracker } = track();
    tracker.shellMarker("A");
    tracker.input(bytes("make\r"), `${prompt}make`);
    expect(submitted.mock.calls).toEqual([["make"]]);
  });
});

describe("interactive shell switches", () => {
  const rootPrompt = "root@host:/home/dev# ";

  it.each(["sudo su", "sudo su -", "su", "su -", "sudo -i", "sudo -s", "sudo -u root -i"])(
    "does not keep %s spinning when reported by Control Room shell markers and still tracks commands inside the switched shell",
    (command) => {
      const changed = vi.fn();
      const tracker = new TerminalProcessing(changed);
      tracker.command(false);
      tracker.input(bytes(`${command}\r`), `${prompt}${command}`);
      tracker.command(true, command);
      expect(changed).not.toHaveBeenCalled();

      tracker.input(bytes("secret-password"), "[sudo] password for dev: ");
      tracker.input(bytes("\r"), "[sudo] password for dev: ");
      expect(changed).not.toHaveBeenCalled();

      tracker.output(rootPrompt);
      expect(changed).not.toHaveBeenCalled();

      tracker.input(bytes("sleep 60\r"), rootPrompt);
      expect(changed.mock.calls).toEqual([[true]]);
      tracker.output(busyLine);
      expect(changed.mock.calls).toEqual([[true]]);
      tracker.output(rootPrompt);
      expect(changed.mock.calls).toEqual([[true], [false]]);

      tracker.input(bytes("exit\r"), rootPrompt);
      tracker.command(false);
      expect(changed).toHaveBeenLastCalledWith(false);
    },
  );

  it("ignores OSC 133;C after OSC 633;E reports sudo su", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.shellMarker("A");
    tracker.shellMarker("E;sudo su");
    tracker.shellMarker("C");
    expect(changed).not.toHaveBeenCalled();

    tracker.output(rootPrompt);
    tracker.input(bytes("apt update\r"), rootPrompt);
    expect(changed.mock.calls).toEqual([[true]]);
    tracker.output(rootPrompt);
    expect(changed.mock.calls).toEqual([[true], [false]]);
  });

  it("ignores OSC 133;C without OSC 633;E when sudo su was typed at the prompt", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.shellMarker("A");
    tracker.input(bytes("sudo su\r"), `${prompt}sudo su`);
    tracker.shellMarker("C");
    expect(changed).not.toHaveBeenCalled();
  });

  it("handles sudo su and exit in an unmarked shell without getting stuck", () => {
    const changed = vi.fn();
    const tracker = new TerminalProcessing(changed);
    tracker.input(bytes("sudo su\r"), prompt);
    tracker.output(rootPrompt);
    expect(changed).not.toHaveBeenCalled();

    tracker.input(bytes("sleep 10\r"), rootPrompt);
    tracker.output(busyLine);
    tracker.output(rootPrompt);
    expect(changed.mock.calls).toEqual([[true], [false]]);

    tracker.input(bytes("exit\r"), rootPrompt);
    tracker.output(prompt);
    expect(changed.mock.calls).toEqual([[true], [false], [true], [false]]);
  });

  it.each(["su -c 'sleep 60'", "sudo su -c 'make'", "sudo -i apt update"])(
    "still tracks non-interactive command %s as running",
    (command) => {
      const changed = vi.fn();
      const tracker = new TerminalProcessing(changed);
      tracker.command(true, command);
      expect(changed.mock.calls).toEqual([[true]]);
      tracker.command(false);
      expect(changed.mock.calls).toEqual([[true], [false]]);
    },
  );
});
