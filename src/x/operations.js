// GraphQL operation registry. X rotates query ids and feature switches every
// few weeks; the defaults below were read from the web client on 2026-10-15
// and are refreshed from the live bundle whenever a session is available.

import fs from 'node:fs';
import path from 'node:path';

const TIMELINE = [
  'rweb_video_screen_enabled', 'rweb_cashtags_enabled', 'profile_label_improvements_pcf_label_in_post_enabled',
  'responsive_web_profile_redirect_enabled', 'rweb_tipjar_consumption_enabled', 'verified_phone_label_enabled',
  'creator_subscriptions_tweet_preview_api_enabled', 'responsive_web_graphql_timeline_navigation_enabled',
  'premium_content_api_read_enabled', 'communities_web_enable_tweet_community_results_fetch',
  'c9s_tweet_anatomy_moderator_badge_enabled', 'responsive_web_grok_analyze_button_fetch_trends_enabled',
  'responsive_web_grok_analyze_post_followups_enabled', 'rweb_cashtags_composer_attachment_enabled',
  'responsive_web_jetfuel_frame', 'rweb_sports_post_context_enabled', 'responsive_web_grok_share_attachment_enabled',
  'responsive_web_grok_annotations_enabled', 'articles_preview_enabled', 'responsive_web_edit_tweet_api_enabled',
  'rweb_conversational_replies_downvote_enabled', 'graphql_is_translatable_rweb_tweet_is_translatable_enabled',
  'view_counts_everywhere_api_enabled', 'longform_notetweets_consumption_enabled',
  'responsive_web_twitter_article_tweet_consumption_enabled', 'content_disclosure_indicator_enabled',
  'content_disclosure_ai_generated_indicator_enabled', 'responsive_web_grok_show_grok_translated_post',
  'responsive_web_grok_analysis_button_from_backend', 'post_ctas_fetch_enabled',
  'freedom_of_speech_not_reach_fetch_enabled', 'standardized_nudges_misinfo',
  'tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled',
  'longform_notetweets_rich_text_read_enabled', 'longform_notetweets_inline_media_enabled',
  'responsive_web_nested_quote_preview_enabled', 'responsive_web_grok_image_annotation_enabled',
  'responsive_web_grok_imagine_annotation_enabled', 'responsive_web_grok_community_note_auto_translation_is_enabled',
  'responsive_web_enhance_cards_enabled',
];
const TWEET = TIMELINE.filter((f) => f !== 'rweb_video_screen_enabled' && f !== 'responsive_web_enhance_cards_enabled');
const USER_BY_ID = [
  'hidden_profile_subscriptions_enabled', 'profile_label_improvements_pcf_label_in_post_enabled',
  'responsive_web_profile_redirect_enabled', 'rweb_tipjar_consumption_enabled', 'verified_phone_label_enabled',
  'highlights_tweets_tab_ui_enabled', 'responsive_web_twitter_article_notes_tab_enabled',
  'subscriptions_feature_can_gift_premium', 'creator_subscriptions_tweet_preview_api_enabled',
  'responsive_web_graphql_timeline_navigation_enabled',
];
const USER = [
  ...USER_BY_ID.slice(0, 5),
  'subscriptions_verification_info_is_identity_verified_enabled',
  'subscriptions_verification_info_verified_since_enabled',
  ...USER_BY_ID.slice(5),
];
const VIEWER = [
  'subscriptions_upsells_api_enabled', 'profile_label_improvements_pcf_label_in_post_enabled',
  'responsive_web_profile_redirect_enabled', 'rweb_tipjar_consumption_enabled', 'verified_phone_label_enabled',
  'creator_subscriptions_tweet_preview_api_enabled', 'responsive_web_graphql_timeline_navigation_enabled',
];

const TWEET_TOGGLES = ['withArticleRichContentState', 'withArticlePlainText', 'withGrokAnalyze', 'withDisallowedReplyControls', 'withAuxiliaryUserLabels'];
const USER_TOGGLES = ['withPayments', 'withAuxiliaryUserLabels'];

const DEFAULTS = {
  TweetResultByRestId: ['xZfFqfOmKQu_OXekGI59mg', TWEET, TWEET_TOGGLES],
  TweetResultsByRestIds: ['aiX7QIJ4jp1QR8wT32vkHQ', TWEET, TWEET_TOGGLES],
  TweetDetail: ['3BlMtudy4N-d78ch7zTLZQ', TIMELINE, TWEET_TOGGLES],
  UserByScreenName: ['AMIBMjtxEEATh4z8V9GtRg', USER, USER_TOGGLES],
  UserByRestId: ['mxaYWwt52eAb6OAzYHMVzg', USER_BY_ID, USER_TOGGLES],
  Viewer: ['TpQxQtWMTMnIAMPlMGMqNw', VIEWER, ['isDelegate', ...USER_TOGGLES]],
  UserMedia: ['QWOimofaocjeRda7Tm5pNA', TIMELINE, TWEET_TOGGLES],
  UserPhotoTimeline: ['sa-ZQ0jW0FT_VnNKT1PtYg', TIMELINE, TWEET_TOGGLES],
  UserVideoTimeline: ['oAFGPinlLUFMoa3u70mnAw', TIMELINE, TWEET_TOGGLES],
  UserTweets: ['7_KBXBpG0zBPRN6UCIV0-w', TIMELINE, TWEET_TOGGLES],
  UserTweetsAndReplies: ['bnsYxFljT6y98rFwiGr3fw', TIMELINE, TWEET_TOGGLES],
  UserOriginalsTimeline: ['QLGv_wL7wziqsHhU0K100w', TIMELINE, TWEET_TOGGLES],
  UserRepliesTimeline: ['X9Te-FyiGcoV2qNrnx9w3w', TIMELINE, TWEET_TOGGLES],
  UserRepostsTimeline: ['jVw4ob-dDfVzoaz2G6NpVA', TIMELINE, TWEET_TOGGLES],
  UserHighlightsTweets: ['Ducf_uu7enyuuE2kjOwFcw', TIMELINE, TWEET_TOGGLES],
  Likes: ['mu4us66Q6RRNOywVQhGtRg', TIMELINE, TWEET_TOGGLES],
};

// Switches the web client sends as false; everything else in the lists is on.
const OFF = new Set([
  'longform_notetweets_inline_media_enabled', 'post_ctas_fetch_enabled', 'premium_content_api_read_enabled',
  'responsive_web_enhance_cards_enabled', 'responsive_web_grok_analyze_button_fetch_trends_enabled',
  'rweb_tipjar_consumption_enabled', 'rweb_video_screen_enabled', 'subscriptions_feature_can_gift_premium',
  'subscriptions_upsells_api_enabled', 'verified_phone_label_enabled', 'rweb_conversational_replies_downvote_enabled',
]);

const ON_TOGGLES = new Set(['withArticleRichContentState', 'withAuxiliaryUserLabels']);

const REFRESH_EVERY = 12 * 60 * 60 * 1000;

export class Operations {
  constructor({ dataDir, log = () => {} }) {
    this.file = path.join(dataDir, 'operations.json');
    this.dataDir = dataDir;
    this.log = log;
    this.ops = Object.fromEntries(
      Object.entries(DEFAULTS).map(([name, [id, features, toggles]]) => [name, { id, features, toggles }]),
    );
    this.values = {};
    this.refreshedAt = 0;
    this.#loadCache();
  }

  #loadCache() {
    try {
      const cached = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const [name, op] of Object.entries(cached.ops || {})) if (this.ops[name]) this.ops[name] = op;
      this.values = cached.values || {};
      this.refreshedAt = cached.refreshedAt || 0;
    } catch {}
  }

  get stale() {
    return Date.now() - this.refreshedAt > REFRESH_EVERY;
  }

  request(name) {
    const op = this.ops[name];
    if (!op) throw new Error(`Unknown operation ${name}`);
    const features = {};
    for (const f of op.features) features[f] = this.values[f] ?? !OFF.has(f);
    const fieldToggles = {};
    for (const t of op.toggles) fieldToggles[t] = ON_TOGGLES.has(t);
    return { id: op.id, features, fieldToggles };
  }

  // Reads query ids from the web client bundle and switch values from the
  // page's initial state. Needs a logged-in page: the logged-out shell no
  // longer ships the GraphQL manifest.
  async refresh(fetchText) {
    const html = await fetchText('https://x.com/home');
    const mainUrl = /https:\/\/abs\.twimg\.com\/responsive-web\/client-web[^"']*\/main\.[a-z0-9]+\.js/.exec(html)?.[0];
    if (!mainUrl) throw new Error('web client bundle not referenced (is the session still valid?)');
    const js = await fetchText(mainUrl);
    const re = /queryId:"([^"]+)",operationName:"([^"]+)",operationType:"[^"]+",metadata:\{featureSwitches:\[([^\]]*)\],fieldToggles:\[([^\]]*)\]/g;
    const names = (list) => [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    let found = 0;
    for (const m of js.matchAll(re)) {
      if (!this.ops[m[2]]) continue;
      this.ops[m[2]] = { id: m[1], features: names(m[3]), toggles: names(m[4]) };
      found++;
    }
    if (!found) throw new Error('no operations found in the web client bundle');

    const state = /window\.__INITIAL_STATE__=(\{.*?\});window\.__META_DATA__/s.exec(html);
    if (state) {
      try {
        const switches = JSON.parse(state[1]).featureSwitch || {};
        const used = new Set(Object.values(this.ops).flatMap((op) => op.features));
        const values = {};
        for (const src of [switches.defaultConfig, switches.user?.config]) {
          for (const [k, v] of Object.entries(src || {})) {
            if (used.has(k) && typeof v?.value === 'boolean') values[k] = v.value;
          }
        }
        this.values = values;
      } catch {}
    }

    this.refreshedAt = Date.now();
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify({ refreshedAt: this.refreshedAt, ops: this.ops, values: this.values }) + '\n');
    this.log(`operations: refreshed ${found} query ids from the web client`);
    return found;
  }
}
