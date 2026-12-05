import {
  Undo2,
  Redo2,
  Bold,
  Italic,
  Underline,
  AlignLeft,
  AlignCenter,
  AlignRight,
  List,
  ListOrdered,
  IndentIncrease,
  IndentDecrease,
  Quote,
  RemoveFormatting,
  Link,
  Image,
  Table,
  Omega,
  ChevronDown,
  Code2,
  Type,
  Highlighter,
  Braces,
  Info,
  CheckCircle2,
  AlertTriangle,
  CircleAlert,
  EyeOff,
  LayoutGrid,
  Columns2,
  CircleHelp,
  Monitor,
  Sigma,
  Workflow,
  SquareArrowOutUpRight,
  FileCode2,
} from "lucide-react";
import { Button, IconButton } from "../shared/components";
export function EditorMock({
  compact = false,
  empty = false,
  focused = false,
}: {
  compact?: boolean;
  empty?: boolean;
  focused?: boolean;
}) {
  return (
    <div className="editor-mock">
      {!compact && (
        <div className="editor-menus">
          {["File", "Edit", "View", "Insert", "Format", "Tools", "Table", "Help"].map((t) => (
            <Button key={t} variant="ghost">
              {t}
            </Button>
          ))}
        </div>
      )}
      <div className="editor-toolbar">
        <IconButton icon={Undo2} label="Undo" />
        <IconButton icon={Redo2} label="Redo" />
        <span className="tool-divider" />
        {!compact && (
          <>
            <Button variant="ghost">
              Paragraph <ChevronDown />
            </Button>
            <Button variant="ghost">
              DM Sans <ChevronDown />
            </Button>
            <span className="tool-divider" />
          </>
        )}
        <IconButton icon={Bold} label="Bold" />
        <IconButton icon={Italic} label="Italic" />
        <IconButton icon={Underline} label="Underline" />
        <span className="tool-divider" />
        {!compact && (
          <>
            <IconButton icon={AlignLeft} label="Align left" />
            <IconButton icon={AlignCenter} label="Align center" />
            <IconButton icon={AlignRight} label="Align right" />
            <Button variant="ghost">
              14px <ChevronDown />
            </Button>
          </>
        )}
        <IconButton icon={Type} label="Text color" />
        <IconButton icon={Highlighter} label="Background color" />
        {compact && (
          <>
            <IconButton icon={Link} label="Link" />
            <IconButton icon={Image} label="Image" />
            <IconButton icon={Table} label="Table" />
            <IconButton icon={List} label="Bullet list" />
            <IconButton icon={ListOrdered} label="Numbered list" />
          </>
        )}
      </div>
      {!compact && (
        <>
          <div className="editor-toolbar">
            <IconButton icon={List} label="Bullet list" />
            <IconButton icon={ListOrdered} label="Numbered list" />
            <span className="tool-divider" />
            <IconButton icon={IndentDecrease} label="Decrease indent" />
            <IconButton icon={IndentIncrease} label="Increase indent" />
            <IconButton icon={Quote} label="Quote" />
            <IconButton icon={RemoveFormatting} label="Clear formatting" />
            <span className="tool-divider" />
            <IconButton icon={Link} label="Link" />
            <IconButton icon={Image} label="Image" />
            <IconButton icon={Table} label="Table" />
            <IconButton icon={Omega} label="Special characters" />
            <span className="tool-divider" />
            <Button variant="ghost">
              TxWiki blocks <ChevronDown />
            </Button>
          </div>
          <div className="advanced-blocks">
            {[
              [Info, "Info"],
              [CheckCircle2, "Success"],
              [AlertTriangle, "Warning"],
              [CircleAlert, "Error"],
              [EyeOff, "Spoiler"],
              [SquareArrowOutUpRight, "Cards & links"],
              [LayoutGrid, "Grid"],
              [Braces, "Embed"],
              [Workflow, "Diagram"],
              [Columns2, "Columns"],
              [CircleHelp, "FAQ"],
              [Code2, "Code"],
              [Monitor, "Screens"],
              [FileCode2, "API"],
              [Sigma, "Math"],
            ].map(([Icon, label]) => {
              const I = Icon as typeof Info;
              return (
                <Button variant="outline" key={String(label)}>
                  <I size={12} />
                  {String(label)}
                </Button>
              );
            })}
          </div>
        </>
      )}
      <div
        className={`editor-canvas ${compact ? "compact" : ""}`}
        tabIndex={0}
        aria-label="Static editor canvas"
      >
        {empty ? (
          <p className="text-muted-foreground">Write a short introduction…</p>
        ) : compact ? (
          <>
            <p>I work on product documentation and developer experience.</p>
            <p>Currently organizing the getting started guides for TxWiki.</p>
          </>
        ) : (
          <>
            <h2>Introduction</h2>
            <p>
              Welcome to the TxWiki documentation. Find the information you need to get started and
              keep your project organized.
            </p>
            <p>
              <span className={focused ? "editor-selection" : ""}>
                Documentation is better when it is shared.
              </span>
            </p>
            <h3>Before you begin</h3>
            <p>Choose a space, explore its pages, and follow the guide.</p>
          </>
        )}
      </div>
      <div className="editor-status">
        <span>{compact ? "p" : "h2 › p"}</span>
        <span>
          {empty ? "0" : "28"} words · TinyMCE Community <span aria-hidden="true">◢</span>
        </span>
      </div>
    </div>
  );
}
