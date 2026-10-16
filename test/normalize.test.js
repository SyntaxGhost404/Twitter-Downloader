import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTweet, normalizeUser, normalizeMedia, photoUrl, avatarUrl, parseTimeline, parseConversation } from '../src/x/normalize.js';

const user = {
  __typename: 'User',
  rest_id: '11348282',
  core: { name: 'NASA', screen_name: 'NASA', created_at: 'Wed Dec 19 20:20:32 +0000 2007' },
  avatar: { image_url: 'https://pbs.twimg.com/profile_images/1/abc_normal.jpg' },
  banner: { image_url: 'https://pbs.twimg.com/profile_banners/11348282/1788992290' },
  profile_image_shape: 'Square',
  verification: { verified_type: 'Government' },
  relationship_counts: { followers: 92321738, following: 115 },
  tweet_counts: { tweets: 74427, media_tweets: 28197 },
  privacy: { protected: false },
};

const chars = (s) => Array.from(s);
const slice = (s, e) => chars(s).slice(e.start, e.end).join('');

test('entity offsets count escaped characters (&amp; is five long)', () => {
  // "a & b 🚀 @Space_Station go https://t.co/x https://t.co/m" as X sends it
  const full = 'a &amp; b 🚀 @Space_Station go https://t.co/xyz https://t.co/med';
  const at = (needle) => chars(full.slice(0, full.indexOf(needle))).length;
  const post = normalizeTweet({
    __typename: 'Tweet',
    rest_id: '1',
    core: { user_results: { result: user } },
    legacy: {
      full_text: full,
      created_at: 'Wed Oct 14 22:03:08 +0000 2026',
      display_text_range: [0, at(' https://t.co/med')],
      entities: {
        user_mentions: [{ screen_name: 'Space_Station', indices: [at('@'), at('@') + 14] }],
        urls: [{ url: 'https://t.co/xyz', expanded_url: 'https://go.nasa.gov/4i6Xa9I', display_url: 'go.nasa.gov/4i6Xa9I', indices: [at('https://t.co/xyz'), at('https://t.co/xyz') + 16] }],
      },
      favorite_count: 5,
    },
  });
  assert.equal(post.text, 'a & b 🚀 @Space_Station go https://t.co/xyz');
  const [mention, url] = post.entities;
  assert.equal(slice(post.text, mention), '@Space_Station');
  assert.equal(slice(post.text, url), 'https://t.co/xyz');
  assert.equal(url.display, 'go.nasa.gov/4i6Xa9I');
  assert.equal(post.author.verified, 'government');
  assert.equal(post.stats.likes, 5);
});

test('reposts unwrap to the original with a byline', () => {
  const original = {
    __typename: 'Tweet',
    rest_id: '2',
    core: { user_results: { result: user } },
    legacy: { full_text: 'original', created_at: 'Wed Oct 14 22:03:08 +0000 2026' },
  };
  const post = normalizeTweet({
    __typename: 'Tweet',
    rest_id: '3',
    core: { user_results: { result: { ...user, rest_id: '9', core: { ...user.core, screen_name: 'someone', name: 'Some One' } } } },
    legacy: { full_text: 'RT @NASA: original', retweeted_status_result: { result: original } },
  });
  assert.equal(post.id, '2');
  assert.equal(post.repostedBy.screenName, 'someone');
  assert.equal(post.repostId, '3');
});

test('tombstones and unavailable posts', () => {
  assert.equal(normalizeTweet({ __typename: 'TweetTombstone', tombstone: { text: { text: 'gone' } } }).message, 'gone');
  assert.equal(normalizeTweet({ __typename: 'TweetUnavailable', reason: 'Protected' }).tombstone, true);
});

test('video variants sort best first and keep resolution', () => {
  const m = normalizeMedia({
    type: 'video',
    media_key: '13_1',
    media_url_https: 'https://pbs.twimg.com/amplify_video_thumb/1/img/abc.jpg',
    original_info: { width: 1920, height: 1080 },
    video_info: {
      duration_millis: 8475,
      variants: [
        { content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/a/pl/x.m3u8' },
        { bitrate: 288000, content_type: 'video/mp4', url: 'https://video.twimg.com/a/vid/avc1/480x270/a.mp4' },
        { bitrate: 2176000, content_type: 'video/mp4', url: 'https://video.twimg.com/a/vid/avc1/1280x720/b.mp4' },
      ],
    },
  });
  assert.equal(m.type, 'video');
  assert.equal(m.url, 'https://video.twimg.com/a/vid/avc1/1280x720/b.mp4');
  assert.deepEqual(m.variants.map((v) => v.height), [720, 270]);
  assert.equal(m.hls, 'https://video.twimg.com/a/pl/x.m3u8');
  assert.equal(m.duration, 8475);
});

test('photo, avatar and banner URLs', () => {
  assert.equal(photoUrl('https://pbs.twimg.com/media/HUn48qSW8AEmiHh.jpg'), 'https://pbs.twimg.com/media/HUn48qSW8AEmiHh?format=jpg&name=orig');
  assert.equal(photoUrl('https://pbs.twimg.com/media/X.png', 'small'), 'https://pbs.twimg.com/media/X?format=png&name=small');
  assert.equal(avatarUrl('http://pbs.twimg.com/profile_images/1/abc_normal.jpg', 'original'), 'https://pbs.twimg.com/profile_images/1/abc.jpg');
  const u = normalizeUser(user);
  assert.equal(u.avatar, 'https://pbs.twimg.com/profile_images/1/abc_400x400.jpg');
  assert.equal(u.banner, 'https://pbs.twimg.com/profile_banners/11348282/1788992290/1500x500');
  assert.equal(u.avatarShape, 'square');
  assert.equal(u.mediaCount, 28197);
});

test('timelines: modules, grid items, cursors and promoted entries', () => {
  const item = (id) => ({ itemContent: { __typename: 'TimelineTweet', tweet_results: { result: { __typename: 'Tweet', rest_id: id, core: { user_results: { result: user } }, legacy: { full_text: id } } } } });
  const { entries, cursor } = parseTimeline([
    {
      type: 'TimelineAddEntries',
      entries: [
        { entryId: 'tweet-1', content: { __typename: 'TimelineTimelineItem', ...item('1') } },
        { entryId: 'promoted-tweet-9', content: { __typename: 'TimelineTimelineItem', ...item('9') } },
        { entryId: 'profile-grid-0', content: { __typename: 'TimelineTimelineModule', items: [{ item: item('2') }, { item: item('3') }] } },
        { entryId: 'profile-conversation-1', content: { __typename: 'TimelineTimelineModule', items: [{ item: item('4') }, { item: item('5') }] } },
        { entryId: 'cursor-bottom-1', content: { __typename: 'TimelineTimelineCursor', cursorType: 'Bottom', value: 'NEXT' } },
      ],
    },
  ]);
  assert.deepEqual(entries.map((e) => (e.kind === 'post' ? e.post.id : e.posts.map((p) => p.id).join('+'))), ['1', '2', '3', '4+5']);
  assert.equal(cursor, 'NEXT');
});

test('conversations: a first page holding only a "show more" cursor keeps it', () => {
  const item = (id) => ({ itemContent: { __typename: 'TimelineTweet', tweet_results: { result: { __typename: 'Tweet', rest_id: id, core: { user_results: { result: user } }, legacy: { full_text: id } } } } });
  const prompt = (value) => ({
    entryId: 'cursor-showmorethreadsprompt-1',
    content: { __typename: 'TimelineTimelineItem', itemContent: { __typename: 'TimelineTimelineCursor', cursorType: 'ShowMoreThreadsPrompt', value, displayTreatment: { actionText: 'Show more replies' } } },
  });
  const first = parseConversation([{ type: 'TimelineAddEntries', entries: [{ entryId: 'tweet-7', content: { __typename: 'TimelineTimelineItem', ...item('7') } }, prompt('MORE')] }], '7');
  assert.equal(first.focal.id, '7');
  assert.deepEqual(first.replies, []);
  assert.equal(first.cursor, 'MORE');

  const next = parseConversation([{ type: 'TimelineAddEntries', entries: [{ entryId: 'conversationthread-8', content: { __typename: 'TimelineTimelineModule', items: [{ item: item('8') }, { item: item('9') }] } }] }], '7');
  assert.deepEqual(next.replies.map((t) => t.map((p) => p.id)), [['8', '9']]);
  assert.equal(next.cursor, null);
});
