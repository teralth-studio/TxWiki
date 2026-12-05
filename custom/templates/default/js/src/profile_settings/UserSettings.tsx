import {
  UserRound,
  Bell,
  Plug,
  ShieldCheck,
  Globe,
  LayoutDashboard,
  ArrowUpRight,
  Upload,
  Trash2,
  Github,
  KeyRound,
  Fingerprint,
  LockKeyhole,
  Mail,
  CircleHelp,
  Check,
  Laptop,
  ChevronRight,
  Image,
  Download,
} from "lucide-react";
import mountains from "../shared/assets/mountains";
import {
  Avatar,
  Badge,
  Button,
  Field,
  SelectSample,
  SwitchSample,
  Section,
  Callout,
  EmptyState,
  Footer,
  SkeletonSample,
} from "../shared/components";
import { EditorMock } from "../shared/EditorMock";
export type SettingsSection =
  "Overview" | "Profile settings" | "Public profile" | "Notifications" | "Connections" | "Security";
export const settingsSections: { name: SettingsSection; icon: typeof UserRound; slug: string }[] = [
  { name: "Overview", icon: LayoutDashboard, slug: "overview" },
  { name: "Profile settings", icon: UserRound, slug: "personal" },
  { name: "Public profile", icon: Globe, slug: "public" },
  { name: "Notifications", icon: Bell, slug: "notifications" },
  { name: "Connections", icon: Plug, slug: "connections" },
  { name: "Security", icon: ShieldCheck, slug: "security" },
];
export const settingsSamples = [
  ["default", "Current settings"],
  ["before", "Before: all fields public"],
  ["after", "After: limited profile"],
  ["private", "Private profile"],
  ["empty", "No cover or biography"],
  ["disabled", "Save disabled"],
  ["success", "Success message"],
  ["error", "Error message"],
  ["loading", "Loading"],
] as const;
function SettingsSidebar({
  section,
  onSection,
  drawer,
}: {
  section: SettingsSection;
  onSection: (s: SettingsSection) => void;
  drawer: boolean;
}) {
  return (
    <aside
      className={`settings-sidebar scroll-panel ${drawer ? "drawer" : ""}`}
      aria-label="Personal settings navigation"
    >
      <div className="user-identity">
        <Avatar size="medium" />
        <div>
          <strong>Alex Morgan</strong>
          <small>@alexmorgan</small>
        </div>
      </div>
      <div className="nav-label">YOUR ACCOUNT</div>
      {settingsSections.map(({ name, icon: Icon }) => (
        <button
          className={`nav-item ${section === name ? "selected" : ""}`}
          key={name}
          onClick={() => onSection(name)}
        >
          <Icon />
          <span>{name}</span>
        </button>
      ))}
      <div className="mt-10 border-t border-border pt-5">
        <Button variant="ghost" className="justify-start text-xs text-muted-foreground">
          <CircleHelp />
          Account help <ArrowUpRight />
        </Button>
      </div>
    </aside>
  );
}
function Overview() {
  return (
    <>
      <Section title="Account information" description="Your account details and workspace role.">
        <div className="account-overview">
          <Avatar size="large" />
          <div>
            <h2>Alex Morgan</h2>
            <Badge>Contributor</Badge>
          </div>
        </div>
        <dl className="detail-grid">
          {[
            ["Username", "alexmorgan"],
            ["Full name", "Alex Morgan"],
            ["Email address", "alex@example.com"],
            ["Member since", "November 12, 2025"],
            ["Preferred language", "English"],
            ["Account status", "Active"],
          ].map(([title, value]) => (
            <div key={title}>
              <dt>{title}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </Section>
      <Section
        title="Account preferences"
        description="Manage how your profile appears and how you receive updates."
      >
        <div className="settings-row">
          <div className="row-icon">
            <Globe />
            <div>
              <strong>Public profile</strong>
              <p>Your profile is visible to other users.</p>
            </div>
          </div>
          <Badge>
            <span className="status-dot" />
            Public
          </Badge>
        </div>
        <div className="settings-row">
          <div className="row-icon">
            <ShieldCheck />
            <div>
              <strong>Account security</strong>
              <p>Two-factor authentication is enabled.</p>
            </div>
          </div>
          <Badge>Enabled</Badge>
        </div>
      </Section>
    </>
  );
}
function PersonalSettings() {
  return (
    <>
      <Section
        title="Profile photo"
        description="Your avatar appears next to your name throughout TxWiki."
      >
        <div className="flex flex-wrap items-center gap-5">
          <Avatar size="large" />
          <div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm">
                <Upload />
                Upload photo
              </Button>
              <Button variant="ghost" size="sm">
                Remove
              </Button>
            </div>
            <p className="mt-2 text-[10px] text-muted-foreground">JPG, PNG or WebP. Up to 2 MB.</p>
          </div>
        </div>
      </Section>
      <Section
        title="Personal information"
        description="Update the details associated with your account."
      >
        <div className="form-grid">
          <Field label="Username" value="alexmorgan" help="Your unique name on TxWiki." />
          <Field label="Full name" value="Alex Morgan" />
          <SelectSample
            label="Preferred language"
            value="English"
            options={["English", "Español", "Deutsch", "Français"]}
          />
        </div>
      </Section>
      <Section title="Email address" description="Used for account updates and notifications.">
        <div className="form-grid">
          <Field label="Current email" value="alex@example.com" type="email" />
          <Field
            label="New email"
            value=""
            type="email"
            help="A confirmation is required to change your email."
          />
        </div>
        <div className="mt-5">
          <Button variant="outline" size="sm">
            <Mail />
            Change email
          </Button>
        </div>
      </Section>
      <SaveActions />
    </>
  );
}
function SaveActions({ sample = "default" }: { sample?: string }) {
  return (
    <>
      <div className="form-actions">
        <Button variant="outline">Cancel</Button>
        <Button disabled={sample === "disabled"}>Save changes</Button>
      </div>
      {sample === "success" && (
        <Callout kind="success" title="Changes saved">
          Your profile preferences have been updated.
        </Callout>
      )}
      {sample === "error" && (
        <Callout kind="error" title="Changes couldn’t be saved">
          Please try again in a moment.
        </Callout>
      )}
    </>
  );
}
function PublicSettings({ sample, onPreview }: { sample: string; onPreview: (s: string) => void }) {
  const limited = sample === "after";
  const privateProfile = sample === "private";
  const empty = sample === "empty";
  return (
    <>
      <section className="form-section">
        <div className="section-heading-row">
          <div>
            <h2>Publication and access</h2>
            <p className="section-description">Choose whether other users can see your profile.</p>
          </div>
          <Button variant="ghost" size="sm">
            View profile <ArrowUpRight />
          </Button>
        </div>
        <SwitchSample label="Make my profile public" checked={!privateProfile} />
        {privateProfile && (
          <Callout title="Your profile is private">
            Your public profile is not available to other users.
          </Callout>
        )}
      </section>
      <Section
        title="Visible information"
        description="Only the information you choose to share appears on your public profile."
      >
        <div className="form-grid !gap-x-12 !gap-y-0">
          {[
            "Full name",
            "Email address",
            "Avatar",
            "Role",
            "Registration date",
            "Last activity",
            "Followers and following",
            "Activity history",
          ].map((label) => (
            <SwitchSample key={label} label={label} checked={!limited} />
          ))}
        </div>
      </Section>
      <Section title="Profile banner" description="Add a cover image to your public profile.">
        {empty ? (
          <div className="upload-empty">
            <Image size={22} />
            <span>No banner uploaded</span>
          </div>
        ) : (
          <img className="profile-cover-sample" src={mountains.url} alt="Current mountain cover" />
        )}
        <div className="upload-actions">
          <Button variant="outline" size="sm">
            <Upload />
            Choose file
          </Button>
          <Button variant="outline" size="sm">
            Upload
          </Button>
          <Button variant="ghost" size="sm" disabled={empty}>
            <Trash2 />
            Remove
          </Button>
          <small>PNG or JPG. Up to 5 MB.</small>
        </div>
      </Section>
      <Section title="Biography" description="A short introduction, in your own words.">
        <EditorMock compact empty={empty} />
        <p className="section-description !mb-0">Your biography appears on your public profile.</p>
      </Section>
      <Section title="Feed audience" description="Choose who can see updates you share.">
        <div className="form-grid">
          <SelectSample
            label="Who can see my feed"
            value={
              limited ? "Only users I follow" : privateProfile ? "Nobody (only me)" : "All users"
            }
            options={["Nobody (only me)", "All users", "Only users I follow"]}
          />
        </div>
      </Section>
      <SaveActions sample={sample} />
      <section className="form-section">
        <h2>Profile appearance</h2>
        <p className="section-description">
          {limited
            ? "Personal fields, activity, and follower tabs are omitted."
            : privateProfile
              ? "The public profile is unavailable."
              : "Compare the current appearance with the limited-information sample."}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onPreview(privateProfile ? "private" : limited ? "minimal" : "full")}
          >
            View this profile sample <ArrowUpRight />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => onPreview("minimal")}>
            View limited profile <ArrowUpRight />
          </Button>
        </div>
      </section>
    </>
  );
}
function Notifications() {
  return (
    <>
      <Section title="Email notifications" description="Choose the updates you receive by email.">
        <SwitchSample
          label="Replies and mentions"
          help="When someone replies to you or mentions you in a post."
        />
        <SwitchSample label="New followers" help="When someone follows your public profile." />
        <SwitchSample
          label="Documentation updates"
          help="Changes to pages and spaces you follow."
          checked={false}
        />
      </Section>
      <Section
        title="In-app notifications"
        description="Updates that appear in your notification feed."
      >
        <SwitchSample label="Replies to my posts" />
        <SwitchSample label="Activity in followed spaces" />
        <SwitchSample label="Product announcements" checked={false} />
      </Section>
      <Section title="Email frequency">
        <div className="form-grid">
          <SelectSample
            label="Send email summaries"
            value="Weekly"
            options={["Immediately", "Daily", "Weekly", "Never"]}
          />
        </div>
      </Section>
      <SaveActions />
    </>
  );
}
function Connections() {
  return (
    <>
      <Section
        title="Connected accounts"
        description="Manage the services associated with your account."
      >
        <div className="settings-row">
          <div className="row-icon">
            <Github />
            <div>
              <strong>GitHub</strong>
              <p>Connected as alexmorgan</p>
            </div>
          </div>
          <Button variant="outline" size="sm">
            Disconnect
          </Button>
        </div>
        <div className="settings-row">
          <div className="row-icon">
            <Globe />
            <div>
              <strong>Google</strong>
              <p>No account connected</p>
            </div>
          </div>
          <Button variant="outline" size="sm">
            Connect
          </Button>
        </div>
      </Section>
      <Callout title="Your connected accounts">
        Connecting a service does not change your public profile information.
      </Callout>
    </>
  );
}
function Security({ empty }: { empty: boolean }) {
  return (
    <>
      <Section
        title="Password"
        description="Choose a strong password that you don’t use elsewhere."
      >
        <div className="form-grid">
          <Field label="Current password" value="samplepassword" type="password" />
          <div />
          <Field label="New password" value="" type="password" />
          <Field label="Confirm new password" value="" type="password" />
        </div>
        <div className="mt-5">
          <Button variant="outline" size="sm">
            <KeyRound />
            Update password
          </Button>
        </div>
      </Section>
      <Section
        title="Two-factor authentication"
        description="An additional layer of security for your account."
      >
        <div className="settings-row">
          <div className="row-icon">
            <ShieldCheck />
            <div>
              <strong>Authenticator app</strong>
              <p>
                <span className="status-dot" />
                Enabled for this account
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm">
            Manage
          </Button>
        </div>
        <div className="settings-row">
          <div className="row-icon">
            <Download />
            <div>
              <strong>Backup codes</strong>
              <p>Keep these codes in a safe place.</p>
            </div>
          </div>
          <Button variant="outline" size="sm">
            View codes
          </Button>
        </div>
      </Section>
      <Section title="Passkeys" description="Sign in securely using a device you trust.">
        {empty ? (
          <EmptyState
            title="No passkeys added"
            description="Your saved passkeys will appear here."
            icon={Fingerprint}
          />
        ) : (
          <div className="settings-row">
            <div className="row-icon">
              <Laptop />
              <div>
                <strong>MacBook Pro</strong>
                <p>Added November 12, 2026</p>
              </div>
            </div>
            <Button variant="ghost" size="icon" aria-label="Remove passkey sample">
              <Trash2 />
            </Button>
          </div>
        )}
        <div className="mt-5">
          <Button variant="outline" size="sm">
            <Fingerprint />
            Add passkey
          </Button>
        </div>
      </Section>
      <Callout kind="warning" title="Keep your account protected">
        Never share your password, verification codes, or backup codes.
      </Callout>
    </>
  );
}
export function UserSettings({
  section,
  onSection,
  sample,
  menuOpen,
  onCloseMenu,
  onPreview,
}: {
  section: SettingsSection;
  onSection: (s: SettingsSection) => void;
  sample: string;
  menuOpen: boolean;
  onCloseMenu: () => void;
  onPreview: (s: string) => void;
}) {
  const description: Record<SettingsSection, string> = {
    Overview: "Your personal account, at a glance.",
    "Profile settings": "Manage your personal details and preferences.",
    "Public profile": "Choose what you share with the rest of the community.",
    Notifications: "Decide which updates matter to you.",
    Connections: "Manage your connected accounts.",
    Security: "Keep your account safe and secure.",
  };
  return (
    <>
      {menuOpen && <div className="drawer-backdrop" onClick={onCloseMenu} />}
      <div className="settings-shell">
        <SettingsSidebar
          section={section}
          onSection={(s) => {
            onSection(s);
            onCloseMenu();
          }}
          drawer={menuOpen}
        />
        <main className="settings-main scroll-panel" key={`${section}-${sample}`}>
          <div className="settings-content">
            <div className="breadcrumb">
              <UserRound size={12} />
              <span>Personal settings</span>
              <ChevronRight />
              <span className="current">{section}</span>
            </div>
            <header className="page-heading">
              <h1>{section}</h1>
              <p>{description[section]}</p>
            </header>
            {sample === "loading" ? (
              <SkeletonSample />
            ) : section === "Overview" ? (
              <Overview />
            ) : section === "Profile settings" ? (
              <PersonalSettings />
            ) : section === "Public profile" ? (
              <PublicSettings sample={sample} onPreview={onPreview} />
            ) : section === "Notifications" ? (
              <Notifications />
            ) : section === "Connections" ? (
              <Connections />
            ) : (
              <Security empty={sample === "empty"} />
            )}
            <Footer />
          </div>
        </main>
      </div>
    </>
  );
}
