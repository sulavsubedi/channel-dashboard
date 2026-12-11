import { PLATFORMS, LINKS, link } from './platforms.js';

// ---------------------------------------------------------------- small helpers

const $ = (selector) => document.querySelector(selector);

// Builds an element. Text always goes in as plain text, never as HTML.
function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'data') Object.assign(el.dataset, value);
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) if (child != null && child !== false) el.append(child);
  return el;
}

function svg(markup) {
  const box = document.createElement('template');
  box.innerHTML = markup; // only ever called with fixed drawings from this file
  return box.content.firstElementChild;
}

const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const ICONS = {
  live: TICK,
  fix: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v10M12 19v.5"/></svg>',
  missing: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/></svg>',
};
const STATES = { live: 'Working', fix: 'Needs fixing', missing: 'Not set up' };

const today = () => new Date().toLocaleDateString('en-CA'); // yyyy-mm-dd, local time
const day = (iso) => new Date(iso + 'T12:00:00');
const niceDate = (iso, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => day(iso).toLocaleDateString('en-AU', opts);
const num = (n) => n.toLocaleString('en-AU');
const plural = (n, word) => `${num(n)} ${word}${n === 1 ? '' : 's'}`;

function dueText(iso) {
  const days = Math.round((day(iso) - day(today())) / 864e5);
  if (days < 0) return `Was due ${niceDate(iso)}`;
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  return `Due ${niceDate(iso)}`;
}
const isSoon = (iso) => day(iso) - day(today()) <= 2 * 864e5;

let toastTimer;
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 3500);
}

// ---------------------------------------------------------------- data

let state;
let editable = false; // true on this computer, false on the public web page
let show = localStorage.getItem('show') || 'all';

async function load() {
  try {
    const response = await fetch('api/state', { cache: 'no-store' });
    if (!response.ok) throw new Error();
    state = await response.json();
    editable = true;
  } catch {
    const read = async (name) => (await fetch(`data/${name}.json`, { cache: 'no-store' })).json();
    state = { config: await read('config'), stats: await read('stats'), board: {} };
    editable = false;
  }
  state.stats.snapshots ||= [];
  for (const [key, empty] of [['videos', []], ['tasks', []], ['posted', {}], ['deadlines', {}], ['accounts', {}], ['planned', []]]) state.board[key] ||= empty;
  // Status, notes and accounts not set up yet are private, so they live in board.json, which never goes online.
  state.config.accounts.push(...state.board.planned);
  for (const a of state.config.accounts) Object.assign(a, { state: 'live', note: '' }, state.board.accounts[a.id]);
  if (show !== 'all' && !state.config.brands.some((b) => b.id === show)) show = 'all';
}

async function post(path, body) {
  const response = await fetch('api/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Dashboard': '1' },
    body: JSON.stringify(body || {}),
  });
  if (!response.ok) throw new Error(response.status);
  return response.json();
}

function publicConfig() {
  const accounts = state.config.accounts.filter((a) => a.state !== 'missing').map(({ state: _, note: __, ...keep }) => keep);
  return { ...state.config, accounts };
}

function privateBoard() {
  const all = state.config.accounts;
  return {
    ...state.board,
    accounts: Object.fromEntries(all.map((a) => [a.id, { state: a.state, note: a.note }])),
    planned: all.filter((a) => a.state === 'missing').map(({ state: _, note: __, ...keep }) => keep),
  };
}

async function save(name) {
  render();
  const value = { config: publicConfig, board: privateBoard }[name]?.() || state[name];
  try {
    await post('save', { name, value });
  } catch {
    toast("That didn't save. Open start-dashboard again, then retry.");
  }
}

const brands = () => state.config.brands.filter((b) => show === 'all' || b.id === show);
const inView = (item) => show === 'all' || item.brand === show;
const brandName = (id) => state.config.brands.find((b) => b.id === id)?.name;
const accounts = () => state.config.accounts.filter(inView);
const isPosted = (video, platform) => Boolean(state.board.posted[video.id]?.[platform]);
const points = (id, field) => state.stats.snapshots
  .filter((s) => s.account === id && s[field] != null)
  .sort((a, b) => a.date.localeCompare(b.date))
  .map((s) => ({ date: s.date, value: s[field] }));
const latest = (id, field) => points(id, field).at(-1)?.value;

function setNumber(id, field, value) {
  let row = state.stats.snapshots.find((s) => s.account === id && s.date === today());
  if (!row) state.stats.snapshots.push(row = { date: today(), account: id });
  Object.assign(row, { [field]: value, by: 'you' });
}

// ---------------------------------------------------------------- top of the page

function star(cx, cy, r, tips = 7) {
  const at = (radius, i) => {
    const a = (Math.PI * i) / tips - Math.PI / 2;
    return `${(cx + radius * Math.cos(a)).toFixed(1)},${(cy + radius * Math.sin(a)).toFixed(1)}`;
  };
  return `<polygon points="${Array.from({ length: tips * 2 }, (_, i) => at(i % 2 ? r * 0.46 : r, i)).join(' ')}"/>`;
}
const CROSS = `<svg viewBox="0 0 100 130" aria-hidden="true">${star(50, 14, 12)}${star(18, 56, 12)}${star(84, 46, 12)}${star(50, 112, 13)}${star(64, 72, 7, 5)}</svg>`;

function brandLine(brand) {
  const counts = state.config.accounts.filter((a) => a.brand === brand.id).map((a) => latest(a.id, 'followers')).filter((n) => n != null);
  const bits = [counts.length ? plural(counts.reduce((a, b) => a + b, 0), 'follower') : 'No followers counted yet'];
  const videos = state.board.videos.filter((v) => v.brand === brand.id);
  if (videos.length) {
    const out = videos.filter((v) => Object.keys(state.board.posted[v.id] || {}).length).length;
    bits.push(`${plural(videos.length, 'video')} finished, ${out ? num(out) : 'none'} posted`);
  }
  return bits.join('. ') + '.';
}

function choose(id) {
  show = id;
  localStorage.setItem('show', id);
  render();
}

function masthead() {
  const el = $('#masthead');
  el.dataset.show = show;
  el.replaceChildren(...state.config.brands.map((b) => h('button', {
    class: `livery ${b.id}`, type: 'button', 'aria-pressed': String(show === b.id), data: { key: 'brand-' + b.id },
    onclick: () => choose(show === b.id ? 'all' : b.id),
  },
  b.id === 'straya' && svg(CROSS),
  h('img', { src: b.badge, alt: '' }),
  h('span', { class: 'livery-text' },
    h('span', { class: 'livery-name' }, b.name),
    h('span', { class: 'livery-line' }, brandLine(b))))));
}

function strip() {
  const checked = state.stats.checked && new Date(state.stats.checked).toLocaleString('en-AU', { weekday: 'long', hour: 'numeric', minute: '2-digit' });
  $('#strip').replaceChildren(
    show === 'all'
      ? h('span', {}, 'Showing both channels. Choose one above to see it alone.')
      : h('span', {}, `Showing ${brandName(show)} only. `, h('button', { class: 'textlink', type: 'button', onclick: () => choose('all') }, 'Show both')),
    h('span', { class: 'strip-right' },
      checked && h('span', { class: 'quiet' }, `Numbers checked ${checked}`),
      editable && h('button', { class: 'button', type: 'button', data: { key: 'check' }, onclick: checkNumbers }, 'Check numbers'),
      editable && state.canPublish && h('button', { class: 'button', type: 'button', data: { key: 'publish' }, onclick: updatePage }, 'Update web page')),
  );
}

async function checkNumbers(event) {
  const button = event.currentTarget;
  button.disabled = true;
  button.textContent = 'Checking…';
  try {
    const result = await post('refresh');
    await load();
    render();
    toast(result.notes.length ? result.notes.join(' ') : `Checked. ${plural(result.updated, 'account')} updated automatically.`);
  } catch {
    render();
    toast("Couldn't check. Open start-dashboard again, then retry.");
  }
}

async function updatePage(event) {
  const button = event.currentTarget;
  button.disabled = true;
  button.textContent = 'Updating…';
  try {
    const { sent } = await post('publish');
    await load();
    render();
    toast(sent ? 'Sent. Your web page updates in a minute or two.' : 'Your web page is already up to date.');
  } catch {
    render();
    toast("Couldn't reach GitHub. Check your internet, then try again.");
  }
}

// ---------------------------------------------------------------- do next

function nextSection() {
  const all = state.board.tasks.filter(inView);
  const open = all.filter((t) => !t.done).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
  const done = all.filter((t) => t.done);

  const row = (t) => h('li', { class: t.done && 'done' },
    h('input', { type: 'checkbox', id: 'task-' + t.id, checked: Boolean(t.done), data: { key: 'task-' + t.id }, onchange: () => { t.done = !t.done && today(); save('board'); } }),
    h('div', {},
      h('label', { class: 'task-text', for: 'task-' + t.id }, t.text),
      t.why && !t.done && h('p', { class: 'task-why' }, t.why),
      show === 'all' && h('span', { class: `tag of-${t.brand}` }, brandName(t.brand))),
    t.due && !t.done && h('span', { class: 'due' + (isSoon(t.due) ? ' soon' : '') }, dueText(t.due)));

  const add = h('form', { class: 'add', onsubmit: (event) => {
    event.preventDefault();
    const form = new FormData(event.target);
    const text = form.get('text').trim();
    if (!text) return;
    state.board.tasks.push({ id: 't' + Date.now(), brand: form.get('brand') || show, text, due: form.get('due') || undefined });
    save('board');
  } },
  h('input', { type: 'text', name: 'text', placeholder: 'Add something to do', 'aria-label': 'Something to do', required: true }),
  h('select', { name: 'brand', 'aria-label': 'Channel' }, brands().map((b) => h('option', { value: b.id }, b.name))),
  h('input', { type: 'date', name: 'due', 'aria-label': 'Due date' }),
  h('button', { class: 'button', type: 'submit' }, 'Add'));

  return h('section', {},
    h('div', { class: 'head' }, h('h2', {}, 'Do next')),
    open.length ? h('ul', { class: 'tasks' }, open.map(row)) : h('p', { class: 'quiet' }, 'All done. Add the next thing below.'),
    add,
    done.length > 0 && h('details', {}, h('summary', {}, `Finished (${done.length})`), h('ul', { class: 'tasks' }, done.map(row))));
}

// ---------------------------------------------------------------- getting paid

function paidSection() {
  const list = accounts().filter((a) => a.platform === 'youtube');
  if (!list.length) return null;
  const newRules = today() >= '2027-02-01';
  const hoursGoal = newRules ? 8000 : 4000;

  const meter = (label, value, goal) => h('div', { class: 'meter-row' },
    h('div', { class: 'meter-label' }, h('b', {}, label), h('span', {}, value == null ? `Not entered yet, goal ${num(goal)}` : `${num(value)} of ${num(goal)}`)),
    h('div', { class: 'meter', role: 'meter', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': String(goal), 'aria-valuenow': String(value || 0) },
      h('i', { style: `width:${Math.min(100, (100 * (value || 0)) / goal)}%` })));

  return h('section', {},
    h('div', { class: 'head' }, h('h2', {}, 'Getting paid on YouTube')),
    list.map((a) => h('div', { class: 'goal' },
      h('h3', {}, brandName(a.brand)),
      meter('Subscribers', latest(a.id, 'followers'), 1000),
      meter('Hours watched in the past year', latest(a.id, 'hours'), hoursGoal),
      editable && h('button', { class: 'textlink', type: 'button', style: 'margin-top:.75rem', data: { key: 'paid-' + a.id }, onclick: () => editAccount(a) }, 'Enter numbers'))),
    h('p', { class: 'quiet', style: 'margin-top:1.25rem' },
      newRules ? 'You need both. Views in the Shorts feed don’t count towards hours.' : 'You need both. From 1 February 2027, channels not yet in need 8,000 hours. Views in the Shorts feed don’t count towards hours.'));
}

// ---------------------------------------------------------------- videos

function videosSection() {
  const videos = state.board.videos.filter(inView);
  if (!videos.length) return null;
  const platforms = Object.keys(PLATFORMS).filter((p) => accounts().some((a) => a.platform === p));

  const spot = (video, platform) => {
    const account = state.config.accounts.find((a) => a.brand === video.brand && a.platform === platform);
    const name = PLATFORMS[platform].name;
    if (!account) return h('td', { class: 'spot' });
    if (account.state === 'missing' && !isPosted(video, platform)) return h('td', { class: 'spot' }, h('span', { class: 'off' }, h('span', { class: 'spot-name' }, name), 'Not set up'));
    const on = isPosted(video, platform);
    return h('td', { class: 'spot' },
      h('button', {
        class: 'tick', type: 'button', 'aria-pressed': String(on), 'aria-label': `${video.title}: posted on ${name}`, disabled: !editable,
        data: { key: `tick-${video.id}-${platform}` }, onclick: () => setPosted(video, platform, !on),
      }, h('span', {}, svg(TICK))),
      h('span', { class: 'spot-name' }, name));
  };

  return h('section', {},
    h('div', { class: 'head' }, h('h2', {}, 'Videos and where they’re posted'), h('p', { class: 'quiet' }, 'Tick a circle once it’s up.')),
    h('div', { class: 'sheet videos' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Video'), platforms.map((p) => h('th', { scope: 'col', class: 'spot' }, PLATFORMS[p].name)), h('th', {}, h('span', { class: 'hidden' }, 'Captions')))),
      h('tbody', {}, videos.map((v) => {
        const deadline = state.board.deadlines[v.id];
        const waiting = !Object.keys(state.board.posted[v.id] || {}).length;
        return h('tr', {},
          h('th', { scope: 'row' }, h('div', { class: 'video' },
            v.thumb ? h('img', { src: v.thumb, alt: '' }) : h('span'),
            h('div', {},
              h('span', { class: 'video-title' }, v.title.split(' | ')[0]),
              h('span', { class: 'video-meta' },
                show === 'all' && h('span', { class: `tag of-${v.brand}` }, brandName(v.brand)),
                v.length && h('span', {}, v.length),
                deadline && waiting && h('span', { class: 'due' }, dueText(deadline.date)))))),
          platforms.map((p) => spot(v, p)),
          h('td', {}, h('button', { class: 'button', type: 'button', data: { key: 'kit-' + v.id }, onclick: () => openKit(v) }, 'Post it')));
      })))));
}

function setPosted(video, platform, on, url) {
  const posted = (state.board.posted[video.id] ||= {});
  if (on) posted[platform] = { date: today(), ...posted[platform], ...(url !== undefined && { url }) };
  else delete posted[platform];
  save('board');
}

const CHECKS = {
  ebc: ['I checked the facts are still true today', 'The company’s logo only shows who it’s about, and the description says “not affiliated”', 'Nothing tells people to buy or sell anything', 'The description says the voice is AI', 'Cover and subtitles are ready to upload'],
  straya: ['I searched the news again today', 'Both sides get a fair go', 'Sources are in the description', 'The AI-voice label is on', 'It’s not being boosted as an ad if it’s about politics'],
};

async function copy(text, button) {
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied';
    setTimeout(() => { button.textContent = 'Copy'; }, 1800);
  } catch {
    toast("Your browser blocked copying. Select the text and press Ctrl+C.");
  }
}

function openKit(video) {
  const mine = state.config.accounts.filter((a) => a.brand === video.brand && a.state !== 'missing');
  const deadline = state.board.deadlines[video.id];

  openDialog(false,
    panelTop(video.title.split(' | ')[0]),
    deadline && h('p', {}, h('b', {}, dueText(deadline.date) + '. '), deadline.why),
    h('div', { class: 'panel-actions' },
      h('button', { class: 'button main', type: 'button', onclick: () => post('folder', { id: video.id }).catch(() => toast("Couldn't open the folder.")) }, 'Open video folder'),
      mine.filter((a) => link(a, 'upload')).map((a) => h('a', { class: 'button', href: link(a, 'upload'), target: '_blank', rel: 'noopener', style: 'text-decoration:none' }, `Upload to ${PLATFORMS[a.platform].name}`))),
    h('div', { class: 'panel-columns' },
      h('div', {}, video.kit.length
        ? video.kit.map((section) => h('section', { class: 'kit' },
          h('h3', {}, section.heading),
          section.fields.map((field) => {
            const button = h('button', { class: 'textlink', type: 'button', onclick: () => copy(field.text, button) }, 'Copy');
            return h('div', { class: 'kit-field' },
              h('div', { class: 'kit-label' }, field.label, section.platform && button),
              h('div', { class: 'kit-text', tabindex: '0' }, field.text));
          })))
        : h('p', { class: 'quiet' }, 'No captions written for this one yet. Ask Claude to write them, then press Check numbers.')),
      h('div', {},
        h('h3', {}, 'Before you post'),
        h('ul', { class: 'checks' }, (CHECKS[video.brand] || []).map((text) => h('li', {}, h('label', {}, h('input', { type: 'checkbox' }), text)))),
        h('h3', { style: 'margin-top:1.75rem' }, 'Posted on'),
        h('ul', { class: 'checks' }, mine.map((a) => {
          const saved = state.board.posted[video.id]?.[a.platform];
          const url = h('input', { type: 'url', placeholder: 'Link to the post', 'aria-label': `Link to the ${PLATFORMS[a.platform].name} post`, value: saved?.url || '', style: 'margin-top:.35rem', onchange: () => {
            if (url.value && !/^https?:\/\//.test(url.value)) return toast('Paste the full link, starting with https://');
            box.checked = true;
            setPosted(video, a.platform, true, url.value);
          } });
          const box = h('input', { type: 'checkbox', checked: Boolean(saved), onchange: () => setPosted(video, a.platform, box.checked) });
          return h('li', {}, h('label', {}, box, PLATFORMS[a.platform].name), url);
        })))));
}

// ---------------------------------------------------------------- accounts

function accountsSection() {
  const row = (a) => {
    const followers = latest(a.id, 'followers');
    return h('tr', {},
      h('td', {}, h('b', {}, PLATFORMS[a.platform]?.name || a.platform), h('br'), h('span', { class: 'handle' }, '@' + a.handle)),
      h('td', {}, followers == null ? h('span', { class: 'quiet' }, 'Not counted yet') : [h('span', { class: 'number' }, num(followers)), ' ', (PLATFORMS[a.platform]?.followers || 'followers').slice(0, followers === 1 ? -1 : undefined)]),
      editable && h('td', {}, h('div', { class: `state ${a.state}` }, svg(ICONS[a.state] || ICONS.missing), h('span', {}, STATES[a.state]), a.note && h('small', {}, a.note))),
      h('td', {}, h('div', { class: 'links' },
        a.state !== 'missing' && LINKS.map(([kind, label]) => link(a, kind) && h('a', { href: link(a, kind), target: '_blank', rel: 'noopener', 'aria-label': `${label}: ${PLATFORMS[a.platform].name}, ${brandName(a.brand)}` }, label)),
        editable && h('button', { class: 'textlink', type: 'button', data: { key: 'edit-' + a.id }, onclick: () => editAccount(a) }, 'Edit'))));
  };

  return h('section', {},
    h('div', { class: 'head' }, h('h2', {}, 'All your accounts'),
      editable && h('button', { class: 'button', type: 'button', data: { key: 'add' }, onclick: () => editAccount(null) }, 'Add a platform')),
    h('div', { class: 'sheet accounts' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Account', 'Followers', editable && 'Status', 'Go to'].filter(Boolean).map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, brands().map((b) => [
        h('tr', { class: 'accounts-group' }, h('th', { colSpan: 4, scope: 'colgroup' }, h('span', { class: `tag of-${b.id}`, style: 'font-size:inherit;font-weight:inherit' }, b.name))),
        state.config.accounts.filter((a) => a.brand === b.id).map(row),
      ])))));
}

function editAccount(account) {
  const isNew = !account;
  const field = (label, input, hint) => h('label', {}, label, input, hint && h('small', {}, hint));
  const option = (value, text, chosen) => h('option', { value, selected: value === chosen }, text);
  const number = (name, value) => h('input', { type: 'number', name, min: '0', step: '1', value: value == null ? '' : String(value) });

  const form = h('form', { class: 'form', onsubmit: (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    const handle = data.handle.trim().replace(/^@/, '');
    if (!handle) return;
    let target = account;
    if (isNew) {
      const id = `${data.brand}-${data.platform}`;
      if (state.config.accounts.some((a) => a.id === id)) return toast(`${brandName(data.brand)} already has ${PLATFORMS[data.platform].name}.`);
      state.config.accounts.push(target = { id, brand: data.brand, platform: data.platform });
    }
    Object.assign(target, { handle, state: data.state, note: data.note.trim() });
    if (data.channelId !== undefined) target.channelId = data.channelId.trim();
    for (const name of ['followers', 'hours']) {
      if (data[name] !== undefined && data[name] !== '' && Number(data[name]) !== latest(target.id, name)) setNumber(target.id, name, Number(data[name]));
    }
    $('#dialog').close();
    save('config');
    save('board');
    save('stats');
    toast('Saved');
  } },
  isNew && field('Channel', h('select', { name: 'brand' }, state.config.brands.map((b) => option(b.id, b.name, show)))),
  isNew && field('Platform', h('select', { name: 'platform' }, Object.entries(PLATFORMS).map(([id, p]) => option(id, p.name)))),
  field('Handle', h('input', { type: 'text', name: 'handle', required: true, value: account?.handle || '' }), 'The part after the @'),
  field('Followers', number('followers', account && latest(account.id, 'followers'))),
  account?.platform === 'youtube' && field('Hours watched in the past year', number('hours', latest(account.id, 'hours')), 'In YouTube Studio: Earn'),
  account?.platform === 'youtube' && field('Channel ID', h('input', { type: 'text', name: 'channelId', value: account.channelId || '' }), 'Starts with UC. Only changes if you make a new channel.'),
  field('Status', h('select', { name: 'state' }, Object.entries(STATES).map(([id, text]) => option(id, text, account?.state || 'live')))),
  field('Note', h('input', { type: 'text', name: 'note', value: account?.note || '' })),
  h('div', { class: 'panel-actions' },
    h('button', { class: 'button main', type: 'submit' }, 'Save'),
    !isNew && h('button', { class: 'button', type: 'button', onclick: () => {
      if (!confirm(`Take ${PLATFORMS[account.platform].name} off this dashboard? Your real account isn't touched.`)) return;
      state.config.accounts = state.config.accounts.filter((a) => a !== account);
      $('#dialog').close();
      save('config');
      save('board');
    } }, 'Take off dashboard')));

  openDialog(true, panelTop(isNew ? 'Add a platform' : `${PLATFORMS[account.platform].name}, ${brandName(account.brand)}`), form);
}

// ---------------------------------------------------------------- growth

function chart(account) {
  const data = points(account.id, 'followers');
  const W = 280, H = 96, pad = 8;
  const t0 = +day(data[0].date), t1 = +day(data.at(-1).date);
  const low = Math.min(...data.map((d) => d.value)), high = Math.max(...data.map((d) => d.value));
  const x = (d) => ((+day(d.date) - t0) / (t1 - t0)) * W;
  const y = (d) => (high === low ? H / 2 : H - pad - ((d.value - low) / (high - low)) * (H - 2 * pad));
  const name = `${PLATFORMS[account.platform].name}, ${brandName(account.brand)}`;

  const drawing = svg(`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" tabindex="0" role="img">
    <line class="chart-base" x1="0" y1="${H}" x2="${W}" y2="${H}"/>
    <line class="chart-cross" y1="0" y2="${H}" visibility="hidden"/>
    <polyline class="chart-line" points="${data.map((d) => `${x(d).toFixed(1)},${y(d).toFixed(1)}`).join(' ')}"/></svg>`);
  drawing.setAttribute('aria-label', `${name}: from ${num(data[0].value)} to ${num(data.at(-1).value)} followers. Arrow keys read each day.`);
  const cross = drawing.querySelector('.chart-cross');
  const dot = h('span', { class: 'chart-dot' });
  const tip = h('div', { class: 'tip', hidden: true });
  let index = data.length - 1;

  const place = (d) => { dot.style.left = `${(x(d) / W) * 100}%`; dot.style.top = `${(y(d) / H) * 100}%`; };
  const point = (i) => {
    index = Math.max(0, Math.min(data.length - 1, i));
    const d = data[index];
    cross.setAttribute('x1', x(d)); cross.setAttribute('x2', x(d)); cross.setAttribute('visibility', 'visible');
    place(d);
    tip.replaceChildren(h('b', {}, num(d.value)), niceDate(d.date));
    tip.style.left = `${Math.min(85, Math.max(15, (x(d) / W) * 100))}%`;
    tip.hidden = false;
  };
  const leave = () => { cross.setAttribute('visibility', 'hidden'); tip.hidden = true; index = data.length - 1; place(data[index]); };
  drawing.addEventListener('pointermove', (e) => {
    const box = drawing.getBoundingClientRect();
    const at = ((e.clientX - box.left) / box.width) * W;
    point(data.reduce((best, d, i) => (Math.abs(x(d) - at) < Math.abs(x(data[best]) - at) ? i : best), 0));
  });
  drawing.addEventListener('pointerleave', leave);
  drawing.addEventListener('blur', leave);
  drawing.addEventListener('focus', () => point(index));
  drawing.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) { e.preventDefault(); point(index + step); }
  });
  place(data.at(-1));

  return h('figure', {},
    h('figcaption', {}, name, h('span', {}, num(data.at(-1).value))),
    h('div', { class: 'chart-plot' }, drawing, dot, tip),
    h('details', {}, h('summary', {}, 'See as a table'),
      h('table', { class: 'small-table' }, h('tbody', {}, data.map((d) => h('tr', {}, h('th', { scope: 'row' }, niceDate(d.date)), h('td', {}, num(d.value))))))));
}

function growthSection() {
  const ready = accounts().filter((a) => new Set(points(a.id, 'followers').map((p) => p.date)).size > 1);
  return h('section', {},
    h('div', { class: 'head' }, h('h2', {}, 'Follower growth')),
    ready.length ? h('div', { class: 'charts' }, ready.map(chart))
      : h('p', { class: 'quiet' }, 'A growth line appears for each account once it has follower numbers from two different days.'));
}

// ---------------------------------------------------------------- pop-up panel

function panelTop(title) {
  return h('div', { class: 'panel-top' }, h('h2', {}, title), h('button', { class: 'button', type: 'button', onclick: () => $('#dialog').close() }, 'Close'));
}

function openDialog(narrow, ...content) {
  const dialog = $('#dialog');
  dialog.classList.toggle('narrow', narrow);
  dialog.replaceChildren(h('div', { class: 'panel' }, content));
  dialog.showModal();
  dialog.scrollTop = 0;
}
$('#dialog').addEventListener('click', (e) => { if (e.target.id === 'dialog') e.target.close(); });

// ---------------------------------------------------------------- draw everything

function render() {
  const focused = document.activeElement?.dataset?.key; // keep the keyboard where it was
  masthead();
  strip();
  const hasBoard = editable || state.board.videos.length > 0;
  const next = hasBoard && nextSection();
  const paid = paidSection();
  $('#main').replaceChildren(...[
    next ? h('div', { class: 'pair' }, next, paid) : null,
    videosSection(),
    accountsSection(),
    growthSection(),
    !next && paid,
  ].filter(Boolean));
  if (focused) document.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}

try {
  await load();
  render();
} catch {
  $('#main').replaceChildren(h('p', {}, 'Your channel data couldn’t be read. Close the dashboard window, then open start-dashboard again.'));
}
