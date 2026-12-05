import React, { useEffect, useRef, useState } from "react";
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
  KeyRound,
  Fingerprint,
  Mail,
  ChevronRight,
  Image as ImageIcon,
  Download,
  Check,
} from "lucide-react";
import {
  api,
  send,
  useClient,
  useResource,
  localeName,
  safeImage,
  dateText,
  cleanHTML,
  Data,
} from "../shared/client";
import {
  Avatar,
  Badge,
  RoleBadge,
  Button,
  Field,
  Switch,
  Section,
  Callout,
  Empty,
  Footer,
  Loading,
} from "../shared/production-components";
import { Captcha } from "./captcha";
const navigation = [
  ["summary", "Overview", LayoutDashboard],
  ["settings", "Profile settings", UserRound],
  ["public", "Public profile", Globe],
  ["notifications", "Notifications", Bell],
  ["connections", "Connections", Plug],
  ["security", "Security", ShieldCheck],
] as const;
export default function SettingsPage({
  section,
  invalid,
}: {
  section: string;
  invalid: boolean;
}) {
  const { user, config, lang, translations, t, menuOpen, setMenuOpen } = useClient(),
    resource = useResource("/api/profile");
  const current = navigation.find((item) => item[0] === section);
  useEffect(() => {
    document.title =
      t(current?.[1] || "Personal settings") + " · " + config.site.name;
  }, [current?.[1], lang, translations]);
  const data = resource.data;
  return (
    <>
      {menuOpen && (
        <div className="drawer-backdrop" onClick={() => setMenuOpen(false)} />
      )}
      <div className="settings-shell">
        <aside
          className={`settings-sidebar scroll-panel ${menuOpen ? "drawer" : ""}`}
          aria-label={t("Personal settings navigation")}
        >
          <div className="user-identity">
            <Avatar
              size="medium"
              name={user?.username}
              src={data?.profile.avatar || user?.avatar}
            />
            <div>
              <strong>{data?.profile.fullName || user?.username}</strong>
              <small>@{user?.username}</small>
            </div>
          </div>
          <div className="nav-label">{t("Your account")}</div>
          <nav>
            {navigation.map(([key, label, Icon]) => (
              <button
                className={`nav-item ${key === section ? "selected" : ""}`}
                key={key}
                aria-current={key === section ? "page" : undefined}
                onClick={() => location.assign("/settings/" + key)}
              >
                <Icon />
                <span>{t(label)}</span>
              </button>
            ))}
          </nav>
        </aside>
        <main
          className="settings-main scroll-panel"
          id="main-content"
          tabIndex={-1}
        >
          <div className="settings-content" id="profileContent">
            <div className="breadcrumb">
              <UserRound size={12} />
              <span>{t("Personal settings")}</span>
              <ChevronRight />
              <span className="current">{t(current?.[1] || "Not found")}</span>
            </div>
            <header className="page-heading">
              <h1>{t(current?.[1] || "Page not found")}</h1>
              <p>
                {t(
                  (
                    {
                      summary: "Your personal account, at a glance.",
                      settings: "Manage your personal details and preferences.",
                      public:
                        "Choose what you share with the rest of the community.",
                      notifications: "Decide which updates matter to you.",
                      connections: "Manage your connected accounts.",
                      security: "Keep your account safe and secure.",
                    } as Data
                  )[section] || "",
                )}
              </p>
            </header>
            {invalid || !current ? (
              <Empty title={t("Page not found")} />
            ) : resource.error ? (
              <Callout error title={t(resource.error.message)} />
            ) : !data ? (
              <Loading />
            ) : section === "summary" ? (
              <Overview data={data} />
            ) : section === "settings" ? (
              <Personal data={data} reload={resource.reload} />
            ) : section === "public" ? (
              <PublicSettings />
            ) : section === "notifications" ? (
              <Notifications data={data} />
            ) : section === "connections" ? (
              <Connections data={data} reload={resource.reload} />
            ) : (
              <Security data={data} reload={resource.reload} />
            )}
            <Footer />
          </div>
        </main>
      </div>
    </>
  );
}
function Overview({ data }: { data: Data }) {
  const { config, lang, t } = useClient();
  return (
    <>
      <Section
        title={t("Account information")}
        description={t("Your account details and workspace role.")}
      >
        <div className="account-overview">
          <Avatar
            size="large"
            name={data.user.username}
            src={data.profile.avatar}
          />
          <div>
            <h2>{data.profile.fullName || data.user.username}</h2>
            <RoleBadge role={data.user.role} label={data.user.roleName} />
          </div>
        </div>
        <dl className="detail-grid">
          {[
            [t("Username"), data.user.username],
            [t("Full name"), data.profile.fullName || "—"],
            [t("Email address"), data.user.email],
            [
              t("Member since"),
              dateText(data.user.createdAt, lang, config.site.timeZone),
            ],
            [
              t("Preferred language"),
              localeName(
                data.profile.preferredLanguage,
                lang,
                config.languageCatalog,
              ),
            ],
            [
              t("Authentication"),
              t(data.user.twoFactorEnabled ? "2FA enabled" : "2FA disabled"),
            ],
          ].map(([title, value]) => (
            <div key={title}>
              <dt>{title}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </Section>
      <Section
        title={t("Account preferences")}
        description={t(
          "Manage how your profile appears and how you receive updates.",
        )}
      >
        <div className="settings-row">
          <div className="row-icon">
            <Globe />
            <div>
              <strong>{t("Public profile")}</strong>
              <p>{t("Choose what other people can see.")}</p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => location.assign("/settings/public")}
          >
            {t("Manage")}
          </Button>
        </div>
        <div className="settings-row">
          <div className="row-icon">
            <ShieldCheck />
            <div>
              <strong>{t("Account security")}</strong>
              <p>
                {t(
                  data.user.twoFactorEnabled
                    ? "Two-factor authentication is enabled."
                    : "Two-factor authentication is not enabled.",
                )}
              </p>
            </div>
          </div>
          <Badge>
            {t(data.user.twoFactorEnabled ? "Enabled" : "Disabled")}
          </Badge>
        </div>
      </Section>
    </>
  );
}
function SaveActions({
  busy,
  onCancel,
  id,
}: {
  busy: boolean;
  onCancel: () => void;
  id?: string;
}) {
  const { t } = useClient();
  return (
    <div className="form-actions">
      <Button
        variant="outline"
        type="button"
        disabled={busy}
        onClick={onCancel}
      >
        {t("Cancel")}
      </Button>
      <Button type="submit" disabled={busy} id={id}>
        {t(busy ? "Saving…" : "Save changes")}
      </Button>
    </div>
  );
}
function Personal({ data, reload }: { data: Data; reload: () => void }) {
  const { user, setUser, config, lang, setLang, t, notify, dialog } =
    useClient();
  const initial = {
    username: data.user.username,
    fullName: data.profile.fullName || "",
    preferredLanguage: data.profile.preferredLanguage || lang,
  };
  const [form, setForm] = useState(initial),
    [file, setFile] = useState<File | null>(null),
    [avatar, setAvatar] = useState(data.profile.avatar || ""),
    [email, setEmail] = useState(""),
    [busy, setBusy] = useState(false),
    input = useRef<HTMLInputElement>(null);
  const blocked = Number(data.profile.usernameChangeAvailableAt) > Date.now();
  const saveAvatar = async () => {
    if (!file) return avatar;
    if (file.size > 2097152 || !["image/jpeg", "image/png"].includes(file.type))
      throw Error(t("Choose a JPEG or PNG up to 2 MB."));
    const body = new FormData();
    body.append("avatar", file);
    const result = await api("/api/profile/avatar", { method: "POST", body });
    const freshAvatar = result.avatar + (result.revision ? '?v=' + encodeURIComponent(result.revision) : '');
    setAvatar(freshAvatar);
    setFile(null);
    if (input.current) input.current.value = "";
    setUser({ ...user, avatar: freshAvatar });
    return freshAvatar;
  };
  useEffect(() => {
    const raw = new URLSearchParams(location.search).get("email-token");
    if (!raw) return;
    history.replaceState({}, "", "/settings/settings");
    dialog({
      title: t("Confirm new email address?"),
      description: t("Your account sessions will be signed out."),
      submit: async () => {
        await send("/api/profile/email/confirm", { token: raw });
        location.assign("/login");
        return true;
      },
    });
  }, []);
  return (
    <form
      id="profileSettings"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        try {
          const savedAvatar = await saveAvatar();
          await send("/api/profile", form, "PUT");
          setUser({ ...user, username: form.username, avatar: savedAvatar });
          setLang(form.preferredLanguage);
          notify(t("Changes saved"));
          reload();
        } catch (e: any) {
          notify(e.message, true);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Section
        title={t("Profile photo")}
        description={t(
          "Your avatar appears next to your name throughout TxWiki.",
        )}
      >
        <div className="flex flex-wrap items-center gap-5">
          <Avatar name={form.username} src={avatar} size="large" />
          <div>
            <input
              ref={input}
              type="file"
              id="avatarUpload"
              aria-label={t("Profile photo")}
              name="avatar"
              accept="image/jpeg,image/png"
              className="visual-file-input"
              onChange={(event) => setFile(event.target.files?.[0] || null)}
            />
            <div className="upload-actions">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => input.current?.click()}
              >
                <Upload />
                {t("Choose file")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy || !avatar}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await api("/api/profile/avatar", { method: "DELETE" });
                    setAvatar("");
                    setFile(null);
                    setUser({ ...user, avatar: "" });
                    if (input.current) input.current.value = "";
                    notify(t("Changes saved"));
                  } catch (e: any) {
                    notify(e.message, true);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Trash2 />
                {t("Remove")}
              </Button>
            </div>
            <small className="section-description">
              {file?.name || t("JPEG or PNG. Up to 2 MB.")}
            </small>
          </div>
        </div>
      </Section>
      <Section
        title={t("Personal information")}
        description={t("Update the details associated with your account.")}
      >
        <div className="form-grid">
          <Field
            label={t("Username")}
            name="username"
            value={form.username}
            maxLength={60}
            readOnly={blocked}
            help={
              t("You can change your username once every 30 days.") +
              (blocked
                ? " " +
                  t("Available from:") +
                  " " +
                  dateText(
                    Number(data.profile.usernameChangeAvailableAt),
                    lang,
                    config.site.timeZone,
                  )
                : "")
            }
            onChange={(e) => setForm({ ...form, username: e.target.value })}
          />
          <Field
            label={t("Full name")}
            name="fullName"
            value={form.fullName}
            maxLength={120}
            onChange={(e) => setForm({ ...form, fullName: e.target.value })}
          />
          <label className="field">
            <span className="field-label">{t("Preferred language")}</span>
            <select
              name="preferredLanguage"
              value={form.preferredLanguage}
              onChange={(e) =>
                setForm({ ...form, preferredLanguage: e.target.value })
              }
            >
              {(config.languages || ["en"]).map((code: string) => (
                <option key={code} value={code}>
                  {localeName(code, lang, config.languageCatalog)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </Section>
      <Section
        id="profileEmail"
        title={t("Email address")}
        description={t("Used for account updates and notifications.")}
      >
        <div className="form-grid">
          <Field
            label={t("Current email")}
            type="email"
            value={data.user.email}
            readOnly
          />
          <Field
            label={t("New email")}
            type="email"
            name="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            help={t("A confirmation is required to change your email.")}
          />
        </div>
        <div className="mt-5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!email.trim() || busy}
            onClick={() =>
              dialog({
                title: t("Change email"),
                inputLabel: t("Enter your current password"),
                type: "password",
                submit: async (password) => {
                  await send("/api/profile/email", { email, password });
                  setEmail("");
                  notify(t("Check your new email to confirm."));
                  return true;
                },
              })
            }
          >
            <Mail />
            {t("Change email")}
          </Button>
        </div>
      </Section>
      <SaveActions
        busy={busy}
        onCancel={() => {
          setForm(initial);
          setFile(null);
          setEmail("");
          if (input.current) input.current.value = "";
        }}
      />
    </form>
  );
}
const visibility = [
  ["show_name", "Full name"],
  ["show_email", "Email address"],
  ["show_avatar", "Avatar"],
  ["show_role", "Role"],
  ["show_joined", "Registration date"],
  ["show_presence", "Last activity"],
  ["show_followers", "Followers and following"],
  ["show_activity", "Activity history"],
];
function PublicSettings() {
  const { user, t, notify } = useClient(),
    resource = useResource("/api/profile/public");
  if (resource.error) return <Callout error title={t(resource.error.message)} />;
  return resource.data ? (
    <PublicForm
      initial={resource.data.settings}
      key={resource.data.settings.user_id || user?.id}
    />
  ) : (
    <Loading />
  );
}
function PublicForm({ initial }: { initial: Data }) {
  const { user, t, notify } = useClient(),
    [form, setForm] = useState<Data>(initial),
    [busy, setBusy] = useState(false),
    [ready, setReady] = useState(false),
    [banner, setBanner] = useState(initial.banner || ""),
    [file, setFile] = useState<File | null>(null),
    input = useRef<HTMLInputElement>(null),
    editor = useRef<any>(null);
  const upload = async (blob: Blob, path: string) => {
    if (
      blob.size > 5242880 ||
      !["image/jpeg", "image/png", "image/webp"].includes(blob.type)
    )
      throw Error(t("Choose a JPEG, PNG or WebP image up to 5 MB."));
    const body = new FormData();
    body.append("image", blob);
    return api(path, { method: "POST", body });
  };
  return (
    <form
      id="publicProfileSettings"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!ready || busy) return;
        setBusy(true);
        try {
          await editor.current.uploadImages();
          const body: Data = {
            biography: editor.current.getContent(),
            feed_policy: form.feed_policy,
            is_public: Boolean(Number(form.is_public)),
          };
          visibility.forEach(
            ([key]) => (body[key] = Boolean(Number(form[key]))),
          );
          const result = await send("/api/profile/public", body, "PUT");
          editor.current.setContent(result.biography);
          editor.current.setDirty(false);
          notify(t("Changes saved"));
        } catch (e: any) {
          notify(e.message, true);
        } finally {
          setBusy(false);
        }
      }}
    >
      <section className="form-section">
        <div className="section-heading-row">
          <div>
            <h2>{t("Publication and access")}</h2>
            <p className="section-description">
              {t("Choose whether other users can see your profile.")}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              window.open(
                "/profile/" + user?.id,
                "_blank",
                "noopener,noreferrer",
              )
            }
          >
            {t("View profile")}
            <ArrowUpRight />
          </Button>
        </div>
        <Switch
          label={t("Make my profile public")}
          name="is_public"
          checked={Boolean(Number(form.is_public))}
          onChange={(value) => setForm({ ...form, is_public: value })}
        />
        {!Number(form.is_public) && (
          <Callout title={t("Your profile is private")}>
            {t("Your public profile is not available to other users.")}
          </Callout>
        )}
      </section>
      <Section
        title={t("Visible information")}
        description={t(
          "Only the information you choose to share appears on your public profile.",
        )}
      >
        <div className="form-grid !gap-x-12 !gap-y-0">
          {visibility.map(([key, label]) => (
            <Switch
              key={key}
              label={t(label)}
              name={key}
              checked={Boolean(Number(form[key]))}
              onChange={(value) => setForm({ ...form, [key]: value })}
            />
          ))}
        </div>
      </Section>
      <Section
        title={t("Profile banner")}
        description={t("Add a cover image to your public profile.")}
      >
        <div id="profileBannerPreview">
          {banner ? (
            <img
              className="profile-cover-sample"
              src={safeImage(banner)}
              alt={t("Profile banner")}
            />
          ) : (
            <div className="upload-empty">
              <ImageIcon size={22} />
              <span>{t("No banner uploaded")}</span>
            </div>
          )}
        </div>
        <input
          ref={input}
          id="profileBannerUpload"
          aria-label={t("Profile banner")}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="visual-file-input"
          onChange={(e) => setFile(e.target.files?.[0] || null)}
        />
        <div className="upload-actions">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => input.current?.click()}
          >
            <Upload />
            {t("Choose file")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!file || busy}
            onClick={async () => {
              setBusy(true);
              try {
                const result = await upload(
                  file!,
                  "/api/profile/public/banner",
                );
                setBanner(result.url + "?v=" + Date.now());
                setFile(null);
                if (input.current) input.current.value = "";
                notify(t("Banner updated"));
              } catch (e: any) {
                notify(e.message, true);
              } finally {
                setBusy(false);
              }
            }}
          >
            {t("Upload")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!banner || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api("/api/profile/public/banner", { method: "DELETE" });
                setBanner("");
                setFile(null);
                if (input.current) input.current.value = "";
                notify(t("Banner deleted"));
              } catch (e: any) {
                notify(e.message, true);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Trash2 />
            {t("Remove")}
          </Button>
          <small>{file?.name || t("JPEG, PNG or WebP. Up to 5 MB.")}</small>
        </div>
      </Section>
      <Section
        title={t("Biography")}
        description={t("A short introduction, in your own words.")}
      >
        <Biography
          initial={initial.biography || ""}
          instance={editor}
          onReady={setReady}
          upload={async (blob: Blob) => {
            const result = await upload(blob, "/api/profile/public/images");
            return result.url;
          }}
        />
        <p className="section-description !mb-0">
          {t("Your biography appears on your public profile.")}
        </p>
      </Section>
      <Section
        title={t("Feed audience")}
        description={t("Choose who can post on your feed.")}
      >
        <div className="form-grid">
          <label className="field">
            <span className="field-label">{t("Who can post on my feed")}</span>
            <select
              name="feed_policy"
              value={form.feed_policy}
              onChange={(e) =>
                setForm({ ...form, feed_policy: e.target.value })
              }
            >
              {[
                ["nobody", "Nobody (only me)"],
                ["everyone", "All users"],
                ["following", "Only users I follow"],
              ].map(([value, label]) => (
                <option key={value} value={value}>
                  {t(label)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </Section>
      <SaveActions
        id="savePublicProfile"
        busy={busy || !ready}
        onCancel={() => {
          setForm(initial);
          editor.current?.setContent(initial.biography || "");
          editor.current?.setDirty(false);
        }}
      />
    </form>
  );
}
let tinyPromise: Promise<void> | undefined;
function Biography({
  initial,
  instance,
  onReady,
  upload,
}: {
  initial: string;
  instance: React.MutableRefObject<any>;
  onReady: (ready: boolean) => void;
  upload: (blob: Blob) => Promise<string>;
}) {
  const ref = useRef<HTMLDivElement>(null),
    toolbar = useRef<HTMLDivElement>(null),
    draft = useRef(initial),
    { notify, lang, translations, languageReady } = useClient();
  useEffect(() => {
    if (!languageReady) return;
    onReady(false);
    let disposed = false,
      editor: any;
    tinyPromise ||= new Promise((resolve, reject) => {
      if ((window as any).tinymce) {
        resolve();
        return;
      }
      const script = document.createElement("script");
      script.src = "/vendor/tinymce/8.11.0/tinymce.min.js";
      script.onload = () => resolve();
      script.onerror = () => {
        tinyPromise = undefined;
        reject(Error("The editor could not be loaded."));
      };
      document.head.append(script);
    });
    tinyPromise
      .then(async () => {
        if (disposed) return;
        const language = 'txwiki-' + lang;
        (window as any).tinymce.addI18n(language, translations);
        const [created] = await (window as any).tinymce.init({
          target: ref.current,
          inline: true,
          license_key: "gpl",
          base_url: "/vendor/tinymce/8.11.0",
          suffix: ".min",
          language,
          plugins: "link image table lists",
          menubar: false,
          toolbar:
            "undo redo | bold italic underline | forecolor backcolor | link image table | bullist numlist",
          toolbar_mode: "floating",
          fixed_toolbar_container: "#biography-toolbar",
          toolbar_persist: true,
          promotion: false,
          branding: true,
          convert_urls: false,
          relative_urls: false,
          paste_data_images: false,
          automatic_uploads: true,
          images_upload_handler: (blob: any) => upload(blob.blob()),
          link_default_target: "_blank",
          link_rel_list: [
            { title: "noopener noreferrer", value: "noopener noreferrer" },
          ],
          valid_elements:
            "p[style],div[style],br,h2[style],h3[style],strong,b,em,i,u,s,span[style],a[href|title|target|rel],img[src|alt|width|height],ul,ol,li,table[style],thead,tbody,tfoot,tr,td[colspan|rowspan|style],th[colspan|rowspan|style],caption,hr",
        });
        editor = created;
        if (disposed) {
          editor?.remove();
          return;
        }
        instance.current = editor;
        editor.setContent(draft.current);
        onReady(true);
      })
      .catch((e) => {
        if (!disposed) notify(e.message, true);
      });
    return () => {
      disposed = true;
      if (editor && !editor.removed) draft.current = editor.getContent();
      editor?.remove();
      instance.current = null;
      onReady(false);
    };
  }, [lang, translations, languageReady]);
  return (
    <div className="mock-editor small production-editor">
      <div id="biography-toolbar" ref={toolbar} />
      <div
        id="profileBiography"
        className="editable-biography"
        ref={ref}
        dangerouslySetInnerHTML={{ __html: cleanHTML(initial) }}
      />
    </div>
  );
}
function Notifications({ data }: { data: Data }) {
  const { t, notify } = useClient(),
    [checked, setChecked] = useState(Boolean(data.profile.loginNotifications)),
    [busy, setBusy] = useState(false);
  return (
    <form
      id="notificationPreferences"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await send(
            "/api/profile/notifications",
            { loginNotifications: checked },
            "PUT",
          );
          notify(t("Changes saved"));
        } catch (e: any) {
          notify(e.message, true);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Section
        title={t("Email notifications")}
        description={t("Choose the updates you receive by email.")}
      >
        <Switch
          label={t("Sign-in notifications")}
          help={t("Receive an email when someone signs in to your account.")}
          name="loginNotifications"
          checked={checked}
          onChange={setChecked}
        />
      </Section>
      <SaveActions
        busy={busy}
        onCancel={() => setChecked(Boolean(data.profile.loginNotifications))}
      />
    </form>
  );
}
function connectedAccount(connection: Data) {
  const value = String(connection.linked?.displayName || '').trim();
  if (connection.provider === 'google') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : '';
  return value && !/\s/.test(value) ? '@' + value.replace(/^@+/, '') : '';
}
function Connections({ data, reload }: { data: Data; reload: () => void }) {
  const { t, dialog } = useClient();
  return (
    <>
      <Section
        title={t("Connected accounts")}
        description={t("Manage the services associated with your account.")}
      >
        {!data.connections.length ? (
          <Empty
            title={t("No connected services")}
            description={t(
              "Your administrator has not configured any providers.",
            )}
          />
        ) : (
          data.connections.map((connection: any) => (
            <div className="settings-row" key={connection.provider}>
              <div className="row-icon">
                {['google','discord','github'].includes(connection.provider) ? <i className={`fa-brands fa-${connection.provider}`} aria-hidden="true" /> : <Plug />}
                <div>
                  <strong>{connection.name}</strong>
                  <p>
                    {connection.linked ? connectedAccount(connection)
                      ? <>{t("Connected as")} <strong className="connection-account">{connectedAccount(connection)}</strong></>
                      : t("Connected")
                      : t("No account connected")}
                  </p>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                data-profile-provider={connection.provider}
                onClick={() =>
                  dialog({
                    title: t(
                      connection.linked
                        ? "Unlink connection"
                        : "Link connection",
                    ),
                    inputLabel: t("Enter your current password"),
                    type: "password",
                    submit: async (password) => {
                      const result = await send(
                        "/api/profile/connections/" +
                          connection.provider +
                          (connection.linked ? "" : "/start"),
                        { password },
                        connection.linked ? "DELETE" : "POST",
                      );
                      if (connection.linked) reload();
                      else if (
                        typeof result.url === "string" &&
                        /^https:\/\//.test(result.url)
                      )
                        location.assign(result.url);
                      return true;
                    },
                  })
                }
              >
                {t(connection.linked ? "Disconnect" : "Connect")}
              </Button>
            </div>
          ))
        )}
      </Section>
      <Callout title={t("Your connected accounts")}>
        {t(
          "Connecting a service does not change your public profile information.",
        )}
      </Callout>
    </>
  );
}
function decode(value: string) {
  return Uint8Array.from(
    atob(value.replace(/-/g, "+").replace(/_/g, "/")),
    (char) => char.charCodeAt(0),
  );
}
function encode(value: ArrayBuffer) {
  return btoa(String.fromCharCode(...new Uint8Array(value)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}
async function registerCredential(options: any) {
  const credential: any = await navigator.credentials.create({
    publicKey: {
      ...options,
      challenge: decode(options.challenge),
      user: { ...options.user, id: decode(options.user.id) },
      excludeCredentials: (options.excludeCredentials || []).map(
        (item: any) => ({ ...item, id: decode(item.id) }),
      ),
    },
  });
  if (!credential) throw Error("The passkey request was cancelled.");
  return {
    id: credential.id,
    rawId: encode(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: encode(credential.response.clientDataJSON),
      attestationObject: encode(credential.response.attestationObject),
      transports: credential.response.getTransports?.() || [],
    },
    clientExtensionResults: credential.getClientExtensionResults(),
    authenticatorAttachment: credential.authenticatorAttachment,
  };
}
function Security({ data, reload }: { data: Data; reload: () => void }) {
  const { t, notify, dialog } = useClient(),
    [busy, setBusy] = useState(false),
    captcha = useRef<any>({ token: async () => "", reset: () => {} }),
    passkeys = useResource("/api/profile/passkeys"),
    [name, setName] = useState<string | null>(null);
  const passkeyName = name ?? t("My passkey");
  const showCodes = (codes: string[]) =>
    dialog({
      title: t("Recovery codes"),
      description: t(
        "Save them now. They are shown only once. Previous codes no longer work.",
      ),
      readOnly: true,
      body: (
        <ul className="recovery-codes">
          {codes.map((code) => (
            <li key={code}>
              <code>{code}</code>
            </li>
          ))}
        </ul>
      ),
    });
  const passwordAction = (
    title: string,
    action: (password: string) => Promise<any>,
  ) =>
    dialog({
      title,
      inputLabel: t("Enter your current password"),
      type: "password",
      submit: action,
    });
  return (
    <>
      <form
        id="profilePassword"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget,
            values = new FormData(form);
          if (values.get("password") !== values.get("confirm")) {
            notify(t("Passwords do not match."), true);
            return;
          }
          setBusy(true);
          try {
            const captchaToken = await captcha.current.token();
            await send("/api/auth/password", {
              currentPassword: values.get("currentPassword"),
              password: values.get("password"),
              captchaToken,
            });
            form.reset();
            notify(t("Password updated"));
          } catch (e: any) {
            notify(e.message, true);
          } finally {
            captcha.current.reset();
            setBusy(false);
          }
        }}
      >
        <Section
          title={t("Password")}
          description={t(
            "Choose a strong password that you do not use elsewhere.",
          )}
        >
          <div className="form-grid">
            <Field
              label={t("Current password")}
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              required
            />
            <div />
            <Field
              label={t("New password")}
              name="password"
              type="password"
              autoComplete="new-password"
              required
            />
            <Field
              label={t("Confirm new password")}
              name="confirm"
              type="password"
              autoComplete="new-password"
              required
            />
          </div>
          <Captcha controller={captcha} />
          <div className="mt-5">
            <Button type="submit" variant="outline" size="sm" disabled={busy}>
              <KeyRound />
              {t("Update password")}
            </Button>
          </div>
        </Section>
      </form>
      <Section
        title={t("Two-factor authentication")}
        description={t("An additional layer of security for your account.")}
      >
        <div className="settings-row">
          <div className="row-icon">
            <ShieldCheck />
            <div>
              <strong>{t("Authenticator app")}</strong>
              <p>
                <span className="status-dot" />
                {t(
                  data.user.twoFactorEnabled
                    ? "Enabled for this account"
                    : "Not enabled for this account",
                )}
              </p>
            </div>
          </div>
          {data.user.twoFactorEnabled ? (
            <Button
              variant="outline"
              size="sm"
              id="profileDisable2fa"
              onClick={() =>
                passwordAction(t("Disable 2FA?"), async (password) => {
                  await send("/api/auth/two-factor/disable", { password });
                  reload();
                  return true;
                })
              }
            >
              {t("Disable")}
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              id="profileEnable2fa"
              onClick={async () => {
                try {
                  const setup = await send("/api/auth/two-factor/setup", {});
                  const result = await dialog({
                    title: t("Enable 2FA"),
                    body: (
                      <div className="two-factor-setup">
                        <img src={setup.qr} alt={t("Authenticator QR code")} />
                        <p>{setup.secret}</p>
                      </div>
                    ),
                    inputLabel: t("Authentication code"),
                    confirmLabel: t("Enable"),
                    submit: (code) =>
                      send("/api/auth/two-factor/activate", { code }),
                  });
                  if (result !== null) {
                    await showCodes(result.codes);
                    reload();
                  }
                } catch (e: any) {
                  notify(e.message, true);
                }
              }}
            >
              {t("Enable")}
            </Button>
          )}
        </div>
        {data.user.twoFactorEnabled && (
          <div className="settings-row">
            <div className="row-icon">
              <Download />
              <div>
                <strong>{t("Backup codes")}</strong>
                <p>{t("Keep these codes in a safe place.")}</p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              id="profileRecovery"
              onClick={async () => {
                const result = await passwordAction(
                  t("Generate new recovery codes"),
                  (password) =>
                    send("/api/auth/two-factor/recovery", { password }),
                );
                if (result !== null) await showCodes(result.codes);
              }}
            >
              {t("Generate new codes")}
            </Button>
          </div>
        )}
      </Section>
      <Section
        id="profilePasskeys"
        title={t("Passkeys")}
        description={t("Sign in securely using a device you trust.")}
      >
        {(!window.isSecureContext || !window.PublicKeyCredential || !navigator.credentials) && <p role="status" className="section-description">{t("Passkeys require a secure connection and a supported browser.")}</p>}
        {passkeys.error ? (
          <Callout error title={passkeys.error.message} />
        ) : !passkeys.data ? (
          <Loading />
        ) : (
          <>
            <div className="passkey-list">
              {!passkeys.data.passkeys.length ? (
                <Empty
                  title={t("No passkeys added")}
                  description={t("Your saved passkeys will appear here.")}
                />
              ) : (
                passkeys.data.passkeys.map((key: any) => (
                  <div className="settings-row" key={key.id}>
                    <div className="row-icon">
                      <Fingerprint />
                      <div>
                        <strong>{key.name}</strong>
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t("Delete passkey") + ": " + key.name}
                      onClick={() =>
                        passwordAction(
                          t("Delete passkey"),
                          async (password) => {
                            await send(
                              "/api/profile/passkeys/" + key.id,
                              { password },
                              "DELETE",
                            );
                            passkeys.reload();
                            return true;
                          },
                        )
                      }
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ))
              )}
            </div>
            <Field
              label={t("Passkey name")}
              id="passkeyName"
              value={passkeyName}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
            />
            <div className="mt-5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                id="addPasskey"
                disabled={
                  !passkeys.data.available ||
                  !window.isSecureContext ||
                  !window.PublicKeyCredential ||
                  !navigator.credentials ||
                  !passkeyName.trim()
                }
                onClick={async () => {
                  const result = await passwordAction(
                    t("Add passkey"),
                    async (password) => {
                      const options = await send(
                        "/api/profile/passkeys/register/options",
                        { password },
                      );
                      const response = await registerCredential(options);
                      await send("/api/profile/passkeys/register/verify", {
                        response,
                        name: passkeyName.trim(),
                      });
                      passkeys.reload();
                      return true;
                    },
                  );
                  if (result !== null) notify(t("Changes saved"));
                }}
              >
                <Fingerprint />
                {t("Add passkey")}
              </Button>
            </div>
          </>
        )}
      </Section>
      <Callout title={t("Keep your account protected")}>
        {t("Password and OAuth sign-ins still require 2FA when enabled.")}
      </Callout>
    </>
  );
}
