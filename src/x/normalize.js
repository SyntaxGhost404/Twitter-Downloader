// Turns X's GraphQL payloads into the small, stable shapes the front end
// renders. Handles both the current user schema (core/avatar/banner blocks)
// and the older "legacy" one, since X still mixes them between endpoints.

const ENTITY_ESCAPES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };

export function unescapeHtml(s) {
  return String(s ?? '').replace(/&(amp|lt|gt|quot|#39);/g, (m) => ENTITY_ESCAPES[m]);
}

function toIso(twitterDate) {
  if (!twitterDate) return null;
  const d = new Date(twitterDate);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function int(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// ---------------------------------------------------------------- media urls

export function photoUrl(base, name = 'orig') {
  if (!base) return null;
  const m = /^(https:\/\/pbs\.twimg\.com\/.+?)\.(jpe?g|png|webp|gif)(?:\?.*)?$/i.exec(base);
  if (!m) return base;
  return `${m[1]}?format=${m[2].toLowerCase() === 'jpeg' ? 'jpg' : m[2].toLowerCase()}&name=${name}`;
}

function photoExt(base) {
  const m = /\.(jpe?g|png|webp|gif)(?:\?|$)/i.exec(base || '');
  return m ? (m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase()) : 'jpg';
}

export function avatarUrl(url, size = '400x400') {
  if (!url) return null;
  const clean = url.replace(/^http:/, 'https:');
  if (size === 'original') return clean.replace(/_(normal|bigger|mini|200x200|400x400)(\.\w+)$/, '$2');
  return clean.replace(/_(normal|bigger|mini|200x200|400x400)(\.\w+)$/, `_${size}$2`);
}

function resolutionFromUrl(url) {
  const m = /\/(\d{2,5})x(\d{2,5})\//.exec(url);
  return m ? { width: Number(m[1]), height: Number(m[2]) } : {};
}

export function normalizeMedia(m) {
  if (!m) return null;
  const type = m.type === 'animated_gif' ? 'gif' : m.type === 'video' ? 'video' : 'photo';
  const base = m.media_url_https || m.media_url;
  const width = m.original_info?.width || m.sizes?.large?.w || null;
  const height = m.original_info?.height || m.sizes?.large?.h || null;
  const item = {
    key: m.media_key || `m_${m.id_str}`,
    id: m.id_str,
    type,
    width,
    height,
    alt: m.ext_alt_text || null,
    thumb: photoUrl(base, 'small'),
    preview: photoUrl(base, width && width > 1200 ? 'large' : 'medium'),
    available: m.ext_media_availability?.status !== 'Unavailable',
    sensitive: Boolean(m.sensitive_media_warning),
  };

  if (type === 'photo') {
    item.url = photoUrl(base, 'orig');
    item.ext = photoExt(base);
    return item;
  }

  const vi = m.video_info || {};
  const all = vi.variants || [];
  item.variants = all
    .filter((v) => v.content_type === 'video/mp4')
    .map((v) => {
      const res = resolutionFromUrl(v.url);
      return {
        url: v.url,
        bitrate: v.bitrate || 0,
        width: res.width || (type === 'gif' ? width : null),
        height: res.height || (type === 'gif' ? height : null),
      };
    })
    .sort((a, b) => b.bitrate - a.bitrate || (b.width || 0) - (a.width || 0));
  item.hls = all.find((v) => /mpegurl/i.test(v.content_type))?.url || null;
  item.url = item.variants[0]?.url || null;
  item.ext = 'mp4';
  item.duration = vi.duration_millis || null;
  item.aspect = Array.isArray(vi.aspect_ratio) ? vi.aspect_ratio : null;
  item.poster = photoUrl(base, 'medium');
  item.views = int(m.mediaStats?.viewCount);
  return item;
}

// ---------------------------------------------------------------- users

function verifiedType(result, legacy) {
  const type = result.verification?.verified_type || legacy.verified_type;
  if (type === 'Business') return 'business';
  if (type === 'Government') return 'government';
  if (result.is_blue_verified || legacy.verified) return 'blue';
  return null;
}

function bioEntities(urls = []) {
  return urls
    .filter((u) => Array.isArray(u.indices))
    .map((u) => ({ type: 'url', start: u.indices[0], end: u.indices[1], url: u.expanded_url || u.url, display: u.display_url || u.expanded_url }));
}

export function normalizeUser(result) {
  if (!result) return null;
  if (result.__typename === 'UserUnavailable') {
    return { unavailable: true, reason: result.reason || result.message || 'Unavailable' };
  }
  if (result.__typename && result.__typename !== 'User') return null;
  const legacy = result.legacy || {};
  const core = result.core || {};
  const bio = result.profile_bio || {};
  const avatar = result.avatar?.image_url || legacy.profile_image_url_https;
  const banner = result.banner?.image_url || legacy.profile_banner_url;
  const descriptionUrls = bio.entities?.description?.urls || legacy.entities?.description?.urls || [];
  const site = (bio.entities?.url?.urls || legacy.entities?.url?.urls || [])[0];
  const birth = result.legacy_extended_profile?.birthdate;
  const label = result.affiliates_highlighted_label?.label;
  const pinned = result.pinned_items?.tweet_ids_str || legacy.pinned_tweet_ids_str || [];

  const description = bio.description ?? legacy.description ?? '';
  // t.co links in bios carry their display text as entities
  const ents = bioEntities(descriptionUrls);

  return {
    id: result.rest_id,
    screenName: core.screen_name ?? legacy.screen_name,
    name: unescapeHtml(core.name ?? legacy.name ?? ''),
    createdAt: toIso(core.created_at ?? legacy.created_at),
    avatar: avatarUrl(avatar, '400x400'),
    avatarOriginal: avatarUrl(avatar, 'original'),
    avatarShape: String(result.profile_image_shape || legacy.profile_image_shape || 'Circle').toLowerCase(),
    banner: banner ? `${banner.replace(/\/\d+x\d+$/, '')}/1500x500` : null,
    bio: unescapeHtml(description),
    bioEntities: ents,
    location: unescapeHtml(result.location?.location ?? legacy.location ?? '') || null,
    website: site ? { url: site.expanded_url || site.url, display: site.display_url || site.expanded_url } : null,
    birthdate: birth && (birth.month || birth.year)
      ? { day: birth.day ?? null, month: birth.month ?? null, year: birth.year_visibility === 'Self' ? null : birth.year ?? null }
      : null,
    followers: int(result.relationship_counts?.followers ?? legacy.followers_count),
    following: int(result.relationship_counts?.following ?? legacy.friends_count),
    posts: int(result.tweet_counts?.tweets ?? legacy.statuses_count),
    mediaCount: int(result.tweet_counts?.media_tweets ?? legacy.media_count),
    likes: int(result.action_counts?.favorites_count ?? legacy.favourites_count),
    verified: verifiedType(result, legacy),
    protected: Boolean(result.privacy?.protected ?? legacy.protected),
    pinnedPostIds: Array.isArray(pinned) ? pinned : [],
    affiliation: label?.description
      ? { name: label.description, badge: label.badge?.url || null, url: label.url?.url || null }
      : null,
    category: result.professional?.category?.[0]?.name || null,
    parody: result.parody_commentary_fan_label && result.parody_commentary_fan_label !== 'None'
      ? result.parody_commentary_fan_label
      : null,
    highlights: int(result.highlights_info?.highlighted_tweets),
    followsYou: Boolean(result.relationship_perspectives?.followed_by ?? legacy.followed_by),
  };
}

function compactUser(u) {
  if (!u || u.unavailable) return u;
  const { id, screenName, name, avatar, avatarShape, verified, protected: locked, affiliation } = u;
  return { id, screenName, name, avatar, avatarShape, verified, protected: locked, affiliation };
}

// ---------------------------------------------------------------- text

// X counts entity offsets in code points of the *escaped* text ("&amp;" is
// five characters), so the text is unescaped one segment at a time and
// every offset is remapped onto the unescaped result.
function buildText(raw, entitySet, range, richtext) {
  const chars = Array.from(String(raw ?? ''));
  const [from, to] = Array.isArray(range) ? range : [0, chars.length];
  const pending = [];
  const push = (type, idx, data) => {
    if (!Array.isArray(idx)) return;
    const [a, b] = idx;
    if (a < from || b > to || b <= a) return;
    pending.push({ type, a, b, data });
  };
  for (const u of entitySet?.urls || []) push('url', u.indices, { url: u.expanded_url || u.url, display: u.display_url || u.expanded_url });
  for (const m of entitySet?.user_mentions || []) push('mention', m.indices, { screenName: m.screen_name });
  for (const h of entitySet?.hashtags || []) push('hashtag', h.indices, { tag: h.text });
  for (const s of entitySet?.symbols || []) push('cashtag', s.indices, { tag: s.text });
  for (const r of richtext || []) {
    const styles = (r.richtext_types || []).map((t) => t.toLowerCase()).filter((t) => t === 'bold' || t === 'italic');
    if (styles.length) push('style', [r.from_index, r.to_index], { styles });
  }

  const cuts = [...new Set([from, to, ...pending.flatMap((p) => [p.a, p.b])])].sort((x, y) => x - y);
  const map = new Map();
  let text = '';
  let length = 0;
  for (let i = 0; i < cuts.length; i++) {
    map.set(cuts[i], length);
    if (i === cuts.length - 1) break;
    const piece = unescapeHtml(chars.slice(cuts[i], cuts[i + 1]).join(''));
    text += piece;
    length += Array.from(piece).length;
  }
  const entities = pending
    .map((p) => ({ type: p.type, start: map.get(p.a), end: map.get(p.b), ...p.data }))
    .sort((x, y) => x.start - y.start || (x.type === 'style') - (y.type === 'style'));

  // Mentions that X strips from the front of replies ("Replying to …")
  const hidden = (entitySet?.user_mentions || [])
    .filter((m) => Array.isArray(m.indices) && m.indices[1] <= from)
    .map((m) => m.screen_name);
  return { text, entities, hiddenMentions: hidden };
}

// ---------------------------------------------------------------- cards

function bindings(card) {
  const out = {};
  for (const { key, value } of card?.legacy?.binding_values || card?.binding_values || []) {
    if (!value) continue;
    out[key] = value.string_value ?? value.image_value ?? value.boolean_value ?? value.user_value ?? value.scribe_key ?? value;
  }
  return out;
}

function imageOf(v) {
  if (!v) return null;
  if (typeof v === 'string') return /^https:\/\//.test(v) ? { url: v } : null;
  return v.url ? { url: v.url, width: v.width, height: v.height } : null;
}

function normalizeCard(card, urlEntities = []) {
  const legacy = card?.legacy;
  if (!legacy) return { card: null, poll: null, media: [] };
  const name = legacy.name || '';
  const b = bindings(card);

  if (/broadcast$/.test(name)) {
    const state = String(b.broadcast_state || '').toUpperCase();
    return {
      poll: null,
      media: [],
      card: {
        kind: 'large',
        title: b.broadcast_title || null,
        description: null,
        domain: 'x.com',
        url: b.broadcast_url || null,
        image: imageOf(b.broadcast_thumbnail_large || b.broadcast_thumbnail || b.broadcast_thumbnail_original),
        label: state === 'RUNNING' ? 'LIVE' : state === 'ENDED' ? 'Replay' : null,
      },
    };
  }

  if (/^poll\dchoice/.test(name)) {
    const choices = [];
    for (let i = 1; i <= 4; i++) {
      if (b[`choice${i}_label`] == null) continue;
      choices.push({ label: b[`choice${i}_label`], votes: int(b[`choice${i}_count`]) || 0 });
    }
    return {
      card: null,
      media: [],
      poll: { choices, ends: b.end_datetime_utc || null, final: b.counts_are_final === true || b.counts_are_final === 'true' },
    };
  }

  if (name.endsWith('unified_card') && b.unified_card) {
    try {
      const uc = JSON.parse(b.unified_card);
      const media = Object.values(uc.media_entities || {}).map(normalizeMedia).filter(Boolean);
      const details = Object.values(uc.component_objects || {}).find((c) => c.type === 'details')?.data;
      const dest = Object.values(uc.destination_objects || {})[0]?.data;
      return {
        media,
        poll: null,
        card: details
          ? {
              kind: 'summary',
              title: details.title?.content || null,
              description: details.subtitle?.content || null,
              url: dest?.url_data?.url || null,
              domain: dest?.url_data?.vanity || null,
              image: null,
            }
          : null,
      };
    } catch {
      return { card: null, poll: null, media: [] };
    }
  }

  const image = imageOf(
    b.photo_image_full_size_large || b.summary_photo_image_large || b.thumbnail_image_large ||
    b.player_image_large || b.thumbnail_image || b.player_image || null,
  );
  // cards point at t.co; the post's url entities know where that goes
  const short = b.card_url || legacy.url || null;
  const entity = urlEntities.find((u) => u.url === short);
  const url = entity?.expanded_url || short;
  const title = b.title || null;
  if (!title && !image) return { card: null, poll: null, media: [] };
  let domain = b.vanity_url || b.domain || null;
  if (!domain && entity?.expanded_url) {
    try {
      domain = new URL(entity.expanded_url).hostname.replace(/^www\./, '');
    } catch {}
  }
  return {
    poll: null,
    media: [],
    card: {
      kind: name.includes('large_image') || name === 'player' ? 'large' : 'summary',
      title,
      description: b.description || null,
      domain,
      url,
      image,
    },
  };
}

// ---------------------------------------------------------------- posts

export function unwrapTweet(result) {
  if (!result) return null;
  if (result.__typename === 'TweetWithVisibilityResults') return result.tweet;
  return result;
}

const UNAVAILABLE = {
  Protected: 'You’re unable to view this post because this account owner limits who can view their posts.',
  Suspended: 'This post is from a suspended account.',
  NsfwLoggedOut: 'This post may contain sensitive content. Add an X session to view it.',
  NsfwViewerIsUnderage: 'This post is age restricted.',
  Deleted: 'This post was deleted by the post author.',
};

export function normalizeTweet(raw, depth = 0) {
  const t = unwrapTweet(raw);
  if (!t) return null;
  if (t.__typename === 'TweetTombstone') {
    return { tombstone: true, message: t.tombstone?.text?.text || 'This post is unavailable.' };
  }
  if (t.__typename === 'TweetUnavailable') {
    return { tombstone: true, reason: t.reason || null, message: UNAVAILABLE[t.reason] || 'This post is unavailable.' };
  }
  const lg = t.legacy;
  if (!lg) return null;

  const author = normalizeUser(t.core?.user_results?.result);

  const retweeted = lg.retweeted_status_result?.result;
  if (retweeted && depth === 0) {
    const inner = normalizeTweet(retweeted, depth);
    if (inner && !inner.tombstone) return { ...inner, repostedBy: compactUser(author), repostId: t.rest_id };
  }

  const note = t.note_tweet?.note_tweet_results?.result;
  const body = note
    ? buildText(note.text, note.entity_set, null, note.richtext?.richtext_tags)
    : buildText(lg.full_text, lg.entities, lg.display_text_range, null);

  const card = normalizeCard(t.card, lg.entities?.urls || []);
  const media = (lg.extended_entities?.media || lg.entities?.media || []).map(normalizeMedia).filter(Boolean);
  const quoteRaw = t.quoted_status_result?.result;
  let quote = null;
  if (quoteRaw) quote = depth < 1 ? normalizeTweet(quoteRaw, depth + 1) : { id: lg.quoted_status_id_str, nested: true };
  else if (lg.quoted_status_id_str) quote = { tombstone: true, id: lg.quoted_status_id_str, message: 'This post is unavailable.' };

  const pivot = t.birdwatch_pivot;
  const views = int(t.views?.count);
  const edits = t.edit_control?.edit_tweet_ids || t.edit_control?.edit_control_initial?.edit_tweet_ids || [];
  const source = t.source ? unescapeHtml(String(t.source).replace(/<[^>]+>/g, '')) : null;

  return {
    id: t.rest_id,
    url: `https://x.com/${author?.screenName || 'i'}/status/${t.rest_id}`,
    author: compactUser(author),
    createdAt: toIso(lg.created_at),
    text: body.text,
    entities: body.entities,
    lang: lg.lang || null,
    long: Boolean(note),
    replyTo: lg.in_reply_to_status_id_str
      ? { id: lg.in_reply_to_status_id_str, screenName: lg.in_reply_to_screen_name || null, mentions: body.hiddenMentions }
      : null,
    conversationId: lg.conversation_id_str || null,
    stats: {
      replies: int(lg.reply_count) ?? 0,
      reposts: int(lg.retweet_count) ?? 0,
      quotes: int(lg.quote_count) ?? 0,
      likes: int(lg.favorite_count) ?? 0,
      bookmarks: int(lg.bookmark_count) ?? 0,
      views,
    },
    media: media.length ? media : card.media,
    card: card.card,
    poll: card.poll,
    quote,
    note: pivot?.subtitle?.text
      ? { title: pivot.title || pivot.shorttitle || 'Readers added context', text: pivot.subtitle.text, url: pivot.destinationUrl || null }
      : null,
    sensitive: Boolean(lg.possibly_sensitive),
    edited: edits.length > 1 && edits[edits.length - 1] === t.rest_id,
    source,
  };
}

// ---------------------------------------------------------------- timelines

function tweetFromItem(itemContent) {
  if (!itemContent || itemContent.__typename !== 'TimelineTweet') return null;
  if (itemContent.promotedMetadata) return null;
  return normalizeTweet(itemContent.tweet_results?.result);
}

function cursorOf(content) {
  if (!content) return null;
  if (content.__typename === 'TimelineTimelineCursor' || content.cursorType) return content;
  if (content.itemContent?.__typename === 'TimelineTimelineCursor') return content.itemContent;
  return null;
}

// Walks timeline instructions into { entries, cursor, pinned }.
// Each entry is { kind: 'post', post } or { kind: 'thread', posts }.
export function parseTimeline(instructions = []) {
  const entries = [];
  let cursor = null;
  let pinned = null;

  const take = (entry) => {
    const id = entry.entryId || '';
    const content = entry.content || entry.item || {};
    const cur = cursorOf(content);
    if (cur) {
      if (cur.cursorType === 'Bottom' || cur.cursorType === 'ShowMoreThreads' || cur.cursorType === 'ShowMore') cursor = cur.value;
      return;
    }
    if (id.startsWith('promoted') || id.includes('who-to-follow') || id.includes('promoted-tweet')) return;
    if (content.items) {
      const posts = content.items.map((i) => tweetFromItem(i.item?.itemContent)).filter((p) => p && !p.tombstone);
      if (!posts.length) return;
      if (id.includes('grid')) for (const post of posts) entries.push({ kind: 'post', post });
      else entries.push({ kind: 'thread', posts });
      return;
    }
    const post = tweetFromItem(content.itemContent);
    if (post) entries.push({ kind: 'post', post });
  };

  for (const ins of instructions) {
    if (ins.type === 'TimelineAddEntries') ins.entries?.forEach(take);
    else if (ins.type === 'TimelineAddToModule') {
      for (const mi of ins.moduleItems || []) {
        const post = tweetFromItem(mi.item?.itemContent);
        if (post) entries.push({ kind: 'post', post });
      }
    } else if (ins.type === 'TimelinePinEntry' && ins.entry) {
      const post = tweetFromItem(ins.entry.content?.itemContent);
      if (post) pinned = post;
    } else if (ins.type === 'TimelineReplaceEntry' && ins.entry) {
      const cur = cursorOf(ins.entry.content);
      if (cur?.cursorType === 'Bottom') cursor = cur.value;
    }
  }
  return { entries, cursor, pinned };
}

export function findInstructions(data) {
  const stack = [data];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node.instructions)) return node.instructions;
    for (const v of Object.values(node)) if (v && typeof v === 'object') stack.push(v);
  }
  return [];
}

// TweetDetail: ancestors above the focal post, then reply threads below it.
export function parseConversation(instructions, focalId) {
  const ancestors = [];
  const replies = [];
  let focal = null;
  let cursor = null;

  for (const ins of instructions) {
    if (ins.type !== 'TimelineAddEntries' && ins.type !== 'TimelineAddToModule') continue;
    const list = ins.entries || (ins.moduleItems || []).map((mi) => ({ entryId: mi.entryId, content: { itemContent: mi.item?.itemContent } }));
    for (const entry of list) {
      const content = entry.content || {};
      const cur = cursorOf(content);
      if (cur) {
        if (cur.cursorType === 'Bottom' || cur.cursorType === 'ShowMoreThreads' || cur.cursorType === 'ShowMoreThreadsPrompt') cursor = cur.value;
        continue;
      }
      if (content.items) {
        const posts = content.items.map((i) => tweetFromItem(i.item?.itemContent)).filter((p) => p && !p.tombstone);
        if (posts.length) replies.push(posts);
        continue;
      }
      const post = tweetFromItem(content.itemContent);
      if (!post) continue;
      if (post.id === focalId || post.repostId === focalId) focal = post;
      else if (!focal) ancestors.push(post);
      else replies.push([post]);
    }
  }
  return { focal, ancestors, replies, cursor };
}
