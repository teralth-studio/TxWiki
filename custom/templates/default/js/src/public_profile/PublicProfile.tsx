import { useState } from "react";
import {
  Mail,
  CalendarDays,
  MapPin,
  Link,
  LockKeyhole,
  UserRoundPlus,
  MessageSquare,
  Heart,
  FileText,
  GitCommitHorizontal,
  Users,
  UserRound,
  Check,
  Pencil,
} from "lucide-react";
import mountains from "../shared/assets/mountains";
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  Footer,
  PaginationSample,
  SkeletonSample,
} from "../shared/components";
export const profileSamples = [
  ["full", "Public profile"],
  ["minimal", "Hidden personal fields"],
  ["no-cover", "Without cover"],
  ["no-avatar", "Without avatar"],
  ["empty", "Empty content"],
  ["private", "Private profile"],
  ["unavailable", "Profile unavailable"],
  ["activity-hidden", "Activity hidden"],
  ["social-hidden", "Followers hidden"],
  ["loading", "Loading"],
] as const;
export type ProfileTab = "Profile" | "Feed" | "Activity" | "Followers" | "Following";
function ProfileBio({ empty }: { empty: boolean }) {
  return empty ? (
    <EmptyState
      title="No biography yet"
      description="This user hasn’t added a biography."
      icon={UserRound}
    />
  ) : (
    <>
      <h2>About me</h2>
      <p>
        I’m a product designer working on documentation and developer experience. I care about
        making complex information feel approachable.
      </p>
      <p>
        At TxWiki, I help organize our guides and keep the documentation consistent across projects.
      </p>
      <h3>Currently working on</h3>
      <ul>
        <li>Getting started guides for new contributors</li>
        <li>A more consistent documentation structure</li>
        <li>Accessible patterns for technical content</li>
      </ul>
      <blockquote>Clear writing is part of good design.</blockquote>
      <h3>Away from the screen</h3>
      <p>Usually hiking, reading, or finding a new place for coffee.</p>
    </>
  );
}
function Feed({ empty }: { empty: boolean }) {
  return (
    <div className="profile-feed">
      <div className="feed-compose">
        <Avatar />
        <span>Share an update…</span>
        <Button size="sm">Publish</Button>
      </div>
      {empty ? (
        <EmptyState
          title="No posts yet"
          description="Updates will appear here when they are shared."
          icon={MessageSquare}
        />
      ) : (
        <>
          <div className="feed-item">
            <div className="feed-author">
              <Avatar />
              <div>
                <strong>Alex Morgan</strong>
                <small>December 2, 2026 · 10:24 AM</small>
              </div>
            </div>
            <p>
              Updated the getting started guides with a clearer overview of spaces and pages. The
              new structure should make it easier to find your way around.
            </p>
            <blockquote>
              <span className="flex items-center gap-2 font-medium">
                <FileText size={14} />
                Introduction
              </span>
              <span className="text-muted-foreground">Documentation / Getting started</span>
            </blockquote>
            <div className="feed-actions">
              <Button variant="ghost" size="sm">
                <Heart />
                Like
              </Button>
              <Button variant="ghost" size="sm">
                <MessageSquare />
                Reply
              </Button>
            </div>
          </div>
          <div className="feed-item">
            <div className="feed-author">
              <Avatar name="Jamie Chen" />
              <div>
                <strong>Jamie Chen</strong>
                <small>December 1, 2026 · Reply to Alex Morgan</small>
              </div>
            </div>
            <p>
              The configuration examples are really helpful. I added a note about public workspace
              visibility.
            </p>
            <div className="feed-actions">
              <Button variant="ghost" size="sm">
                <Heart />
                Like
              </Button>
              <Button variant="ghost" size="sm">
                <MessageSquare />
                Reply
              </Button>
            </div>
          </div>
          <div className="feed-item">
            <div className="feed-author">
              <Avatar />
              <div>
                <strong>Alex Morgan</strong>
                <small>November 28, 2026 · 3:18 PM</small>
              </div>
            </div>
            <p>
              A small documentation update: page titles and breadcrumbs now follow the same
              conventions across all spaces.
            </p>
            <div className="feed-actions">
              <Button variant="ghost" size="sm">
                <Heart />
                Like
              </Button>
              <Button variant="ghost" size="sm">
                <MessageSquare />
                Reply
              </Button>
            </div>
          </div>
          <PaginationSample />
        </>
      )}
    </div>
  );
}
function Activity({ empty }: { empty: boolean }) {
  return (
    <div className="profile-list">
      {empty ? (
        <EmptyState
          title="No activity yet"
          description="Public documentation activity will appear here."
          icon={GitCommitHorizontal}
        />
      ) : (
        <>
          <p className="nav-label !mx-0 !mt-7">DECEMBER 2026</p>
          {[
            ["Updated a page", "Introduction", "December 2 · Documentation"],
            ["Replied to a post", "Getting started guides", "December 1 · Public feed"],
            ["Updated a page", "Configuration", "December 1 · Documentation"],
            ["Created a page", "Pages & navigation", "November 28 · Documentation"],
          ].map(([title, page, date]) => (
            <div className="person-row" key={page}>
              <div className="space-icon">
                <FileText size={16} />
              </div>
              <div className="person-copy">
                <strong>
                  {title} <span className="font-normal text-muted-foreground">· {page}</span>
                </strong>
                <p>{date}</p>
              </div>
            </div>
          ))}
          <PaginationSample />
        </>
      )}
    </div>
  );
}
function People({ empty, following }: { empty: boolean; following: boolean }) {
  return (
    <div className="profile-list">
      {empty ? (
        <EmptyState
          title={following ? "Not following anyone yet" : "No followers yet"}
          description="People will appear here when available."
          icon={Users}
        />
      ) : (
        <>
          {[
            ["Jamie Chen", "Documentation contributor", false],
            ["Samantha Williams-Richardson", "Technical writer", false],
            ["Private account", "", true],
            ["Robin Park", "Frontend developer", false],
            ["Taylor Anderson", "Product designer", false],
          ].map(([name, bio, priv]) => (
            <div className="person-row" key={String(name)}>
              <Avatar name={String(name)} size="medium" neutral={Boolean(priv)} />
              <div className="person-copy">
                <strong>
                  {String(name)}{" "}
                  {priv && <LockKeyhole size={11} className="inline ml-1 text-muted-foreground" />}
                </strong>
                {!priv && <p>{String(bio)}</p>}
              </div>
              {!priv && (
                <Button variant="outline" size="sm">
                  {following ? (
                    <>
                      <Check />
                      Following
                    </>
                  ) : (
                    <>
                      <UserRoundPlus />
                      Follow
                    </>
                  )}
                </Button>
              )}
            </div>
          ))}
          <PaginationSample />
        </>
      )}
    </div>
  );
}
export function PublicProfile({
  sample,
  initialTab = "Profile",
  onSettings,
}: {
  sample: string;
  initialTab?: ProfileTab;
  onSettings?: () => void;
}) {
  const [tab, setTab] = useState<ProfileTab>(initialTab);
  const minimal = sample === "minimal";
  const empty = sample === "empty";
  const privateProfile = sample === "private" || sample === "unavailable";
  const noCover = sample === "no-cover" || empty;
  const tabs: ProfileTab[] = [
    "Profile",
    "Feed",
    ...(sample === "activity-hidden" || minimal ? [] : ["Activity" as const]),
    ...(sample === "social-hidden" || minimal ? [] : ["Followers" as const, "Following" as const]),
  ];
  const shownTab = tabs.includes(tab) ? tab : "Profile";
  return (
    <main className="profile-panel scroll-panel">
      <div className="public-profile">
        {sample === "loading" ? (
          <SkeletonSample />
        ) : privateProfile ? (
          <div className="unavailable">
            <EmptyState
              title="Profile unavailable"
              description="This profile is private or is no longer available."
              icon={LockKeyhole}
            />
          </div>
        ) : (
          <>
            <div className={noCover ? "no-cover" : ""}>
              {!noCover && (
                <img
                  className="profile-cover"
                  src={mountains.url}
                  alt="Black and white alpine mountain ridge"
                />
              )}
              <div className="profile-identity">
                <Avatar size="large" neutral={sample === "no-avatar" || minimal || empty} />
                <div className="profile-name">
                  <h1>
                    {minimal ? "alexmorgan" : "Alex Morgan"}
                    {!minimal && <Badge>Contributor</Badge>}
                  </h1>
                  {!minimal && sample !== "activity-hidden" && (
                    <p>
                      <span className="status-dot" />
                      Last active 2 hours ago
                    </p>
                  )}
                </div>
                <Button variant="outline" size="sm" onClick={onSettings}>
                  <Pencil />
                  Edit profile
                </Button>
              </div>
            </div>
            <nav className="profile-tabs" aria-label="Public profile tabs">
              {tabs.map((t) => (
                <button
                  key={t}
                  className={shownTab === t ? "active" : ""}
                  onClick={() => setTab(t)}
                >
                  {t}
                </button>
              ))}
            </nav>
            {shownTab === "Profile" ? (
              <div className="profile-body">
                <aside className="profile-about">
                  <h2>Details</h2>
                  <dl>
                    {!minimal && (
                      <>
                        <div>
                          <dt>Full name</dt>
                          <dd>Alex Morgan</dd>
                        </div>
                        <div>
                          <dt>Email</dt>
                          <dd>
                            <Mail />
                            alex@example.com
                          </dd>
                        </div>
                        <div>
                          <dt>Role</dt>
                          <dd>
                            <Badge>Contributor</Badge>
                          </dd>
                        </div>
                        <div>
                          <dt>Joined</dt>
                          <dd>
                            <CalendarDays />
                            November 12, 2025
                          </dd>
                        </div>
                      </>
                    )}
                    <div>
                      <dt>Username</dt>
                      <dd>@alexmorgan</dd>
                    </div>
                    {!minimal && (
                      <>
                        <div>
                          <dt>Location</dt>
                          <dd>
                            <MapPin />
                            Portland, Oregon
                          </dd>
                        </div>
                        <div>
                          <dt>Website</dt>
                          <dd>
                            <Link />
                            alexmorgan.design
                          </dd>
                        </div>
                      </>
                    )}
                  </dl>
                </aside>
                <section className="profile-bio">
                  <ProfileBio empty={empty} />
                </section>
              </div>
            ) : shownTab === "Feed" ? (
              <Feed empty={empty} />
            ) : shownTab === "Activity" ? (
              <Activity empty={empty} />
            ) : (
              <People empty={empty} following={shownTab === "Following"} />
            )}
          </>
        )}
        <Footer />
      </div>
    </main>
  );
}
