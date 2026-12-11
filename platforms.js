// Every platform the dashboard knows. {h} is the account's handle, {id} its YouTube channel ID.
// Any link left out simply doesn't show.
const meta = {
  upload: 'https://business.facebook.com/latest/composer',
  stats: 'https://business.facebook.com/latest/insights',
  inbox: 'https://business.facebook.com/latest/inbox',
};

export const PLATFORMS = {
  youtube: {
    name: 'YouTube', followers: 'subscribers',
    profile: 'https://www.youtube.com/@{h}',
    upload: 'https://studio.youtube.com/channel/{id}/videos/upload',
    stats: 'https://studio.youtube.com/channel/{id}/analytics',
    inbox: 'https://studio.youtube.com/channel/{id}/comments',
  },
  facebook: { name: 'Facebook', profile: 'https://www.facebook.com/{h}', ...meta },
  instagram: { name: 'Instagram', profile: 'https://www.instagram.com/{h}/', ...meta },
  tiktok: {
    name: 'TikTok', profile: 'https://www.tiktok.com/@{h}',
    upload: 'https://www.tiktok.com/tiktokstudio/upload',
    stats: 'https://www.tiktok.com/tiktokstudio/analytics',
    inbox: 'https://www.tiktok.com/tiktokstudio/comment',
  },
  x: {
    name: 'X', profile: 'https://x.com/{h}', upload: 'https://x.com/compose/post',
    stats: 'https://x.com/i/account_analytics', inbox: 'https://x.com/notifications',
  },
  threads: {
    name: 'Threads', profile: 'https://www.threads.com/@{h}', upload: 'https://www.threads.com/intent/post',
    stats: 'https://www.threads.com/insights', inbox: 'https://www.threads.com/activity',
  },
  linkedin: { name: 'LinkedIn', profile: 'https://www.linkedin.com/company/{h}/', inbox: 'https://www.linkedin.com/notifications/' },
  pinterest: { name: 'Pinterest', profile: 'https://www.pinterest.com/{h}/', upload: 'https://www.pinterest.com/pin-builder/', stats: 'https://analytics.pinterest.com/' },
  reddit: { name: 'Reddit', profile: 'https://www.reddit.com/user/{h}/', upload: 'https://www.reddit.com/submit', inbox: 'https://www.reddit.com/notifications' },
  snapchat: { name: 'Snapchat', profile: 'https://www.snapchat.com/add/{h}', upload: 'https://my.snapchat.com/' },
  bluesky: { name: 'Bluesky', profile: 'https://bsky.app/profile/{h}', inbox: 'https://bsky.app/notifications' },
  whatsapp: { name: 'WhatsApp', profile: 'https://whatsapp.com/channel/{h}' },
  telegram: { name: 'Telegram', profile: 'https://t.me/{h}' },
  discord: { name: 'Discord', profile: 'https://discord.gg/{h}' },
  twitch: { name: 'Twitch', profile: 'https://www.twitch.tv/{h}', stats: 'https://dashboard.twitch.tv/' },
  rumble: { name: 'Rumble', profile: 'https://rumble.com/c/{h}' },
  spotify: { name: 'Spotify', profile: 'https://open.spotify.com/show/{h}', stats: 'https://creators.spotify.com/' },
};

export const LINKS = [['profile', 'View'], ['upload', 'Upload'], ['stats', 'Stats'], ['inbox', 'Comments']];

export function link(account, kind) {
  const pattern = PLATFORMS[account.platform]?.[kind];
  if (!pattern || (pattern.includes('{id}') && !account.channelId)) return null;
  return pattern.replace('{h}', encodeURIComponent(account.handle)).replace('{id}', encodeURIComponent(account.channelId || ''));
}
