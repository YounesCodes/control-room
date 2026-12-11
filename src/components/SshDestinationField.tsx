import { useId, useState } from "react";
import { hostSuggestions, hostSummary } from "../lib/ssh-config-hosts";
import type { SshConfigHost } from "../types";

export function SshDestinationField({
  value,
  onChange,
  hosts,
  savedDestinations,
  onPick,
}: {
  value: string;
  onChange: (value: string) => void;
  hosts: SshConfigHost[];
  savedDestinations: string[];
  onPick: (host: SshConfigHost) => void;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const suggestions = open ? hostSuggestions(hosts, savedDestinations, value) : [];
  const active = suggestions[activeIndex];
  const configured = hosts.find((host) => host.alias.toLowerCase() === value.trim().toLowerCase());
  const configuredSummary = configured && hostSummary(configured);

  function pick(host: SshConfigHost) {
    setOpen(false);
    setActiveIndex(-1);
    onPick(host);
  }

  const typed = value.trim().toLowerCase();

  return (
    <label>
      <span>SSH destination</span>
      <span className="ssh-destination-input">
        <input
          aria-label="SSH destination"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={suggestions.length > 0}
          aria-controls={suggestions.length ? listId : undefined}
          aria-activedescendant={active ? `${listId}-${activeIndex}` : undefined}
          value={value}
          onChange={(event) => {
            setOpen(true);
            setActiveIndex(-1);
            onChange(event.target.value);
          }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={() => {
            setOpen(false);
            setActiveIndex(-1);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || !suggestions.length) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const last = suggestions.length - 1;
              setActiveIndex(
                event.key === "ArrowDown"
                  ? activeIndex >= last
                    ? 0
                    : activeIndex + 1
                  : activeIndex <= 0
                    ? last
                    : activeIndex - 1,
              );
            } else if (event.key === "Enter" && active) {
              event.preventDefault();
              pick(active);
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
              setActiveIndex(-1);
            }
          }}
          placeholder="e.g. 192.0.2.10 or my-server"
          maxLength={255}
          required
          spellCheck={false}
          autoComplete="off"
        />
        {suggestions.length > 0 && (
          <ul
            className="ssh-host-suggestions"
            id={listId}
            role="listbox"
            aria-label="SSH config hosts"
          >
            {suggestions.map((host, index) => {
              const summary = hostSummary(host);
              const start = typed ? host.alias.toLowerCase().indexOf(typed) : -1;
              return (
                <li
                  key={host.alias}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={index === activeIndex}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pick(host)}
                >
                  <span className="ssh-host-alias">
                    {start >= 0 ? (
                      <>
                        {host.alias.slice(0, start)}
                        <mark>{host.alias.slice(start, start + typed.length)}</mark>
                        {host.alias.slice(start + typed.length)}
                      </>
                    ) : (
                      host.alias
                    )}
                  </span>
                  {summary && (
                    <>
                      <span className="sr-only">, </span>
                      <span className="ssh-host-summary">{summary}</span>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </span>
      <small>
        {configured
          ? configuredSummary
            ? `From your SSH config: ${configuredSummary}`
            : "From your SSH config."
          : "Uses your OpenSSH configuration."}
      </small>
    </label>
  );
}
