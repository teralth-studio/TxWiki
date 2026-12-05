import React, { useEffect, useState } from "react";
import {
  Mail,
  CalendarDays,
  LockKeyhole,
  UserRoundPlus,
  MessageSquare,
  FileText,
  Users,
  UserRound,
  Check,
  Pencil,
  Trash2,
} from "lucide-react";
import {
  api,
  send,
  useClient,
  useResource,
  safeImage,
  cleanHTML,
  dateText,
  Data,
} from "../shared/client";
import {
  Avatar,
  Badge,
  RoleBadge,
  Button,
  Empty,
  Footer,
  Pagination,
  Loading,
  Callout,
} from "../shared/production-components";
const sections = ["profile", "feed", "activity", "followers", "following"];
export default function Profile({
  id,
  section,
  invalid,
}: {
  id: string;
  section: string;
  invalid: boolean;
}) {
  const { config, user, lang, t, notify } = useClient(),
    resource = useResource("/api/users/" + encodeURIComponent(id));
  const data = resource.data?.profile,
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (data) document.title = data.username + " · " + config.site.name;
  }, [data?.username]);
  const denied =
    invalid ||
    !sections.includes(section) ||
    resource.error ||
    (data &&
      ((section === "activity" && !data.showActivity) ||
        (["followers", "following"].includes(section) &&
          !data.showFollowers &&
          !data.isOwner)));
  const base = "/profile/" + id;
  const tabs = [
    ["profile", t("Profile")],
    ["feed", t("Feed")],
    ...(data?.showActivity ? [["activity", t("Activity")]] : []),
    ...(data?.showFollowers || data?.isOwner
      ? [
          ["followers", t("Followers")],
          ["following", t("Following")],
        ]
      : []),
  ];
  const follow = async () => {
    setBusy(true);
    try {
      await send(
        "/api/users/" + id + "/follow",
        {},
        data.isFollowing ? "DELETE" : "POST",
      );
      resource.reload();
    } catch (e: any) {
      notify(e.message, true);
    } finally {
      setBusy(false);
    }
  };
  const activity: Data = {
    reading_documentation: t("Reading documentation"),
    viewing_profile: t("Viewing a profile"),
    editing_profile: t("Updating their profile"),
    editing_documentation: t("Editing documentation"),
    managing_settings: t("Managing settings"),
  };
  return (
    <main
      className="profile-panel scroll-panel"
      id="main-content"
      tabIndex={-1}
    >
      <div className="public-profile">
        {denied ? (
          <div className="unavailable">
            <Empty
              title={t("Profile unavailable")}
              description={t(
                "This profile is private or is no longer available.",
              )}
            />
          </div>
        ) : !data ? (
          <Loading />
        ) : (
          <>
            {data.isOwner && !data.isPublic && (
              <Callout title={t("Your profile is private")}>
                {t("Only you can preview this profile.")}
              </Callout>
            )}
            <div className={data.banner ? "" : "no-cover"}>
              {data.banner && (
                <img
                  className="profile-cover"
                  src={safeImage(data.banner)}
                  alt=""
                />
              )}
              <div className="profile-identity">
                <Avatar name={data.username} src={data.avatar} size="large" />
                <div className="profile-name">
                  <h1>
                    {data.fullName || data.username}
                    {data.role && <RoleBadge role={data.role} />}
                  </h1>
                  {data.lastSeen && (
                    <p>
                      <span className="status-dot" />
                      {t("Last active")}{" "}
                      {dateText(
                        Number(data.lastSeen),
                        lang,
                        config.site.timeZone,
                      )}
                      {activity[data.lastActivity]
                        ? " · " + activity[data.lastActivity]
                        : ""}
                    </p>
                  )}
                </div>
                {data.isOwner ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => location.assign("/settings/public")}
                  >
                    <Pencil />
                    {t("Edit profile")}
                  </Button>
                ) : user ? (
                  <Button
                    variant="outline"
                    size="sm"
                    id="followUser"
                    disabled={busy}
                    onClick={follow}
                  >
                    {data.isFollowing ? <Check /> : <UserRoundPlus />}
                    {t(data.isFollowing ? "Unfollow" : "Follow")}
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      location.assign("/login?next=" + encodeURIComponent(base))
                    }
                  >
                    <UserRoundPlus />
                    {t("Follow")}
                  </Button>
                )}
              </div>
            </div>
            <nav className="profile-tabs" aria-label={t("Public profile tabs")}>
              {tabs.map(([key, label]) => (
                <button
                  key={key}
                  className={section === key ? "active" : ""}
                  aria-current={section === key ? "page" : undefined}
                  onClick={() =>
                    location.assign(key === "profile" ? base : base + "/" + key)
                  }
                >
                  {label}
                  {key === "followers" && data.followers !== undefined
                    ? " " + data.followers
                    : ""}
                </button>
              ))}
            </nav>
            {section === "profile" ? (
              <div className="profile-body">
                <aside className="profile-about">
                  <h2>{t("Details")}</h2>
                  <dl>
                    {data.fullName && (
                      <div>
                        <dt>{t("Full name")}</dt>
                        <dd>{data.fullName}</dd>
                      </div>
                    )}
                    {data.email && (
                      <div>
                        <dt>{t("Email")}</dt>
                        <dd>
                          <Mail />
                          {data.email}
                        </dd>
                      </div>
                    )}
                    {data.role && (
                      <div>
                        <dt>{t("Role")}</dt>
                        <dd>
                          <RoleBadge role={data.role} />
                        </dd>
                      </div>
                    )}
                    {data.joinedAt && (
                      <div>
                        <dt>{t("Joined")}</dt>
                        <dd>
                          <CalendarDays />
                          {dateText(data.joinedAt, lang, config.site.timeZone)}
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt>{t("Username")}</dt>
                      <dd>@{data.username}</dd>
                    </div>
                  </dl>
                </aside>
                <section className="profile-bio">
                  {data.biography ? (
                    <div
                      dangerouslySetInnerHTML={{
                        __html: cleanHTML(data.biography),
                      }}
                    />
                  ) : (
                    <Empty
                      title={t("No biography yet")}
                      description={t(
                        "This user has not added a biography yet.",
                      )}
                    />
                  )}
                </section>
              </div>
            ) : section === "feed" ? (
              <Feed profile={data} />
            ) : (
              <Listing profile={data} section={section} activity={activity} />
            )}
          </>
        )}
        <Footer />
      </div>
    </main>
  );
}
function Feed({ profile }: { profile: Data }) {
  const { user, t, lang, config, notify, dialog } = useClient(),
    [page, setPage] = useState(1),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const base = "/api/users/" + profile.id,
    resource = useResource(base + "/feed?page=" + page);
  const reply = async (post: any) => {
    await dialog({
      title: t("Reply"),
      inputLabel: t("Write a message"),
      submit: async (value: string) => {
        await send(base + "/feed", { body: value, parentId: post.id });
        resource.reload();
        return true;
      },
    });
  };
  const remove = async (post: any) => {
    await dialog({
      title: t("Delete post?"),
      confirmLabel: t("Delete"),
      submit: async () => {
        await api(base + "/feed/" + post.id, { method: "DELETE" });
        resource.reload();
        return true;
      },
    });
  };
  const entry = (post: any, isReply = false): React.ReactNode => (
    <article
      className={`feed-item ${isReply ? "feed-reply" : ""}`}
      key={post.id}
    >
      <div className="feed-author">
        <Avatar name={post.username} />
        <div>
          <a href={`/profile/${post.author_id}`}>
            <strong>{post.username}</strong>
          </a>
          <small>{dateText(post.created_at, lang, config.site.timeZone)}</small>
        </div>
      </div>
      <p className="feed-message">{post.body}</p>
      <div className="feed-actions">
        {!isReply && profile.canPost && (
          <Button variant="ghost" size="sm" onClick={() => reply(post)}>
            <MessageSquare />
            {t("Reply")}
          </Button>
        )}
        {user &&
          (profile.isOwner || Number(user.id) === Number(post.author_id)) && (
            <Button variant="ghost" size="sm" onClick={() => remove(post)}>
              <Trash2 />
              {t("Delete")}
            </Button>
          )}
      </div>
      {(post.replies || []).map((item: any) => entry(item, true))}
    </article>
  );
  return (
    <section className="profile-feed" aria-label={t("Feed")}>
      {profile.canPost ? (
        <form
          className="feed-compose"
          id="profileFeedForm"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy || !message.trim()) return;
            setBusy(true);
            try {
              await send(base + "/feed", { body: message });
              setMessage("");
              resource.reload();
            } catch (error: any) {
              notify(error.message, true);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Avatar name={user?.username} src={user?.avatar} />
          <textarea
            aria-label={t("Write a message")}
            placeholder={t("Share an update…")}
            value={message}
            id="feedMessage"
            maxLength={2000}
            required
            onChange={(e) => setMessage(e.target.value)}
          />
          <Button size="sm" disabled={busy || !message.trim()}>
            {t("Publish")}
          </Button>
        </form>
      ) : (
        <p>
          {user ? (
            t("You cannot post on this feed.")
          ) : (
            <a
              href={
                "/login?next=" +
                encodeURIComponent("/profile/" + profile.id + "/feed")
              }
            >
              {t("Sign in to participate.")}
            </a>
          )}
        </p>
      )}
      {resource.error ? (
        <Callout error title={t(resource.error.message)} />
      ) : !resource.data ? (
        <Loading />
      ) : resource.data.posts?.length ? (
        <>
          {resource.data.posts.map((post: any) => entry(post))}
          <Pagination
            page={page}
            total={resource.data.total}
            onPage={setPage}
          />
        </>
      ) : (
        <Empty
          title={t("No posts yet")}
          description={t("Updates will appear here when they are shared.")}
        />
      )}
    </section>
  );
}
function Listing({
  profile,
  section,
  activity,
}: {
  profile: Data;
  section: string;
  activity: Data;
}) {
  const { t, lang, config, notify } = useClient(),
    [page, setPage] = useState(1),
    [busy, setBusy] = useState<number | null>(null);
  const resource = useResource(
    "/api/users/" + profile.id + "/" + section + "?page=" + page,
  );
  if (resource.error)
    return (
      <div className="profile-list">
        <Callout error title={resource.error.message} />
      </div>
    );
  if (!resource.data)
    return (
      <div className="profile-list">
        <Loading />
      </div>
    );
  const items =
    section === "activity" ? resource.data.activity : resource.data.users;
  return (
    <section
      className="profile-list"
      aria-label={t(
        section === "activity"
          ? "Activity"
          : section === "following"
            ? "Following"
            : "Followers",
      )}
    >
      {!items?.length ? (
        <Empty
          title={t(
            section === "activity"
              ? "No activity yet"
              : section === "following"
                ? "Not following anyone yet"
                : "No followers yet",
          )}
          description={t("Updates will appear here when available.")}
        />
      ) : (
        items.map((item: any, index: number) => (
          <div className="person-row" key={item.id || index}>
            {section === "activity" ? (
              <div className="space-icon">
                <FileText size={16} />
              </div>
            ) : (
              <Avatar name={item.private ? "" : item.username} size="medium" />
            )}
            <div className="person-copy">
              {section === "activity" ? (
                <>
                  <strong>{activity[item.action] || t("Activity")}</strong>
                  <p>{dateText(item.created_at, lang, config.site.timeZone)}</p>
                </>
              ) : item.private ? (
                <strong>
                  {t("Private account")}
                  <LockKeyhole
                    size={11}
                    className="inline ml-1 text-muted-foreground"
                  />
                </strong>
              ) : (
                <strong>
                  <a href={`/profile/${item.id}`}>{item.username}</a>
                </strong>
              )}
            </div>
            {profile.isOwner && section === "following" && item.id && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy === item.id}
                onClick={async () => {
                  setBusy(item.id);
                  try {
                    await api("/api/users/" + item.id + "/follow", {
                      method: "DELETE",
                    });
                    resource.reload();
                  } catch (e: any) {
                    notify(e.message, true);
                  } finally {
                    setBusy(null);
                  }
                }}
              >
                <Check />
                {t("Unfollow")}
              </Button>
            )}
          </div>
        ))
      )}
      <Pagination page={page} total={resource.data.total} onPage={setPage} />
    </section>
  );
}
