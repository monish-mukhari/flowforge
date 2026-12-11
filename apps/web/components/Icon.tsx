import {
  Workflow,
  Plug,
  History,
  LayoutTemplate,
  Wallet,
  Users,
  Menu,
  Search,
  Sun,
  Moon,
  CircleCheck,
  FilePenLine,
  ListOrdered,
  Webhook,
  Globe,
  Clock3,
  ListFilter,
  GitBranch,
  Braces,
  Timer,
  Repeat2,
  Plus,
  Trash2,
  X,
  Copy,
  LogOut,
  GripVertical,
  ChevronDown,
  ChevronRight,
  Layers,
  FileText,
  Mail,
  Check,
  Building2,
  Link as LinkIcon,
  Star,
  EllipsisVertical,
  Pencil,
  Download,
  Upload,
  Settings,
  UserRound,
  ShieldCheck,
  ArrowLeft,
  PanelLeft,
} from "lucide-react";

const icons = {
  workflow: Workflow,
  connections: Plug,
  connection: Plug,
  history: History,
  templates: LayoutTemplate,
  template: LayoutTemplate,
  crypto: Wallet,
  workspace: Users,
  menu: Menu,
  search: Search,
  sun: Sun,
  moon: Moon,
  published: CircleCheck,
  draft: FilePenLine,
  action: ListOrdered,
  webhook: Webhook,
  http: Globe,
  schedule: Clock3,
  polling: History,
  filter: ListFilter,
  branch: GitBranch,
  transform: Braces,
  delay: Timer,
  loop: Repeat2,
  plus: Plus,
  trash: Trash2,
  close: X,
  copy: Copy,
  logout: LogOut,
  grip: GripVertical,
  chevron: ChevronDown,
  next: ChevronRight,
  run: History,
  spark: Workflow,
  layers: Layers,
  file: FileText,
  check: Check,
  building: Building2,
  email: Mail,
  link: LinkIcon,
  star: Star,
  more: EllipsisVertical,
  rename: Pencil,
  download: Download,
  upload: Upload,
  settings: Settings,
  profile: UserRound,
  security: ShieldCheck,
  back: ArrowLeft,
  panel: PanelLeft,
};
export type IconName = keyof typeof icons;

/** FlowForge's shared UI icon set: 24px geometry, 1.5px strokes, no fills. */
export function Icon({
  name,
  size = 18,
  className = "",
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  const Component = icons[name];
  return (
    <Component
      size={size}
      strokeWidth={1.5}
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    />
  );
}
