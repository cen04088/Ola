// 서버 없이 동작하는 데모용 API. api.js의 request()와 같은 경로·응답 형식을 쓴다.
// 사용자가 바꾼 내용은 이 브라우저의 localStorage에만 저장되고 어디로도 전송되지 않는다.
import mountains from './data/mountains.json';
import courses from './data/courses.json';
import disasterZones from './data/disasterZones.json';
import accidentRisk from './data/accidentRisk.json';
import community from './data/community.json';
import weatherByMonth from './data/weather.json';
import { discomfortIndex, recommendMountains } from './recommend.js';
import { sunTimes } from './sunTimes.js';
import { chatReply } from './chatReplies.js';

const STORAGE_KEY = 'ola_demo_state';
const PAGE_SIZE = 15;
const SEOUL = { lat: 37.5665, lng: 126.978 };
const CATEGORY_LABELS = { review: '등산 후기', question: '질문', safety: '안전 제보', general: '자유게시판' };
const DEMO_USER = { id: 1, username: 'demo', nickname: '데모 사용자', email: '', date_joined: '2026-06-22T00:00:00Z' };
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const SAMPLE_SHARE_CODE = 'DEMO24';

// ── 상태 ─────────────────────────────────────────────────────────────────────
function initialState() {
  return {
    nextId: 1000,
    posts: structuredClone(community.posts),
    comments: structuredClone(community.comments),
    likes: [], following: [], records: [], favorites: [], contacts: [], sessions: [],
  };
}

let state = load();

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved) return { ...initialState(), ...saved };
  } catch {}
  return initialState();
}

function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
}

function fail(message) {
  throw new Error(message);
}

// ── 날씨·위험도 ──────────────────────────────────────────────────────────────
function exampleWeather(q) {
  const lat = Number(q.get('lat')) || SEOUL.lat;
  const lng = Number(q.get('lng')) || SEOUL.lng;
  const now = new Date();
  return {
    source: 'demo', lat, lng, mountain: q.get('mountain') || '',
    ...weatherByMonth[now.getMonth() + 1],
    ...sunTimes(now, lat, lng),
  };
}

function mlRisk(q) {
  const [y, m, d] = (q.get('date') || '').split('-').map(Number);
  const date = y ? new Date(y, m - 1, d) : new Date();
  const hour = q.get('time') ? Number(q.get('time').split(':')[0]) : new Date().getHours();
  const month = date.getMonth() + 1;
  const weekday = (date.getDay() + 6) % 7; // 월=0
  const hourly = accidentRisk.index[month][weekday];
  const topType = accidentRisk.types[accidentRisk.top[month][weekday][hour]];
  const risk = hourly[hour];
  const typeText = {
    부상사고: '실족·추락 사고', 조난수색: '길잃음·수색 사고', 질환: '탈진·저체온 등 신체 이상', 기타: '기타 산악 사고',
  }[topType];
  const level = risk >= 0.7 ? '1인당 사고율 최고 구간'
    : risk >= 0.45 ? '1인당 사고율 높음' : risk >= 0.2 ? '주의' : '상대적 안전 구간';
  return {
    risk_index: risk,
    ml_safety_score: Number((1 - risk).toFixed(3)),
    top_type: topType,
    warning: `이 시간대 ${typeText} 주의 (${level})`,
    hourly_risks: hourly.map((risk_index, h) => ({ hour: h, risk_index })),
    training: accidentRisk.training,
  };
}

function hikingEnvironment(q) {
  const w = exampleWeather(q);
  const month = new Date().getMonth() + 1;
  const di = Number(discomfortIndex(w.temperature_c, w.humidity_pct).toFixed(1));
  const uv = [2, 3, 4, 5, 6, 8, 9, 9, 6, 4, 3, 2][month - 1];
  return {
    ok: true,
    source: 'demo',
    discomfort_index: di,
    discomfort_label: di >= 80 ? '매우불쾌' : di >= 75 ? '불쾌' : di >= 68 ? '약간불쾌' : '쾌적',
    uv_index: uv,
    uv_risk: uv >= 8 ? '매우높음' : uv >= 6 ? '높음' : uv >= 3 ? '보통' : '낮음',
    uv_advice: uv >= 8 ? '외출 자제 권고 수준 — 자외선 차단제 SPF50+ 필수, 모자·긴 소매 착용' : '자외선 주의 — 차단제·모자 착용 권장',
    pm25_ugm3: w.pm25_ugm3, pm10_ugm3: w.pm10_ugm3, grade_pm25: w.grade_pm25, grade_pm10: w.grade_pm10,
    wildfire_risk: w.wildfire_risk,
    wildfire_label: { low: '낮음', medium: '보통', high: '높음', very_high: '매우높음' }[w.wildfire_risk],
    carbon_status: month >= 6 && month <= 8 ? '강한탄소흡수' : month >= 3 && month <= 11 ? '탄소흡수' : '탄소균형',
  };
}

// ── 커뮤니티 ─────────────────────────────────────────────────────────────────
function postView(post, user) {
  return {
    ...post,
    category_label: CATEGORY_LABELS[post.category] || post.category,
    like_count: state.likes.includes(post.id) ? 1 : 0,
    comment_count: state.comments.filter((c) => c.post_id === post.id).length,
    is_liked: !!user && state.likes.includes(post.id),
    is_owner: !!user && post.author_id === user.id,
    is_following_author: !!user && state.following.includes(post.author_id),
  };
}

function commentView(comment, user) {
  return { ...comment, is_owner: !!user && comment.author_id === user.id };
}

function newestFirst(posts) {
  return [...posts].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

function paginate(posts, q, user, size = PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(posts.length / size));
  const page = Math.min(Math.max(1, Number(q.get('page')) || 1), pages);
  return {
    posts: newestFirst(posts).slice((page - 1) * size, page * size).map((p) => postView(p, user)),
    total: posts.length, page, pages,
  };
}

function findPost(id) {
  return state.posts.find((p) => p.id === Number(id)) || fail('게시글을 찾을 수 없습니다.');
}

function postFields(body) {
  const title = (body.title || '').trim();
  const content = (body.content || '').trim();
  if (!title || !content) fail('제목과 내용은 필수입니다.');
  return {
    title, content,
    category: body.category || 'general',
    mountain: (body.mountain || '').trim(),
    course_name: (body.course_name || '').trim(),
    updated_at: new Date().toISOString(),
  };
}

// ── 세이프링크 ───────────────────────────────────────────────────────────────
function sampleSession() {
  const now = Math.floor(Date.now() / 1000);
  const trail = [
    [37.6624, 127.0107], [37.6612, 127.0080], [37.6601, 127.0061], [37.6590, 127.0040],
  ].map(([lat, lng], i, all) => ({ lat, lng, recorded_at: now - (all.length - 1 - i) * 300 }));
  const last = trail.at(-1);
  return {
    id: 'sample', share_code: SAMPLE_SHARE_CODE, course_name: '[예시] 우이동 → 하루재', mountain: '북한산',
    safety_label: '', safety_decision: '', risk_factors: [], distance_km: null, duration_min: 120,
    current_lat: last.lat, current_lng: last.lng, location_ts: now, status: 'hiking', trail,
  };
}

function findSession(match) {
  return state.sessions.find(match)
    || fail('이 브라우저에서 만든 세이프링크만 확인할 수 있습니다. 예시 코드 DEMO24를 입력해 보세요.');
}

function createSession(course) {
  const c = course || {};
  const session = {
    id: crypto.randomUUID(),
    share_code: Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => CODE_CHARS[n % 32]).join(''),
    course_name: c.name || '', mountain: c.mountain || '',
    safety_label: c.safety_label || '', safety_decision: c.safety_decision || '',
    risk_factors: (c.risk_factors || []).slice(0, 3),
    distance_km: c.distance_km ?? null, duration_min: c.duration_min || 0,
    current_lat: c.lat ?? null, current_lng: c.lng ?? null,
    location_ts: null, status: 'hiking', trail: [],
  };
  state.sessions = [...state.sessions.slice(-4), session];
  return session;
}

function updateSession(id, body) {
  const session = findSession((s) => s.id === id);
  if (body.action === 'end') {
    session.status = 'ended';
    return { ok: true };
  }
  const ts = Math.floor(Date.now() / 1000);
  Object.assign(session, { current_lat: body.lat, current_lng: body.lng, location_ts: ts });
  session.trail = [...session.trail, { lat: body.lat, lng: body.lng, recorded_at: ts }].slice(-200);
  return { ok: true, location_ts: ts };
}

// ── 라우팅 ───────────────────────────────────────────────────────────────────
// [메서드, 경로, 처리 함수, 로그인 필요 여부]. 처리 함수는 { params, q, body, user }를 받는다.
const ROUTES = [
  ['GET', 'mountains', () => ({ mountains })],
  ['GET', 'courses', () => ({ courses })],
  ['GET', 'weather', ({ q }) => exampleWeather(q)],
  ['GET', 'ml-risk', ({ q }) => mlRisk(q)],
  ['GET', 'forest-flux', ({ q }) => hikingEnvironment(q)],
  ['GET', 'disaster-zones', ({ q }) => ({ zones: disasterZones[q.get('mountain')] || [] })],
  ['GET', 'landslide-prediction', () => ({ items: [] })],
  ['GET', 'mountain-story', ({ q }) => {
    const m = mountains.find((x) => x.mountain_key === q.get('mountain_key') || x.name === q.get('mountain'));
    if (m?.description_source !== 'seed_mountain_descriptions') return { ok: true, items: [] };
    return { ok: true, items: [{ mountain: m.name, intro: m.intro, summary: m.intro, source: m.description_source }] };
  }],
  // 경로 좌표는 30MB가 넘어 데모에 담지 않는다. 화면은 산 위치만 표시한다.
  ['GET', 'vworld-trails', () => ({ items: [] })],
  ['GET', 'osm-trails', () => ({ items: [] })],
  ['GET', 'safety-reports', ({ q, user }) => ({
    posts: newestFirst(state.posts.filter((p) => p.category === 'safety' && p.mountain.includes(q.get('mountain') || '\0')))
      .slice(0, 5).map((p) => postView(p, user)),
  })],
  ['POST', 'recommend-mountains', ({ body }) => {
    const at = body.location?.lat ? body.location : SEOUL;
    return recommendMountains(mountains, { ...body, sun_times: sunTimes(new Date(), at.lat, at.lng) });
  }],
  ['POST', 'chat', ({ body }) => ({
    response: chatReply(body.messages.at(-1).content, { context: body.context, mountains }),
  })],

  // 어떤 값을 입력해도 데모 사용자로 로그인한다. 입력값은 저장하지 않는다.
  ['POST', 'auth/login', () => ({ token: 'demo', user: DEMO_USER })],
  ['POST', 'auth/register', () => ({ token: 'demo', user: DEMO_USER })],
  ['POST', 'auth/logout', () => ({ ok: true })],
  ['GET', 'auth/me', ({ user }) => ({ user })],

  ['GET', 'posts', ({ q, user }) => {
    const [category, mountain, search] = ['category', 'mountain', 'search'].map((k) => q.get(k) || '');
    return paginate(state.posts.filter((p) => (!category || p.category === category)
      && p.mountain.includes(mountain) && (p.title + p.content).includes(search)), q, user);
  }],
  ['POST', 'posts', ({ body, user }) => {
    const post = {
      ...postFields(body), id: state.nextId++, author_id: user.id, author: user.nickname,
      view_count: 0, created_at: new Date().toISOString(),
    };
    state.posts.push(post);
    return postView(post, user);
  }, true],
  ['GET', 'posts/:id', ({ params, user }) => {
    const post = findPost(params[0]);
    post.view_count += 1;
    return {
      ...postView(post, user),
      comments: state.comments.filter((c) => c.post_id === post.id).map((c) => commentView(c, user)),
    };
  }],
  ['PUT', 'posts/:id', ({ params, body, user }) => {
    const post = findPost(params[0]);
    if (post.author_id !== user.id) fail('권한이 없습니다.');
    return postView(Object.assign(post, postFields(body)), user);
  }, true],
  ['DELETE', 'posts/:id', ({ params, user }) => {
    const post = findPost(params[0]);
    if (post.author_id !== user.id) fail('권한이 없습니다.');
    state.posts = state.posts.filter((p) => p !== post);
    state.comments = state.comments.filter((c) => c.post_id !== post.id);
    state.likes = state.likes.filter((id) => id !== post.id);
    return { ok: true };
  }, true],
  ['POST', 'posts/:id/like', ({ params }) => {
    const { id } = findPost(params[0]);
    const liked = !state.likes.includes(id);
    state.likes = liked ? [...state.likes, id] : state.likes.filter((x) => x !== id);
    return { is_liked: liked, like_count: liked ? 1 : 0 };
  }, true],
  ['POST', 'posts/:id/comments', ({ params, body, user }) => {
    const content = (body.content || '').trim();
    if (!content) fail('댓글 내용을 입력해주세요.');
    const comment = {
      id: state.nextId++, post_id: findPost(params[0]).id, author_id: user.id, author: user.nickname,
      content, created_at: new Date().toISOString(),
    };
    state.comments.push(comment);
    return commentView(comment, user);
  }, true],
  ['DELETE', 'comments/:id', ({ params, user }) => {
    const comment = state.comments.find((c) => c.id === Number(params[0])) || fail('댓글을 찾을 수 없습니다.');
    if (comment.author_id !== user.id) fail('권한이 없습니다.');
    state.comments = state.comments.filter((c) => c !== comment);
    return { ok: true };
  }, true],

  ['GET', 'my-posts', ({ q, user }) => paginate(state.posts.filter((p) => p.author_id === user.id), q, user, 10), true],
  ['GET', 'liked-posts', ({ user }) => ({
    posts: newestFirst(state.posts.filter((p) => state.likes.includes(p.id))).map((p) => postView(p, user)),
  }), true],
  ['GET', 'my-comments', ({ user }) => ({
    comments: state.comments.filter((c) => c.author_id === user.id).reverse().slice(0, 30).map((c) => {
      const post = state.posts.find((p) => p.id === c.post_id);
      return { ...c, post_title: post?.title || '', post_category: post?.category || '' };
    }),
  }), true],
  ['POST', 'users/:id/follow', ({ params, user }) => {
    const id = Number(params[0]);
    if (id === user.id) fail('자신을 팔로우할 수 없습니다.');
    const following = !state.following.includes(id);
    state.following = following ? [id, ...state.following] : state.following.filter((x) => x !== id);
    return { is_following: following, followers_count: following ? 1 : 0 };
  }, true],
  ['GET', 'following', () => ({
    following: state.following.map((id) => {
      const nickname = state.posts.find((p) => p.author_id === id)?.author || '';
      return { id, nickname, username: nickname };
    }),
  }), true],
  ['GET', 'following-posts', ({ q, user }) => paginate(
    state.posts.filter((p) => state.following.includes(p.author_id)), q, user,
  ), true],

  ['GET', 'hiking-records', () => ({ records: state.records }), true],
  ['POST', 'hiking-records', ({ body }) => {
    const record = { ...body, id: state.nextId++ };
    state.records.unshift(record);
    return record;
  }, true],
  ['DELETE', 'hiking-records/:id', ({ params }) => {
    state.records = state.records.filter((r) => r.id !== Number(params[0]));
    return { ok: true };
  }, true],
  ['GET', 'favorites', () => ({ favorites: state.favorites }), true],
  ['POST', 'favorites', ({ body }) => {
    const added = !state.favorites.some((f) => f.course_id === body.course_id);
    if (added) state.favorites.unshift(body);
    return { added, course_id: body.course_id };
  }, true],
  ['DELETE', 'favorites/:id', ({ params }) => {
    state.favorites = state.favorites.filter((f) => f.course_id !== params[0]);
    return { ok: true };
  }, true],
  ['GET', 'emergency-contacts', () => ({ contacts: state.contacts }), true],
  ['POST', 'emergency-contacts', ({ body }) => {
    const [name, phone, relation] = ['name', 'phone', 'relation'].map((k) => (body[k] || '').trim());
    if (!name || !phone) fail('이름과 전화번호는 필수입니다.');
    const contact = { id: state.nextId++, name, phone, relation };
    state.contacts.push(contact);
    return contact;
  }, true],
  ['DELETE', 'emergency-contacts/:id', ({ params }) => {
    state.contacts = state.contacts.filter((c) => c.id !== Number(params[0]));
    return { ok: true };
  }, true],

  ['POST', 'safe-links', ({ body }) => createSession(body.course)],
  ['GET', 'safe-links/by-code', ({ q }) => (
    q.get('code') === SAMPLE_SHARE_CODE ? sampleSession() : findSession((s) => s.share_code === q.get('code'))
  )],
  ['GET', 'safe-links/:id', ({ params }) => (
    params[0] === 'sample' ? sampleSession() : findSession((s) => s.id === params[0])
  )],
  ['POST', 'safe-links/:id', ({ params, body }) => updateSession(params[0], body)],
].map(([method, path, handler, auth]) => ({
  method, handler, auth, pattern: new RegExp(`^/${path.replace(/:id/g, '([^/]+)')}/$`),
}));

export async function demoRequest(path, options = {}) {
  const method = options.method || 'GET';
  const [pathname, query = ''] = path.split('?');
  for (const route of ROUTES) {
    const match = route.method === method && route.pattern.exec(pathname);
    if (!match) continue;
    const user = options.headers?.['X-Auth-Token'] ? DEMO_USER : null;
    if (route.auth && !user) fail('로그인이 필요합니다.');
    // 다른 탭(산행자 ↔ 보호자)에서 바꾼 내용을 반영한다
    state = load();
    const result = await route.handler({
      params: match.slice(1).map(decodeURIComponent),
      q: new URLSearchParams(query),
      body: options.body ? JSON.parse(options.body) : {},
      user,
    });
    if (method !== 'GET' || pathname.startsWith('/posts/')) save();
    return structuredClone(result);
  }
  return fail('데모에서는 지원하지 않는 기능입니다.');
}
