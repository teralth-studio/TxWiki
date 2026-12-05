import { useEffect, useState } from "react";
import {
  BookOpen,
  Globe,
  Sun,
  Moon,
  ChevronDown,
  UserRound,
  Settings,
  Layers,
  Menu,
  Search,
  Cookie,
  X,
  ArrowUpRight,
  Check,
  FileText,
} from "lucide-react";
import { Avatar, Button, IconButton, Modal, type Surface, type Theme } from "../shared/components";
import { Wiki, wikiSamples } from "../public/Wiki";
import { PublicProfile, profileSamples, type ProfileTab } from "../public_profile/PublicProfile";
import { UserSettings, settingsSamples, settingsSections, type SettingsSection } from "../profile_settings/UserSettings";
export interface ShowcaseProps {
  initialSurface?: Surface;
  initialSample?: string;
  initialSection?: SettingsSection;
  initialTab?: ProfileTab;
}
export function Showcase({
  initialSurface = "wiki",
  initialSample,
  initialSection = "Public profile",
  initialTab = "Profile",
}: ShowcaseProps) {
  const [surface, setSurface] = useState<Surface>(initialSurface);
  const [theme, setTheme] = useState<Theme>("light");
  const [wikiSample, setWikiSample] = useState(
    initialSurface === "wiki" && initialSample ? initialSample : "article",
  );
  const [profileSample, setProfileSample] = useState(
    initialSurface === "profile" && initialSample ? initialSample : "full",
  );
  const [settingsSample, setSettingsSample] = useState("default");
  const [section, setSection] = useState<SettingsSection>(initialSection);
  const [menuOpen, setMenuOpen] = useState(false);
  const [popover, setPopover] = useState<"account" | "language" | null>(null);
  const [modal, setModal] = useState<"variants" | "search" | null>(null);
  const [cookies, setCookies] = useState(true);
  const sample =
    surface === "wiki" ? wikiSample : surface === "profile" ? profileSample : settingsSample;
  const setSample = (s: string) => {
    if (s === "open-menu") {
      setMenuOpen(true);
      return;
    }
    if (surface === "wiki") setWikiSample(s);
    else if (surface === "profile") setProfileSample(s);
    else setSettingsSample(s);
  };
  const changeSurface = (s: Surface) => {
    setSurface(s);
    setPopover(null);
    setMenuOpen(false);
  };
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    return () => document.documentElement.classList.remove("dark");
  }, [theme]);
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setModal(null);
        setPopover(null);
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
  return (
    <div className="app">
      <header className="topbar">
        <button
          className="brand border-0 bg-transparent p-0"
          onClick={() => {
            changeSurface("wiki");
            setWikiSample("home");
          }}
          aria-label="TxWiki home"
        >
          <span className="brand-mark">
            <BookOpen strokeWidth={2} />
          </span>
          <span>
            TxWiki<span className="text-muted-foreground">.</span>
          </span>
        </button>
        <nav className="top-links" aria-label="Main navigation">
          <button
            className={surface === "wiki" && wikiSample !== "spaces" ? "active" : ""}
            onClick={() => {
              changeSurface("wiki");
              setWikiSample("article");
            }}
          >
            Documentation
          </button>
          <button
            className={surface === "wiki" && wikiSample === "spaces" ? "active" : ""}
            onClick={() => {
              changeSurface("wiki");
              setWikiSample("spaces");
            }}
          >
            Spaces
          </button>
        </nav>
        <div className="header-actions">
          <IconButton
            icon={Menu}
            label="Open navigation"
            className="mobile-menu-button"
            onClick={() => setMenuOpen(!menuOpen)}
          />
          <IconButton
            icon={Layers}
            label="Design variants"
            onClick={() => {
              setModal("variants");
              setPopover(null);
            }}
          />
          <IconButton
            icon={Globe}
            label="Select language"
            className="language-trigger"
            onClick={() => setPopover(popover === "language" ? null : "language")}
          />
          <IconButton
            icon={theme === "light" ? Moon : Sun}
            label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
            onClick={() => setTheme(theme === "light" ? "dark" : "light")}
          />
          <span className="header-divider" />
          <Button
            variant="ghost"
            className="account-button"
            onClick={() => setPopover(popover === "account" ? null : "account")}
            aria-label="AM Alex Morgan account menu"
          >
            <span aria-hidden="true" className="inline-flex"><Avatar /></span>{" "}
            <span className="account-name">Alex Morgan</span>
            <ChevronDown size={12} />
          </Button>
        </div>
        {popover === "account" && (
          <div className="popover">
            <div className="popover-heading">
              Alex Morgan<small>@alexmorgan</small>
            </div>
            <div className="border-t border-border my-1" />
            <Button variant="ghost" onClick={() => changeSurface("profile")}>
              <UserRound />
              Public profile <ArrowUpRight className="ml-auto" />
            </Button>
            <Button variant="ghost" onClick={() => changeSurface("settings")}>
              <Settings />
              Personal settings <ArrowUpRight className="ml-auto" />
            </Button>
          </div>
        )}
        {popover === "language" && (
          <div className="popover">
            {["English", "Español", "Deutsch", "Français"].map((s, i) => (
              <Button key={s} variant="ghost">
                {s}
                {i === 0 && <Check className="ml-auto" />}
              </Button>
            ))}
          </div>
        )}
      </header>
      {surface === "wiki" ? (
        <Wiki
          sample={wikiSample}
          onSample={(s) => {
            if (s === "open-menu") setMenuOpen(true);
            else setWikiSample(s);
          }}
          onSearch={() => setModal("search")}
          menuOpen={menuOpen}
          onCloseMenu={() => setMenuOpen(false)}
        />
      ) : surface === "profile" ? (
        <PublicProfile
          key={profileSample}
          sample={profileSample}
          initialTab={initialTab}
          onSettings={() => {
            changeSurface("settings");
            setSection("Profile settings");
          }}
        />
      ) : (
        <UserSettings
          section={section}
          onSection={setSection}
          sample={settingsSample}
          menuOpen={menuOpen}
          onCloseMenu={() => setMenuOpen(false)}
          onPreview={(s) => {
            setProfileSample(s);
            changeSurface("profile");
          }}
        />
      )}
      {surface === "wiki" && cookies && (
        <div className="cookie-notice" role="complementary" aria-label="Cookie preferences">
          <Cookie size={15} />
          <p>This site uses cookies for essential preferences.</p>
          <Button variant="outline" onClick={() => setCookies(false)}>
            Dismiss
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close cookie notice"
            onClick={() => setCookies(false)}
          >
            <X size={12} />
          </Button>
        </div>
      )}
      {modal === "variants" && (
        <Modal title="Design variants" onClose={() => setModal(null)}>
          <div className="variant-row">
            <label>Surface</label>
            <div className="segmented">
              {(
                [
                  ["wiki", "Public wiki"],
                  ["profile", "Public profile"],
                  ["settings", "Personal settings"],
                ] as const
              ).map(([id, label]) => (
                <Button
                  key={id}
                  variant="ghost"
                  className={surface === id ? "selected" : ""}
                  onClick={() => changeSurface(id)}
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>
          <div className="variant-row">
            <label>Theme</label>
            <div className="segmented">
              <Button
                variant="ghost"
                className={theme === "light" ? "selected" : ""}
                onClick={() => setTheme("light")}
              >
                <Sun size={14} />
                Light
              </Button>
              <Button
                variant="ghost"
                className={theme === "dark" ? "selected" : ""}
                onClick={() => setTheme("dark")}
              >
                <Moon size={14} />
                Dark
              </Button>
            </div>
          </div>
          {surface === "settings" && (
            <div className="variant-row">
              <label>Settings section</label>
              <div className="sample-grid">
                {settingsSections.map(({ name, icon: Icon }) => (
                  <Button
                    variant="outline"
                    key={name}
                    className={section === name ? "selected" : ""}
                    onClick={() => setSection(name)}
                  >
                    <Icon />
                    {name}
                  </Button>
                ))}
              </div>
            </div>
          )}
          <div className="variant-row">
            <label>Visual sample</label>
            <div className="sample-grid">
              {(surface === "wiki"
                ? wikiSamples
                : surface === "profile"
                  ? profileSamples
                  : settingsSamples
              ).map(([id, label]) => (
                <Button
                  key={id}
                  variant="outline"
                  className={sample === id ? "selected" : ""}
                  onClick={() => setSample(id)}
                >
                  {label}
                  {sample === id && <Check className="ml-auto" />}
                </Button>
              ))}
            </div>
          </div>
          <div className="flex justify-end border-t border-border pt-4">
            <Button onClick={() => setModal(null)}>
              View sample <ArrowUpRight />
            </Button>
          </div>
        </Modal>
      )}
      {modal === "search" && (
        <Modal title="Search documentation" onClose={() => setModal(null)}>
          <label className="field">
            <span className="field-label">Search</span>
            <input readOnly value="Getting started" />
          </label>
          <div className="mt-5">
            <div className="nav-label !mx-0">DOCUMENTATION</div>
            {["Introduction", "Quick start", "Project structure"].map((s) => (
              <Button
                className="w-full justify-start mb-1"
                variant="ghost"
                key={s}
                onClick={() => {
                  setWikiSample("article");
                  setModal(null);
                }}
              >
                <FileText />
                {s}
                <ArrowUpRight className="ml-auto" />
              </Button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
