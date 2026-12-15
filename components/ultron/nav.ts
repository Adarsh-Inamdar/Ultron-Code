import {
  Brain,
  CandlestickChart,
  Cpu,
  FileText,
  ListTodo,
  Mail,
  NotebookPen,
  Phone,
  Settings,
  SquarePlay,
  Video,
  Workflow,
} from "lucide-react";

export const NAV = [
  { href: "/core", label: "Core", icon: Cpu },
  { href: "/notes", label: "Notes", icon: NotebookPen },
  { href: "/tasks", label: "Tasks", icon: ListTodo },
  { href: "/youtube", label: "YouTube", icon: SquarePlay },
  { href: "/meetings", label: "Meetings", icon: Video },
  { href: "/mail", label: "Mail", icon: Mail },
  { href: "/docs", label: "Docs", icon: FileText },
  { href: "/calls", label: "Calls", icon: Phone },
  { href: "/stocks", label: "Stocks", icon: CandlestickChart },
  { href: "/automations", label: "Rules", icon: Workflow },
  { href: "/memory", label: "Memory", icon: Brain },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;
