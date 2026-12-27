import {
  Cog,
  Cpu,
  FolderSearch,
  HardDrive,
  Layers,
  Plug,
  Target,
  Timer,
  UserCog,
  type LucideIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  agent: UserCog,
  automount: HardDrive,
  device: Cpu,
  mount: HardDrive,
  path: FolderSearch,
  scope: Layers,
  slice: Layers,
  socket: Plug,
  swap: HardDrive,
  target: Target,
  timer: Timer,
};

/** The kind of a unit or service, in the tile that starts its row. */
export function ServiceIcon({ kind }: { kind?: string }) {
  const Icon = ICONS[kind ?? ""] ?? Cog;
  return (
    <span className="row-tile" aria-hidden="true">
      <Icon size={15} strokeWidth={1.7} />
    </span>
  );
}
