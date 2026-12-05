import { useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  BookOpen,
  Layers,
  Search,
  ChevronDown,
  ChevronRight,
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
  Rocket,
  FileText,
  Folder,
  Settings2,
  Code2,
  Users,
  LifeBuoy,
  Info,
  Clock3,
  Copy,
  ThumbsUp,
  ThumbsDown,
  Menu,
  List,
  Home,
  Globe,
  Workflow,
  LayoutGrid,
  PanelLeft,
  MessageCircle,
} from "lucide-react";
import { Avatar, Button, Callout, Footer, SkeletonSample } from "../shared/components";
import { EditorMock } from "../shared/EditorMock";
export const wikiSamples = [
  ["article", "Article"],
  ["home", "Wiki home"],
  ["spaces", "All spaces"],
  ["space", "Documentation space"],
  ["editor", "TinyMCE mockup"],
  ["focus", "Editor focus"],
  ["loading", "Loading"],
  ["long", "Long headings"],
  ["states", "Content states"],
] as const;
const sections = [
  ["overview", "Overview"],
  ["getting-started", "Getting started"],
  ["structure", "Documentation structure"],
  ["spaces", "Spaces and pages"],
  ["organizing", "Organizing content"],
  ["formatting", "Content formatting"],
  ["configuration", "Configuration example"],
  ["next", "Next steps"],
];
const groups = [
  {
    title: "GETTING STARTED",
    items: [
      ["Introduction", BookOpen, "article"],
      ["Quick start", Rocket, "quick"],
      ["Project structure", Folder, "structure"],
    ],
  },
  {
    title: "DOCUMENTATION",
    items: [
      ["Spaces", Layers, "space"],
      ["Pages & navigation", FileText, "pages"],
      ["Content formatting", Code2, "formatting"],
      ["Collaboration", Users, "collaboration"],
    ],
  },
  {
    title: "REFERENCE",
    items: [
      ["Configuration", Settings2, "configuration"],
      ["Frequently asked questions", MessageCircle, "faq"],
    ],
  },
];
export function WikiSidebar({
  sample,
  onSample,
  onSearch,
  drawer = false,
}: {
  sample: string;
  onSample: (s: string) => void;
  onSearch: () => void;
  drawer?: boolean;
}) {
  return (
    <aside
      className={`sidebar scroll-panel ${drawer ? "drawer" : ""}`}
      aria-label="Documentation navigation"
    >
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button
            variant="outline"
            className="space-selector"
          >
            <span className="space-icon">
              <BookOpen size={16} />
            </span>
            <span className="text-left">
              <strong>Documentation</strong>
              <small>Public workspace</small>
            </span>
            <ChevronDown size={13} className="ml-auto" />
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="space-dropdown"
            align="start"
            sideOffset={8}
            collisionPadding={12}
            aria-label="Documentation spaces"
          >
            {["Documentation", "Engineering", "Team handbook"].map((t) => (
              <DropdownMenu.Item
                key={t}
                className="space-dropdown-item"
                onSelect={() => {
                  onSample("space");
                }}
              >
                <Layers />
                {t}
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <Button variant="outline" className="search-button" onClick={onSearch}>
        <Search size={16} />
        <span>Search docs…</span>
        <kbd>⌘ K</kbd>
      </Button>
      {groups.map((g) => (
        <div className="nav-group" key={g.title}>
          <div className="nav-label">{g.title}</div>
          {g.items.map(([name, Icon, id]) => {
            const I = Icon as typeof BookOpen;
            return (
              <div key={String(id)}>
                <button
                  className={`nav-item ${sample === id || (sample === "long" && id === "article") ? "selected" : ""}`}
                  onClick={() => onSample(String(id))}
                >
                  <I />
                  <span>{String(name)}</span>
                  {id === "pages" && <ChevronDown className="arrow" />}
                  {id === "space" && <ChevronRight className="arrow" />}
                </button>
                {id === "pages" && (
                  <div className="nav-sub">
                    <button className="nav-item" onClick={() => onSample("pages")}>
                      Creating a page
                    </button>
                    <button className="nav-item" onClick={() => onSample("navigation")}>
                      Navigation & hierarchy
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
      <div className="support-card">
        <LifeBuoy size={17} />
        <h2>Need a hand?</h2>
        <p>Find answers and guidance in the documentation.</p>
        <Button variant="outline" onClick={() => onSample("faq")}>
          Visit the help page <ArrowUpRight size={12} />
        </Button>
      </div>
    </aside>
  );
}
export function WikiToc({
  active,
  onSection,
  drawer = false,
}: {
  active: string;
  onSection: (s: string) => void;
  drawer?: boolean;
}) {
  return (
    <aside className={`toc scroll-panel ${drawer ? "drawer" : ""}`} aria-label="On this page">
      <h2>On this page</h2>
      <div className="toc-list">
        {sections.map(([id, label]) => (
          <button
            key={id}
            className={`${active === id ? "current" : ""} ${id === "spaces" ? "sub" : id === "organizing" ? "deep" : ""}`}
            onClick={() => onSection(id ?? "")}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="toc-info">
        <h2>Last updated</h2>
        <p>December 2, 2026</p>
        <a className="author-pill" href="#author" onClick={(e) => e.preventDefault()}>
          <Avatar />
          Alex Morgan
        </a>
      </div>
      <div className="toc-info">
        <h2>Tags</h2>
        <span className="tag">getting-started</span>
        <span className="tag">documentation</span>
        <span className="tag">basics</span>
      </div>
      <div className="toc-info">
        <p className="flex items-center gap-2">
          <Globe size={12} /> Public documentation
        </p>
      </div>
    </aside>
  );
}
function ArchitectureDiagram() {
  return (
    <figure className="doc-figure">
      <div
        className="system-diagram"
        role="img"
        aria-label="A workspace contains spaces, and each space contains pages"
      >
        <div className="diagram-node">
          <Workflow />
          <strong>Workspace</strong>
          <span>Your documentation</span>
        </div>
        <span className="diagram-line" />
        <div className="diagram-node">
          <Layers />
          <strong>Spaces</strong>
          <span>Related content</span>
        </div>
        <span className="diagram-line" />
        <div className="diagram-node">
          <FileText />
          <strong>Pages</strong>
          <span>Guides & reference</span>
        </div>
      </div>
      <figcaption>A simple hierarchy for your documentation.</figcaption>
    </figure>
  );
}
function QuickLinks({ onSample }: { onSample: (s: string) => void }) {
  return (
    <div className="quick-links">
      <button className="doc-card" onClick={() => onSample("quick")}>
        <div className="card-icon">
          <Rocket size={16} />
        </div>
        <strong className="doc-card-title">
          Quick start <ArrowUpRight />
        </strong>
        <p>Get familiar with your workspace and find your first guide.</p>
      </button>
      <button className="doc-card" onClick={() => onSample("spaces")}>
        <div className="card-icon">
          <Layers size={16} />
        </div>
        <strong className="doc-card-title">
          Explore spaces <ArrowUpRight />
        </strong>
        <p>Browse documentation organized by project and topic.</p>
      </button>
    </div>
  );
}
function ArticleEnd({ onSample }: { onSample: (s: string) => void }) {
  return (
    <>
      <div className="feedback">
        <span>Was this page helpful?</span>
        <div className="flex gap-2">
          <Button variant="outline" size="sm">
            <ThumbsUp />
            Yes
          </Button>
          <Button variant="outline" size="sm">
            <ThumbsDown />
            No
          </Button>
        </div>
      </div>
      <div className="page-nav">
        <button onClick={() => onSample("home")}>
          <ArrowLeft />
          <span>
            <small>Previous</small>
            <strong>Documentation home</strong>
          </span>
        </button>
        <button onClick={() => onSample("quick")}>
          <span>
            <small>Next</small>
            <strong>Quick start</strong>
          </span>
          <ArrowRight />
        </button>
      </div>
      <Footer />
    </>
  );
}
export function Wiki({
  sample,
  onSample,
  onSearch,
  menuOpen,
  onCloseMenu,
}: {
  sample: string;
  onSample: (s: string) => void;
  onSearch: () => void;
  menuOpen: boolean;
  onCloseMenu: () => void;
}) {
  const [tocOpen, setTocOpen] = useState(false);
  const [active, setActive] = useState("overview");
  const titles: Record<string, string> = {
    article: "Introduction",
    quick: "Quick start",
    structure: "Project structure",
    pages: "Pages & navigation",
    navigation: "Navigation & hierarchy",
    formatting: "Content formatting",
    collaboration: "Collaboration",
    configuration: "Configuration",
    faq: "Frequently asked questions",
    long: "Organizing documentation across teams and project workspaces",
  };
  const go = (s: string) => {
    onSample(s);
    onCloseMenu();
  };
  const goSection = (id: string) => {
    setActive(id);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    setTocOpen(false);
  };
  return (
    <>
      <div className="mobile-wiki-bar">
        <Button
          variant="ghost"
          onClick={() => {
            if (!menuOpen) onSample("open-menu");
            else onCloseMenu();
          }}
        >
          <PanelLeft size={14} />
          Documentation <ChevronDown size={12} />
        </Button>
        <Button variant="ghost" onClick={() => setTocOpen(!tocOpen)}>
          <List size={14} />
          On this page
        </Button>
      </div>
      {(menuOpen || tocOpen) && (
        <div
          className="drawer-backdrop"
          onClick={() => {
            onCloseMenu();
            setTocOpen(false);
          }}
        />
      )}
      <div className="wiki-grid">
        <WikiSidebar sample={sample} onSample={go} onSearch={onSearch} drawer={menuOpen} />
        <main
          className="reading-panel scroll-panel"
          key={sample}
          onScroll={(e) => {
            const panel = e.currentTarget;
            panel.classList.add("is-scrolling");
            window.setTimeout(() => panel.classList.remove("is-scrolling"), 900);
          }}
        >
          <article className="article">
            <div className="breadcrumb">
              <Home size={12} />
              <ChevronRight />
              <span>Documentation</span>
              <ChevronRight />
              <span className="current">
                {sample === "home"
                  ? "Home"
                  : sample === "spaces"
                    ? "Spaces"
                    : sample === "space"
                      ? "Overview"
                      : sample === "editor" || sample === "focus"
                        ? "Page editor"
                        : "Getting started"}
              </span>
            </div>
            {sample === "loading" ? (
              <SkeletonSample />
            ) : sample === "editor" || sample === "focus" ? (
              <>
                <div className="eyebrow">
                  <FileText size={13} /> DOCUMENTATION
                </div>
                <h1>Introduction</h1>
                <p className="lead">Page content</p>
                <EditorMock focused={sample === "focus"} />
                <div className="form-actions">
                  <Button variant="outline">Cancel</Button>
                  <Button>Save page</Button>
                </div>
                <Footer />
              </>
            ) : sample === "home" || sample === "spaces" || sample === "space" ? (
              <>
                <div className="eyebrow">
                  <BookOpen size={13} /> TXWIKI DOCUMENTATION
                </div>
                <h1>
                  {sample === "spaces"
                    ? "Spaces"
                    : sample === "space"
                      ? "Documentation"
                      : "Documentation home"}
                </h1>
                <p className="lead">
                  {sample === "spaces"
                    ? "Browse guides and reference material by workspace."
                    : "Guides, reference material, and shared knowledge for your projects."}
                </p>
                <QuickLinks onSample={go} />
                <h2>{sample === "spaces" ? "All spaces" : "Browse documentation"}</h2>
                <div className="quick-links">
                  {[
                    ["Documentation", "Getting started, guides, and reference."],
                    ["Engineering", "Architecture and development workflows."],
                    ["Team handbook", "Working agreements and shared practices."],
                  ].map(([title, desc]) => (
                    <button className="doc-card" key={title} onClick={() => go("space")}>
                      <div className="card-icon">
                        <Layers size={16} />
                      </div>
                      <h3>
                        {title}
                        <ArrowUpRight />
                      </h3>
                      <p>{desc}</p>
                    </button>
                  ))}
                </div>
                <h2>Recently updated</h2>
                {["Introduction", "Pages & navigation", "Configuration"].map((t) => (
                  <div className="settings-row" key={t}>
                    <div className="row-icon">
                      <FileText />
                      <div>
                        <strong>{t}</strong>
                        <p>Documentation · Updated December 2</p>
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => go("article")}
                      aria-label={`View ${t}`}
                    >
                      <ArrowUpRight />
                    </Button>
                  </div>
                ))}
                <ArticleEnd onSample={go} />
              </>
            ) : (
              <>
                <div className="eyebrow">
                  <BookOpen size={13} /> GETTING STARTED
                </div>
                <h1 id="overview">{titles[sample] ?? "Introduction"}</h1>
                <p className="lead">
                  Welcome to the TxWiki documentation. Everything you need to understand your
                  workspace and make the most of your documentation.
                </p>
                <div className="article-meta">
                  <span>
                    <Clock3 />4 min read
                  </span>
                  <span>
                    <Globe />
                    Available to everyone
                  </span>
                </div>
                <Callout title="A good place to start">
                  New to TxWiki? Start with the basics below, then explore the guides for your
                  project.
                </Callout>
                <QuickLinks onSample={go} />
                <h2 id="getting-started">Getting started</h2>
                <p>
                  TxWiki brings your project documentation together in one place. From setup guides
                  to technical references, each page helps your team find and share what matters.
                </p>
                <p>
                  You can explore documentation by <strong>space</strong>, follow the page
                  navigation, or use search to find a specific topic.
                </p>
                <h2 id="structure">Documentation structure</h2>
                <p>
                  Content follows a straightforward hierarchy. A workspace contains spaces, and each
                  space groups related pages.
                </p>
                <ArchitectureDiagram />
                <h3 id="spaces">Spaces and pages</h3>
                <ul>
                  <li>
                    <strong>Spaces</strong> bring together documentation for a project or team.
                  </li>
                  <li>
                    <strong>Pages</strong> contain guides, reference material, and shared knowledge.
                  </li>
                  <li>
                    <strong>Categories</strong> organize related pages within the navigation.
                  </li>
                </ul>
                <h3 id="organizing">Organizing content</h3>
                <p>
                  Keep page titles descriptive and group related content together. A clear structure
                  makes it easier to navigate as your documentation grows.
                </p>
                <blockquote>
                  Good documentation answers the next question before you have to ask it.
                  <cite>From the documentation guidelines</cite>
                </blockquote>
                <h2 id="formatting">Content formatting</h2>
                <p>
                  Pages can include formatted text, images, links, tables, and code. Use the
                  appropriate format to make information easy to scan.
                </p>
                <div className="table-scroll" tabIndex={0}>
                  <table>
                    <thead>
                      <tr>
                        <th>Content type</th>
                        <th>Use it for</th>
                        <th>Example</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>Headings</td>
                        <td>Organizing sections</td>
                        <td>Getting started</td>
                      </tr>
                      <tr>
                        <td>Tables</td>
                        <td>Comparing information</td>
                        <td>Configuration options</td>
                      </tr>
                      <tr>
                        <td>Code blocks</td>
                        <td>Technical examples</td>
                        <td>Workspace configuration</td>
                      </tr>
                      <tr>
                        <td>Callouts</td>
                        <td>Important context</td>
                        <td>Notes and warnings</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <h2 id="configuration">Configuration example</h2>
                <p>A short example of how a workspace can be described:</p>
                <div className="code-block">
                  <div className="code-heading">
                    <span className="flex items-center gap-2">
                      <Code2 size={12} />
                      workspace.json
                    </span>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Copy code sample"
                      title="Copy code sample"
                    >
                      <Copy size={13} />
                    </Button>
                  </div>
                  <pre>
                    {"{\n  "}
                    <span className="code-key">"name"</span>
                    {": "}
                    <span className="code-string">"Documentation"</span>
                    {",\n  "}
                    <span className="code-key">"language"</span>
                    {": "}
                    <span className="code-string">"English"</span>
                    {",\n  "}
                    <span className="code-key">"visibility"</span>
                    {": "}
                    <span className="code-string">"public"</span>
                    {"\n}"}
                  </pre>
                </div>
                <Callout kind="warning" title="Keep sensitive information private">
                  Do not include credentials or personal information in public documentation.
                </Callout>
                {sample === "states" && (
                  <>
                    <Callout kind="success" title="Your content is up to date">
                      This page reflects the current documentation.
                    </Callout>
                    <Callout kind="error" title="This content is unavailable">
                      The referenced page could not be displayed.
                    </Callout>
                    <figure className="doc-figure">
                      <div className="upload-empty">
                        <FileText size={24} />
                        <span>No attachment available</span>
                      </div>
                      <figcaption>Attachment placeholder</figcaption>
                    </figure>
                  </>
                )}
                <h2 id="next">Next steps</h2>
                <p>
                  Continue to the{" "}
                  <a
                    className="inline-link"
                    href="#quick-start"
                    onClick={(e) => {
                      e.preventDefault();
                      go("quick");
                    }}
                  >
                    Quick start guide
                  </a>
                  , or browse the documentation spaces to find the information relevant to your
                  project.
                </p>
                <ArticleEnd onSample={go} />
              </>
            )}
          </article>
        </main>
        <WikiToc active={active} onSection={goSection} drawer={tocOpen} />
      </div>
    </>
  );
}
