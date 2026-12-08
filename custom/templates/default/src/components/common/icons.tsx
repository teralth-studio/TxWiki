import {
  Activity, AlertTriangle, Archive, Blocks, BookOpen, Braces, Download, FileText, Folder, Home, Info, KeyRound,
  Layers, MessageSquare, PenLine, RefreshCw, Search, Shield, SlidersHorizontal, type LucideIcon,
} from "lucide-react";
import { localImage } from "@/lib/api";
import type { SVGProps } from "react";

const MAP: Record<string, LucideIcon> = {
  book: BookOpen, download: Download, sliders: SlidersHorizontal, layers: Layers, search: Search,
  shield: Shield, archive: Archive, refresh: RefreshCw, home: Home, blocks: Blocks, pen: PenLine,
  message: MessageSquare, file: FileText, braces: Braces, key: KeyRound, alert: AlertTriangle,
  info: Info, activity: Activity, folder: Folder, "file-lines": FileText, "book-open": BookOpen, "layer-group": Layers, "circle-info": Info,
};

export function NamedIcon({ name, className }: { name: string | undefined; className?: string }) {
  if (!name || name === "none") return null;
  const image = localImage(name);
  if (image) return <img src={image} alt="" className={className} />;
  const icon = name.split(/\s+/).at(-1)?.replace(/^fa-/, "") || "";
  if (icon === "github") return <GitHubIcon className={className} />;
  if (icon === "discord") return <DiscordIcon className={className} />;
  if (icon === "google") return <GoogleIcon className={className} />;
  const I = Object.hasOwn(MAP, icon) ? MAP[icon] : /^fa-/.test(name) ? Folder : undefined;
  return I ? <I className={className} aria-hidden /> : null;
}

type P = SVGProps<SVGSVGElement>;
export const GitHubIcon = (p: P) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...p}>
    <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.26 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
  </svg>
);
export const GoogleIcon = (p: P) => (
  <svg viewBox="0 0 24 24" aria-hidden {...p}>
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.56c2.08-1.92 3.28-4.74 3.28-8.09Z" />
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.56-2.76c-.98.66-2.24 1.06-3.72 1.06-2.86 0-5.29-1.93-6.16-4.53H2.17v2.85A11 11 0 0 0 12 23Z" />
    <path fill="#FBBC05" d="M5.84 14.11a6.6 6.6 0 0 1 0-4.22V7.04H2.17a11 11 0 0 0 0 9.92l3.67-2.85Z" />
    <path fill="#EA4335" d="M12 5.36c1.62 0 3.06.56 4.2 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.17 7.04l3.67 2.85C6.71 7.29 9.14 5.36 12 5.36Z" />
  </svg>
);
export const DiscordIcon = (p: P) => (
  <svg viewBox="0 0 24 24" fill="#5865F2" aria-hidden {...p}>
    <path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 2.9l-.6 1.2a18.3 18.3 0 0 0-5.5 0l-.6-1.2A19.7 19.7 0 0 0 3.7 4.4 20.3 20.3 0 0 0 .2 18.1a19.9 19.9 0 0 0 6 3l1.3-2.1a12.9 12.9 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.1 0l.5.4a12.9 12.9 0 0 1-2 1l1.3 2.1a19.8 19.8 0 0 0 6-3 20.2 20.2 0 0 0-3.6-13.7ZM8.1 15.4c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4Zm7.8 0c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4Z" />
  </svg>
);
export function ProviderIcon({ id, className }: { id: string; className?: string }) {
  if (id === "google") return <GoogleIcon className={className} />;
  if (id === "discord") return <DiscordIcon className={className} />;
  return <GitHubIcon className={className} />;
}
export const PROVIDER_NAME: Record<string, string> = { google: "Google", discord: "Discord", github: "GitHub" };
