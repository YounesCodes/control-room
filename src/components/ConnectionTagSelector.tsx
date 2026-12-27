import { Settings } from "lucide-react";
import { tagBadgeStyle } from "../lib/connection-tag-color";
import { MAX_TAGS_PER_CONNECTION } from "../lib/connection-validation";
import type { ConnectionTag } from "../types";

export function ConnectionTagSelector({
  knownTags,
  selectedTagIds,
  onToggle,
}: {
  knownTags: ConnectionTag[];
  selectedTagIds: string[];
  onToggle: (id: string) => void;
}) {
  const excess = selectedTagIds.length - MAX_TAGS_PER_CONNECTION;
  return (
    <div className="connection-tag-selector">
      <span>Tags</span>
      {knownTags.length ? (
        <div className="known-tag-list" aria-label="Available tags">
          {knownTags.map((tag) => (
            <button
              className="connection-tag-badge"
              style={tagBadgeStyle(tag.color)}
              type="button"
              aria-pressed={selectedTagIds.includes(tag.id)}
              disabled={
                !selectedTagIds.includes(tag.id) && selectedTagIds.length >= MAX_TAGS_PER_CONNECTION
              }
              key={tag.id}
              onClick={() => onToggle(tag.id)}
            >
              {tag.name}
            </button>
          ))}
        </div>
      ) : (
        <small>
          Create tags in{" "}
          <span className="control-reference">
            <Settings size={13} aria-hidden="true" />
            Settings
          </span>
          , under Connections &amp; Permissions, then assign them here.
        </small>
      )}
      {!!knownTags.length && (
        <small>
          {excess > 0
            ? `Remove ${excess} ${excess === 1 ? "tag" : "tags"} to continue.`
            : `Select up to ${MAX_TAGS_PER_CONNECTION} local tags.`}
        </small>
      )}
    </div>
  );
}

export function toggledTagIds(current: string[], id: string) {
  return current.includes(id)
    ? current.filter((tagId) => tagId !== id)
    : current.length < MAX_TAGS_PER_CONNECTION
      ? [...current, id]
      : current;
}
