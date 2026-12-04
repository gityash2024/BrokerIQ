import {
  Building2,
  CalendarDays,
  ClipboardList,
  FileText,
  FolderOpen,
  IndianRupee,
  Layers,
  MapPin,
  MessageSquare,
  Settings2,
  ShieldCheck,
  UsersRound,
  UserRound,
  type LucideIcon,
} from 'lucide-react-native';

export function workspaceIcon(title: string): LucideIcon {
  if (/team|member|agent|टीम/i.test(title)) return UsersRound;
  if (/owner|contact|profile|account/i.test(title)) return UserRound;
  if (/address|location|localit|sector|directory/i.test(title)) return MapPin;
  if (/date|visit|schedule|today|follow.up/i.test(title)) return CalendarDays;
  if (/price|budget|invoice|payment|transaction/i.test(title)) return IndianRupee;
  if (/requirement|lead|task|review/i.test(title)) return ClipboardList;
  if (/permission|access|kyc|privacy|consent/i.test(title)) return ShieldCheck;
  if (/folder|inventory/i.test(title)) return FolderOpen;
  if (/chat|inbox|message|whatsapp/i.test(title)) return MessageSquare;
  if (/document|agreement|capture|import|pdf/i.test(title)) return FileText;
  if (/setting|automation|integration/i.test(title)) return Settings2;
  if (/module|feature/i.test(title)) return Layers;
  return Building2;
}
