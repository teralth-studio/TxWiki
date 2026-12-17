import bluesky from "@fortawesome/fontawesome-free/svgs/brands/bluesky.svg?inline";
import discord from "@fortawesome/fontawesome-free/svgs/brands/discord.svg?inline";
import facebook from "@fortawesome/fontawesome-free/svgs/brands/facebook.svg?inline";
import github from "@fortawesome/fontawesome-free/svgs/brands/github.svg?inline";
import instagram from "@fortawesome/fontawesome-free/svgs/brands/instagram.svg?inline";
import linkedin from "@fortawesome/fontawesome-free/svgs/brands/linkedin.svg?inline";
import mastodon from "@fortawesome/fontawesome-free/svgs/brands/mastodon.svg?inline";
import reddit from "@fortawesome/fontawesome-free/svgs/brands/reddit.svg?inline";
import rss from "@fortawesome/fontawesome-free/svgs/solid/rss.svg?inline";
import telegram from "@fortawesome/fontawesome-free/svgs/brands/telegram.svg?inline";
import threads from "@fortawesome/fontawesome-free/svgs/brands/threads.svg?inline";
import tiktok from "@fortawesome/fontawesome-free/svgs/brands/tiktok.svg?inline";
import twitch from "@fortawesome/fontawesome-free/svgs/brands/twitch.svg?inline";
import x from "@fortawesome/fontawesome-free/svgs/brands/x-twitter.svg?inline";
import youtube from "@fortawesome/fontawesome-free/svgs/brands/youtube.svg?inline";

const icons = new Map(Object.entries({ bluesky, discord, facebook, github, instagram, linkedin, mastodon, reddit, rss, telegram, threads, tiktok, twitch, x, youtube }));

export function socialIcon(network: string) {
  return icons.get(network.toLowerCase());
}
