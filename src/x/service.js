// What the HTTP layer talks to: fetches through XClient, normalizes, caches.

import { XError } from './client.js';
import {
  normalizeTweet,
  normalizeUser,
  parseTimeline,
  parseConversation,
  findInstructions,
  avatarUrl,
} from './normalize.js';

const MINUTE = 60_000;

export const TABS = {
  media: 'UserMedia',
  photos: 'UserPhotoTimeline',
  videos: 'UserVideoTimeline',
  posts: 'UserOriginalsTimeline',
  replies: 'UserRepliesTimeline',
  reposts: 'UserRepostsTimeline',
  highlights: 'UserHighlightsTweets',
  likes: 'Likes',
};

// Older operations that cover the same ground if X retires a newer one.
const FALLBACK = {
  UserOriginalsTimeline: 'UserTweets',
  UserRepliesTimeline: 'UserTweetsAndReplies',
  UserPhotoTimeline: 'UserMedia',
  UserVideoTimeline: 'UserMedia',
};

export class XService {
  constructor({ client, cache, log = () => {} }) {
    this.client = client;
    this.cache = cache;
    this.log = log;
  }

  get session() {
    return this.client.session;
  }

  async viewer({ fresh = false } = {}) {
    if (!this.session.active) return null;
    const key = `viewer:${this.session.userId || 'unknown'}`;
    if (fresh) this.cache.map.delete(key);
    return this.cache.wrap(key, 10 * MINUTE, async () => {
      const data = await this.client.graphql('Viewer', { withCommunitiesMemberships: true }, { auth: 'session' });
      const user = normalizeUser(data.viewer?.user_results?.result);
      if (!user || user.unavailable) throw new XError('auth_failed', 'X did not return an account for this session.');
      return user;
    });
  }

  async post(id) {
    return this.cache.wrap(`post:${id}:${this.session.active ? 's' : 'g'}`, 2 * MINUTE, async () => {
      if (this.session.active) {
        try {
          return await this.#conversation(id);
        } catch (err) {
          if (!(err instanceof XError) || err.code === 'rate_limited' || err.code === 'network') throw err;
          this.log(`TweetDetail failed for ${id} (${err.code}); falling back to single post`);
        }
      }
      const data = await this.client.graphql('TweetResultByRestId', {
        tweetId: id,
        withCommunity: false,
        includePromotedContent: false,
        withVoice: false,
      });
      const post = normalizeTweet(data.tweetResult?.result);
      if (!post) throw new XError('not_found', 'This post doesn’t exist.');
      return { post, ancestors: [], replies: [], cursor: null, partial: true };
    });
  }

  async #conversation(id, cursor = null) {
    const variables = {
      focalTweetId: id,
      referrer: 'tweet',
      with_rux_injections: false,
      rankingMode: 'Relevance',
      includePromotedContent: false,
      withCommunity: true,
      withQuickPromoteEligibilityTweetFields: false,
      withBirdwatchNotes: true,
      withVoice: true,
    };
    if (cursor) variables.cursor = cursor;
    const data = await this.client.graphql('TweetDetail', variables, { auth: 'session' });
    const conv = parseConversation(findInstructions(data), id);
    if (!cursor && !conv.focal) throw new XError('not_found', 'This post doesn’t exist.');
    return { post: conv.focal, ancestors: conv.ancestors, replies: conv.replies, cursor: conv.cursor, partial: false };
  }

  async replies(id, cursor) {
    if (!this.session.active) throw new XError('auth_required', 'Replies need an X session. Add your cookies in Settings.');
    return this.cache.wrap(`replies:${id}:${cursor}`, 2 * MINUTE, async () => {
      const conv = await this.#conversation(id, cursor);
      return { replies: conv.replies, cursor: conv.cursor && conv.cursor !== cursor ? conv.cursor : null };
    });
  }

  async user({ screenName, userId }) {
    const key = screenName ? `user:@${screenName.toLowerCase()}` : `user:#${userId}`;
    return this.cache.wrap(key, 5 * MINUTE, async () => {
      // Lookups by numeric id get firewalled on the session endpoint, while
      // the guest endpoint serves them fine.
      const data = screenName
        ? await this.client.graphql('UserByScreenName', { screen_name: screenName, withGrokTranslatedBio: false })
        : await this.client.graphql('UserByRestId', { userId, withSafetyModeUserFields: true }, { auth: 'guest' });
      const user = normalizeUser(data.user?.result);
      if (!user) throw new XError('not_found', 'This account doesn’t exist.');
      if (user.unavailable) {
        if (/suspend/i.test(user.reason)) throw new XError('suspended', 'This account is suspended.');
        throw new XError('unavailable', 'This account is unavailable.');
      }
      return user;
    });
  }

  async timeline(userId, tab, cursor = null, count = 20) {
    const op = TABS[tab];
    if (!op) throw new XError('bad_request', `Unknown tab “${tab}”.`);
    if (!this.session.active) {
      throw new XError('auth_required', 'Profile timelines need an X session. Add your cookies in Settings.');
    }
    return this.cache.wrap(`tl:${userId}:${tab}:${cursor || ''}`, 2 * MINUTE, async () => {
      const variables = {
        userId,
        count,
        includePromotedContent: false,
        withClientEventToken: false,
        withBirdwatchNotes: false,
        withQuickPromoteEligibilityTweetFields: false,
        withVoice: true,
      };
      if (cursor) variables.cursor = cursor;
      let data;
      try {
        data = await this.client.graphql(op, variables, { auth: 'session' });
      } catch (err) {
        if (!FALLBACK[op] || !(err instanceof XError) || err.code !== 'upstream') throw err;
        data = await this.client.graphql(FALLBACK[op], variables, { auth: 'session' });
      }
      const { entries, cursor: next, pinned } = parseTimeline(findInstructions(data));
      let list = entries;
      if (tab === 'photos') list = list.filter((e) => e.kind !== 'post' || e.post.media.some((m) => m.type === 'photo'));
      if (tab === 'videos') list = list.filter((e) => e.kind !== 'post' || e.post.media.some((m) => m.type !== 'photo'));
      return {
        entries: list,
        pinned: cursor ? null : pinned,
        // X keeps handing out cursors at the end of a timeline; an empty page means done
        cursor: entries.length && next && next !== cursor ? next : null,
      };
    });
  }

  async searchUsers(q) {
    const query = String(q || '').trim().replace(/^@/, '');
    if (!query) return [];
    return this.cache.wrap(`typeahead:${query.toLowerCase()}`, 5 * MINUTE, async () => {
      const data = await this.client.rest('/1.1/search/typeahead.json', {
        include_ext_is_blue_verified: 1,
        include_ext_verified_type: 1,
        include_ext_profile_image_shape: 1,
        q: query,
        src: 'search_box',
        result_type: 'users',
      });
      return (data.users || []).slice(0, 8).map((u) => ({
        id: u.id_str,
        screenName: u.screen_name,
        name: u.name,
        avatar: avatarUrl(u.profile_image_url_https, '200x200'),
        avatarShape: String(u.ext_profile_image_shape || 'Circle').toLowerCase(),
        verified: u.ext_verified_type === 'Business' ? 'business' : u.ext_verified_type === 'Government' ? 'government' : u.ext_is_blue_verified ? 'blue' : null,
        protected: Boolean(u.is_protected),
      }));
    });
  }
}
