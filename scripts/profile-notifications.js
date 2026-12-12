'use strict';

const notificationColumns = Object.freeze({
  loginNotifications: 'login_notifications',
  followerNotifications: 'follower_notifications',
  feedPostNotifications: 'feed_post_notifications',
  feedReplyNotifications: 'feed_reply_notifications',
});

const mailEvents = {
  new_follower: { preference: 'followerNotifications', subject: 'New follower', tab: 'followers', link: 'profile_link' },
  feed_post: { preference: 'feedPostNotifications', subject: 'New post on your feed', tab: 'posts', link: 'feed_link' },
  feed_reply: { preference: 'feedReplyNotifications', subject: 'New reply on your feed', tab: 'posts', link: 'feed_link' },
};

function createProfileNotifier({ query, getMailer, validEmailAddress, emailTemplate, enqueueMail, baseUrl }) {
  return async (event, { owner, actor, message }) => {
    const config = mailEvents[event];
    if (!getMailer() || Number(owner.user_id) === Number(actor.id)) return;
    try {
      const [recipient] = await query(`SELECT u.email,u.username,p.${notificationColumns[config.preference]} AS enabled
        FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id WHERE u.id=? AND u.verified_at IS NOT NULL`,
      [owner.user_id]);
      if (!recipient || recipient.enabled != null && !Number(recipient.enabled) || !validEmailAddress(recipient.email)) return;
      const href = new URL('/profile/' + Number(owner.user_id) + '/' + config.tab, baseUrl).href;
      const values = { username: recipient.username, actor_name: actor.username, message, [config.link]: href };
      const dedupeKey = event === 'new_follower'
        ? 'follow:' + Number(owner.user_id) + ':' + Number(actor.id) + ':' + new Date().toISOString().slice(0, 10)
        : null;
      await enqueueMail(recipient.email, config.subject, emailTemplate(event + '.html', values), undefined, dedupeKey);
    } catch (error) {
      console.error('[Teralth Wiki] Profile notification could not be queued:', error.code || error.name || 'Error');
    }
  };
}

module.exports = { notificationColumns, createProfileNotifier };
