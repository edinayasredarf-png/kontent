-- 001_init.sql
create table if not exists kz_users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null default '',
  password_hash text not null,
  created_at timestamptz not null default now()
);

-- Организация = аккаунт и биллинг. Агентство держит много брендов в одной организации.
create table if not exists kz_orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  plan text not null default 'free',
  balance_kop bigint not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists kz_memberships (
  org_id uuid not null references kz_orgs(id) on delete cascade,
  user_id uuid not null references kz_users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner','admin','editor','viewer')),
  primary key (org_id, user_id)
);

-- Бренд (компания клиента): профиль, тон, запреты. Один бренд — много заводов.
create table if not exists kz_brands (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  name text not null,
  description text not null default '',
  audience text not null default '',
  tone text not null default 'professional',
  rules jsonb not null default '{}'::jsonb,   -- {forbidden:[], competitors:[], sensitive:[], colors:[]}
  created_at timestamptz not null default now()
);
create index if not exists brands_org on kz_brands(org_id);

-- Завод = автоматический конвейер под один продукт/направление бренда.
create table if not exists kz_factories (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  brand_id uuid not null references kz_brands(id) on delete cascade,
  name text not null,
  niche text not null default '',
  product text not null default '',
  formats text[] not null default '{post}',
  brief jsonb not null default '{}'::jsonb,
  schedule jsonb not null default '{"days":[1,2,3,4,5],"times":["10:00"],"tz":"Europe/Moscow"}'::jsonb,
  approval text not null default 'manual' check (approval in ('manual','auto')),
  autopublish boolean not null default false,
  status text not null default 'active' check (status in ('active','paused')),
  created_at timestamptz not null default now()
);
create index if not exists factories_org on kz_factories(org_id);

create table if not exists kz_channels (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  brand_id uuid not null references kz_brands(id) on delete cascade,
  kind text not null check (kind in ('telegram','vk','dzen','site','webhook')),
  title text not null,
  credentials jsonb not null default '{}'::jsonb,
  status text not null default 'active',
  created_at timestamptz not null default now()
);
create index if not exists channels_org on kz_channels(org_id);

create table if not exists kz_content_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  factory_id uuid references kz_factories(id) on delete set null,
  brand_id uuid not null references kz_brands(id) on delete cascade,
  kind text not null default 'post' check (kind in ('post','carousel','reels','article','story')),
  topic text not null,
  hook text not null default '',
  body text not null default '',
  meta jsonb not null default '{}'::jsonb,
  status text not null default 'idea' check (status in ('idea','approved','generating','ready','scheduled','published','failed','rejected')),
  planned_for date,
  scheduled_at timestamptz,
  cost_kop int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists items_org_status on kz_content_items(org_id, status);
create index if not exists items_factory on kz_content_items(factory_id);

create table if not exists kz_publications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  item_id uuid not null references kz_content_items(id) on delete cascade,
  channel_id uuid not null references kz_channels(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued','published','failed')),
  external_url text,
  error text,
  published_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists pubs_org on kz_publications(org_id, created_at desc);

-- Журнал баланса: единственный источник правды. Баланс в orgs — денормализация, меняется в той же транзакции.
create table if not exists kz_wallet_tx (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  amount_kop bigint not null,
  reason text not null,
  ref uuid,
  created_at timestamptz not null default now()
);
create index if not exists wallet_org on kz_wallet_tx(org_id, created_at desc);

-- 002_pipeline.sql
alter table kz_factories add column if not exists channel_ids uuid[] not null default '{}';

alter table kz_content_items add column if not exists updated_at timestamptz not null default now();

alter table kz_publications drop constraint if exists kz_publications_status_check;
alter table kz_publications add constraint kz_publications_status_check check (status in ('queued','sending','published','failed')) not valid;
alter table kz_publications add column if not exists attempts int not null default 0;
alter table kz_publications add column if not exists next_attempt_at timestamptz not null default now();
alter table kz_publications add column if not exists updated_at timestamptz not null default now();
-- один материал в один канал — одна публикация: защита от двойной отправки при гонке воркеров
create unique index if not exists pubs_item_channel on kz_publications(item_id, channel_id);
create index if not exists pubs_queue on kz_publications(status, next_attempt_at);

-- Какая модель шлюза какую задачу делает. Глобально для платформы (редактирует админ платформы).
create table if not exists kz_ai_routes (
  task text primary key,
  model text not null,
  updated_at timestamptz not null default now()
);

-- 003_unlimited.sql
-- Организации владельцев-админов платформы: без лимитов тарифа и без списаний. Флаг синхронизируется при входе (requireCtx).
alter table kz_orgs add column if not exists unlimited boolean not null default false;

-- 004_oauth.sql
-- Вход через Яндекс / VK. Один внешний аккаунт — один пользователь.
create table if not exists kz_oauth_identities (
  provider text not null check (provider in ('yandex','vk')),
  provider_id text not null,
  user_id uuid not null references kz_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (provider, provider_id)
);
create index if not exists kz_oauth_user on kz_oauth_identities(user_id);

-- 005_monitoring.sql
-- Мониторинг: источники (сайты, Telegram, VK, новости по запросу), ключевые слова и лента постов.
create table if not exists kz_sources (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  kind text not null check (kind in ('site','telegram','vk','news','manual')),
  ref text not null,                       -- нормализованный адрес / username / домен / запрос
  title text not null,
  config jsonb not null default '{}'::jsonb,
  status text not null default 'active' check (status in ('active','paused')),
  last_fetched_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  unique (org_id, kind, ref)
);
create index if not exists kz_sources_due on kz_sources(status, last_fetched_at);

create table if not exists kz_keywords (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  word text not null,
  kind text not null default 'include' check (kind in ('include','exclude')),
  created_at timestamptz not null default now(),
  unique (org_id, kind, word)
);

create table if not exists kz_feed_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  source_id uuid not null references kz_sources(id) on delete cascade,
  ext_id text not null,
  url text not null,
  title text not null,
  body text not null default '',
  published_at timestamptz not null default now(),
  fetched_at timestamptz not null default now(),
  matched text[] not null default '{}',
  score int not null default 0,
  excluded boolean not null default false,
  status text not null default 'new' check (status in ('new','saved','dismissed','used')),
  content_item_id uuid references kz_content_items(id) on delete set null,
  unique (source_id, ext_id)
);
create index if not exists kz_feed_org on kz_feed_items(org_id, status, score desc, published_at desc);

-- 006_brandkit_images.sql
-- Брендбук и картинки. Файлы лежат в БД (bytea): доступ только через /api/assets/<id> с проверкой организации.
alter table kz_brands add column if not exists kit jsonb not null default '{}'::jsonb;

create table if not exists kz_assets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  brand_id uuid references kz_brands(id) on delete cascade,
  kind text not null check (kind in ('logo','product','reference','generated')),
  name text not null default '',
  mime text not null,
  width int not null,
  height int not null,
  size int not null,
  data bytea not null,
  note text not null default '',          -- описание картинки моделью (для референсов и продукта)
  created_at timestamptz not null default now()
);
create index if not exists kz_assets_brand on kz_assets(org_id, brand_id, kind);

alter table kz_content_items add column if not exists image_id uuid references kz_assets(id) on delete set null;

-- 007_team_stats.sql
-- Безопасность аккаунта, команда, партнёрка, статистика публикаций и входящие.
alter table kz_users add column if not exists session_ver int not null default 0;     -- смена пароля обнуляет все прежние сессии
alter table kz_users add column if not exists has_password boolean not null default true;
alter table kz_users add column if not exists ref_code text unique;
alter table kz_users add column if not exists referred_by uuid references kz_users(id) on delete set null;

create table if not exists kz_invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  email text,
  role text not null check (role in ('admin','editor','viewer')),
  token_hash text not null unique,
  invited_by uuid references kz_users(id) on delete set null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists kz_invites_org on kz_invites(org_id);

-- Начисления партнёрам. Сейчас пишется только факт регистрации; суммы появятся вместе с оплатой.
create table if not exists kz_referral_events (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references kz_users(id) on delete cascade,
  referred_id uuid not null references kz_users(id) on delete cascade,
  kind text not null default 'signup',
  amount_kop bigint not null default 0,
  created_at timestamptz not null default now(),
  unique (referrer_id, referred_id, kind)
);

-- Показатели опубликованных постов (просмотры, реакции) по данным площадок.
create table if not exists kz_post_stats (
  publication_id uuid primary key references kz_publications(id) on delete cascade,
  org_id uuid not null references kz_orgs(id) on delete cascade,
  views int not null default 0,
  likes int not null default 0,
  comments int not null default 0,
  reposts int not null default 0,
  fetched_at timestamptz not null default now()
);
create index if not exists kz_post_stats_org on kz_post_stats(org_id);

-- Входящие: комментарии под постами.
create table if not exists kz_comments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  publication_id uuid references kz_publications(id) on delete cascade,
  channel_id uuid not null references kz_channels(id) on delete cascade,
  ext_id text not null,
  author text not null default '',
  body text not null,
  posted_at timestamptz not null default now(),
  status text not null default 'new' check (status in ('new','done','hidden')),
  reply text,
  created_at timestamptz not null default now(),
  unique (channel_id, ext_id)
);
create index if not exists kz_comments_org on kz_comments(org_id, status, posted_at desc);

-- 008_seo.sql
-- SEO-статьи для сайтов; каналы WordPress и webhook.
alter table kz_content_items drop constraint if exists kz_content_items_kind_check;
alter table kz_content_items add constraint kz_content_items_kind_check check (kind in ('post','carousel','reels','article','story','seo')) not valid;
alter table kz_channels drop constraint if exists kz_channels_kind_check;
alter table kz_channels add constraint kz_channels_kind_check check (kind in ('telegram','vk','dzen','site','webhook','wordpress')) not valid;

-- 009_studio_max_security.sql
-- Студия (файлы вне заводов), банк идей, канал MAX, защита входа от перебора.
alter table kz_assets drop constraint if exists kz_assets_kind_check;
alter table kz_assets add constraint kz_assets_kind_check check (kind in ('logo','product','reference','generated','studio')) not valid;
alter table kz_channels drop constraint if exists kz_channels_kind_check;
alter table kz_channels add constraint kz_channels_kind_check check (kind in ('telegram','vk','dzen','site','webhook','wordpress','max')) not valid;

create table if not exists kz_bank (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  brand_id uuid references kz_brands(id) on delete set null,
  title text not null,
  body text not null default '',
  source text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists kz_bank_org on kz_bank(org_id, created_at desc);

create table if not exists kz_auth_attempts (
  id bigserial primary key,
  kind text not null check (kind in ('login','register')),
  email text not null default '',
  ip text not null default '',
  at timestamptz not null default now()
);
create index if not exists kz_auth_attempts_email on kz_auth_attempts(kind, email, at);
create index if not exists kz_auth_attempts_ip on kz_auth_attempts(kind, ip, at);

-- 010_admin_reset_legal.sql
-- Админка платформы, сброс пароля, согласие с условиями.
alter table kz_users add column if not exists disabled boolean not null default false;      -- заблокирован администратором
alter table kz_users add column if not exists consent_at timestamptz;                       -- когда принял условия и политику
alter table kz_users add column if not exists consent_version text;
alter table kz_orgs add column if not exists suspended boolean not null default false;      -- организация приостановлена администратором

create table if not exists kz_password_resets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references kz_users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists kz_password_resets_user on kz_password_resets(user_id);

-- Журнал действий администраторов платформы.
create table if not exists kz_audit (
  id bigserial primary key,
  actor_id uuid references kz_users(id) on delete set null,
  actor_email text not null default '',
  action text not null,
  target_type text not null default '',
  target_id text not null default '',
  details jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);
create index if not exists kz_audit_at on kz_audit(at desc);

-- Мелкое служебное хранилище (последний проход воркера и т. п.).
create table if not exists kz_kv (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table kz_auth_attempts drop constraint if exists kz_auth_attempts_kind_check;
alter table kz_auth_attempts add constraint kz_auth_attempts_kind_check check (kind in ('login','register','reset')) not valid;

-- 011_theme.sql
-- Тема оформления пользователя: светлая, тёмная или как в системе.
alter table kz_users add column if not exists theme text not null default 'system';
alter table kz_users drop constraint if exists kz_users_theme_check;
alter table kz_users add constraint kz_users_theme_check check (theme in ('light','dark','system')) not valid;

-- 012_carousel_assets.sql
-- Карусели картинками: слайды хранятся как файлы, привязанные к материалу (удаляются вместе с ним).
alter table kz_assets add column if not exists item_id uuid references kz_content_items(id) on delete cascade;
alter table kz_assets add column if not exists position int not null default 0;   -- порядок слайдов; -1 — фон обложки (нейросетью)
create index if not exists kz_assets_item on kz_assets(item_id, position);

-- 013_share_learning.sql
-- Клиентский портал: ссылка для согласования материалов и просмотра отчёта без регистрации.
-- Сама ссылка хранится зашифрованной (чтобы владелец мог скопировать её снова), по хешу ищем.
create table if not exists kz_share_links (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  brand_id uuid not null references kz_brands(id) on delete cascade,
  token_hash text not null unique,
  token_enc jsonb not null,
  label text not null default '',
  can_approve boolean not null default true,
  show_report boolean not null default true,
  auto_publish boolean not null default false,
  expires_at timestamptz,
  revoked boolean not null default false,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists kz_share_links_brand on kz_share_links(org_id, brand_id);

-- Ответы клиента по материалу: одобрено или нужны правки, с комментарием.
create table if not exists kz_item_feedback (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  item_id uuid not null references kz_content_items(id) on delete cascade,
  link_id uuid references kz_share_links(id) on delete set null,
  author text not null default '',
  verdict text not null check (verdict in ('approved','changes','comment')),
  comment text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists kz_item_feedback_item on kz_item_feedback(item_id, created_at desc);

-- Число подписчиков каналов по дням (Telegram, VK) — рост аудитории в аналитике.
create table if not exists kz_channel_stats (
  channel_id uuid not null references kz_channels(id) on delete cascade,
  org_id uuid not null references kz_orgs(id) on delete cascade,
  day date not null,
  members int not null,
  primary key (channel_id, day)
);

-- 014_signature_api.sql
-- Подпись канала: фирменная концовка, добавляется к каждому посту в этот канал (ссылки, контакты, хештег бренда).
alter table kz_channels add column if not exists signature text not null default '';

-- Ключи публичного API. Сам ключ показывается один раз; в базе только хеш и первые символы для опознания.
create table if not exists kz_api_keys (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  created_by uuid references kz_users(id) on delete set null,
  name text not null,
  prefix text not null,
  key_hash text not null unique,
  role text not null default 'editor' check (role in ('viewer','editor')),
  revoked boolean not null default false,
  last_used_at timestamptz,
  window_start timestamptz not null default now(),
  window_count int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists kz_api_keys_org on kz_api_keys(org_id);

-- 015_formats_comments_links_competitors.sql
-- Новые форматы: опрос, конкурс, инфографика.
alter table kz_content_items drop constraint if exists kz_content_items_kind_check;
alter table kz_content_items add constraint kz_content_items_kind_check check (kind in ('post','carousel','reels','article','story','seo','poll','contest','infographic')) not valid;

-- Входящие: тон комментария (определяется при сборе) и черновик ответа от ИИ.
alter table kz_comments add column if not exists tone text check (tone in ('neutral','positive','question','negative','spam'));
alter table kz_comments add column if not exists draft text;
create index if not exists kz_comments_tone on kz_comments(org_id, tone, status);

-- Короткие ссылки со счётчиком переходов: считаем клики по ссылкам из постов.
create table if not exists kz_links (
  code text primary key,
  org_id uuid not null references kz_orgs(id) on delete cascade,
  item_id uuid references kz_content_items(id) on delete set null,
  channel_id uuid references kz_channels(id) on delete set null,
  url text not null,
  clicks int not null default 0,
  last_click_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists kz_links_uniq on kz_links(item_id, channel_id, url) where item_id is not null;
create index if not exists kz_links_org on kz_links(org_id, created_at desc);

-- Конкуренты: публичные каналы Telegram и сообщества VK, посты и просмотры для сравнения.
create table if not exists kz_competitors (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  brand_id uuid references kz_brands(id) on delete cascade,
  kind text not null check (kind in ('telegram','vk')),
  ref text not null,
  title text not null default '',
  members int,
  last_fetched_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  unique (org_id, kind, ref)
);
create table if not exists kz_competitor_posts (
  competitor_id uuid not null references kz_competitors(id) on delete cascade,
  ext_id text not null,
  url text not null default '',
  body text not null default '',
  views int not null default 0,
  likes int not null default 0,
  posted_at timestamptz not null,
  fetched_at timestamptz not null default now(),
  primary key (competitor_id, ext_id)
);
create index if not exists kz_competitor_posts_time on kz_competitor_posts(competitor_id, posted_at desc);

-- 016_whitelabel_email_guide.sql
-- Новые форматы: рассылка и гайд.
alter table kz_content_items drop constraint if exists kz_content_items_kind_check;
alter table kz_content_items add constraint kz_content_items_kind_check check (kind in ('post','carousel','reels','article','story','seo','poll','contest','infographic','email','guide')) not valid;

-- Белая метка: оформление клиентского портала и отчёта от имени агентства.
alter table kz_orgs add column if not exists wl_name text not null default '';
alter table kz_orgs add column if not exists wl_footer text not null default '';
alter table kz_orgs add column if not exists wl_hide boolean not null default false;

-- 017_max_source.sql
-- MAX как источник: чтение постов своего канала, где бот — администратор.
alter table kz_sources drop constraint if exists kz_sources_kind_check;
alter table kz_sources add constraint kz_sources_kind_check check (kind in ('site','telegram','vk','news','manual','max')) not valid;
-- Вложения поста источника (картинки, видео, файлы) — для автоленты и показа в мониторинге.
alter table kz_feed_items add column if not exists media jsonb not null default '[]'::jsonb;

-- 018_flows.sql
-- Автолента: поток «источники → отбор → пересказ → публикация в каналы».
create table if not exists kz_flows (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  brand_id uuid not null references kz_brands(id) on delete cascade,
  name text not null,
  status text not null default 'paused' check (status in ('active','paused')),
  source_ids uuid[] not null default '{}',
  channel_ids uuid[] not null default '{}',
  settings jsonb not null default '{}'::jsonb,
  last_run_at timestamptz,
  note text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists kz_flows_org on kz_flows(org_id);

-- Каждая новость источника проходит поток один раз; статус и причина отбраковки видны в интерфейсе.
create table if not exists kz_flow_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  flow_id uuid not null references kz_flows(id) on delete cascade,
  feed_item_id uuid not null references kz_feed_items(id) on delete cascade,
  status text not null check (status in ('rejected','pending','ready','queued','failed')),
  reject_code text,
  reject_note text,
  classification jsonb,
  text text not null default '',
  content_item_id uuid references kz_content_items(id) on delete set null,
  cost_kop int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (flow_id, feed_item_id)
);
create index if not exists kz_flow_items_flow on kz_flow_items(flow_id, status, created_at desc);

-- 019_feed_fulltext_fit.sql
-- Мониторинг: полный текст статьи (RSS обычно отдаёт только заголовок и анонс) и оценка «подходит ли это вам».
alter table kz_feed_items add column if not exists full_text text;
alter table kz_feed_items add column if not exists full_status text not null default '';   -- '', ok, short, failed, unsupported
alter table kz_feed_items add column if not exists fit_score int;
alter table kz_feed_items add column if not exists fit_reason text not null default '';
alter table kz_feed_items add column if not exists fit_at timestamptz;
create index if not exists kz_feed_items_fit on kz_feed_items(org_id, fit_score desc) where fit_score is not null;

-- 020_brand_kb.sql
-- База знаний бренда: исходные материалы (статьи, документы, сравнения с конкурентами) и результат анализа нейросетью.
create table if not exists kz_brand_docs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  brand_id uuid not null references kz_brands(id) on delete cascade,
  kind text not null default 'other' check (kind in ('article','company','competitors','cases','faq','other')),
  title text not null,
  url text,
  text text not null,
  chars int not null default 0,
  use_style boolean not null default false,   -- образец стиля письма (наши статьи и посты)
  digest jsonb,                                -- выжимка нейросети по документу
  digest_error text,
  digested_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists kz_brand_docs_brand on kz_brand_docs(brand_id, created_at desc);

create table if not exists kz_brand_kb (
  brand_id uuid primary key references kz_brands(id) on delete cascade,
  org_id uuid not null references kz_orgs(id) on delete cascade,
  profile jsonb not null default '{}'::jsonb,   -- чем занимаемся, продукты, УТП, преимущества, факты, возражения, термины
  style jsonb not null default '{}'::jsonb,     -- стиль письма бренда
  style_hash text,
  analyzed_at timestamptz,
  docs_count int not null default 0,
  updated_at timestamptz not null default now()
);

-- 021_chat.sql
-- Чат с ассистентом: история переписки пользователя в организации. blocks — ссылки на разделы и предложенные действия.
create table if not exists kz_chat_messages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  user_id uuid not null references kz_users(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null,
  blocks jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists kz_chat_user on kz_chat_messages(org_id, user_id, created_at desc);

-- 022_max_bot.sql
-- Общий бот сервиса в MAX: каналы, куда его добавили, и одноразовые ключи привязки (владелец канала отправляет ключ боту в личные сообщения).
create table if not exists kz_max_chats (
  chat_id bigint primary key,
  title text not null default '',
  is_channel boolean not null default true,
  added_by bigint,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists kz_max_links (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  user_id uuid not null references kz_users(id) on delete cascade,
  brand_id uuid not null references kz_brands(id) on delete cascade,
  code text not null unique,
  status text not null default 'pending' check (status in ('pending','linked','used')),
  max_user_id bigint,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists max_links_org on kz_max_links(org_id);

-- 023_user_avatars.sql
-- Аватарки пользователей: загруженная вручную или взятая у Яндекса/VK при входе. Хранится уже уменьшенной (webp 256×256), поэтому таблица лёгкая.
create table if not exists kz_user_avatars (
  user_id uuid primary key references kz_users(id) on delete cascade,
  mime text not null default 'image/webp',
  data bytea not null,
  source text not null default 'upload' check (source in ('upload','yandex','vk')),
  updated_at timestamptz not null default now()
);

-- 024_competitor_sites.sql
-- Конкуренты: помимо Telegram и VK можно следить за сайтом (лента RSS или список материалов на странице).
alter table kz_competitors drop constraint if exists kz_competitors_kind_check;
alter table kz_competitors add constraint kz_competitors_kind_check check (kind in ('telegram','vk','site')) not valid;

-- 025_competitor_groups.sql
-- Конкурент — это компания с несколькими площадками (Telegram, VK, сайт). Раньше площадка и была конкурентом,
-- поэтому каждой существующей строке создаём собственную группу с тем же названием.
create table if not exists kz_competitor_groups (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  brand_id uuid references kz_brands(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);
create index if not exists kz_competitor_groups_org on kz_competitor_groups(org_id, created_at);
alter table kz_competitors add column if not exists group_id uuid references kz_competitor_groups(id) on delete cascade;
do $$
declare r record; g uuid;
begin
  for r in select id, org_id, brand_id, title, ref from kz_competitors where group_id is null loop
    insert into kz_competitor_groups(org_id, brand_id, name) values (r.org_id, r.brand_id, coalesce(nullif(r.title, ''), r.ref)) returning id into g;
    update kz_competitors set group_id = g where id = r.id;
  end loop;
end $$;
create index if not exists kz_competitors_group on kz_competitors(group_id);

-- 026_external_posts.sql
-- Материалы, опубликованные не через сервис: добавляются по ссылке (VK, MAX, Telegram) и попадают в аналитику.
create table if not exists kz_external_posts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  brand_id uuid references kz_brands(id) on delete set null,
  kind text not null check (kind in ('telegram','vk','max')),
  url text not null,
  ext_ref text not null,
  channel_id uuid references kz_channels(id) on delete set null,
  author text not null default '',
  body text not null default '',
  posted_at timestamptz,
  last_fetched_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  unique (org_id, kind, ext_ref)
);
create index if not exists kz_external_posts_org on kz_external_posts(org_id, created_at desc);
-- Снимки показателей во времени: из них строится рост просмотров и реакций.
create table if not exists kz_external_stats (
  post_id uuid not null references kz_external_posts(id) on delete cascade,
  fetched_at timestamptz not null default now(),
  views int not null default 0,
  likes int not null default 0,
  comments int not null default 0,
  reposts int not null default 0,
  extra jsonb not null default '{}'::jsonb,
  primary key (post_id, fetched_at)
);

-- 027_ai_billing.sql
-- Экономика платформы: что мы тратим на нейросети (по факту вызовов) и что списываем с клиентов; редактируемые цены; безлимит на срок.

-- Себестоимость моделей (по прайсу AI Gateway Timeweb): рублей в копейках за 1 млн токенов и за картинку / вызов. Заполняется администратором.
create table if not exists kz_ai_models (
  model text primary key,
  in_per_m_kop numeric(14,2) not null default 0,
  out_per_m_kop numeric(14,2) not null default 0,
  per_image_kop numeric(14,2) not null default 0,
  per_call_kop numeric(14,2) not null default 0,
  note text not null default '',
  updated_at timestamptz not null default now()
);

-- Каждый вызов нейросети: чей, на что, сколько токенов и во сколько обошёлся нам (по прайсу на момент вызова).
create table if not exists kz_ai_usage (
  id bigserial primary key,
  org_id uuid references kz_orgs(id) on delete set null,
  user_id uuid references kz_users(id) on delete set null,
  action text not null default 'other',
  reason text not null default '',
  ref uuid,
  kind text not null default 'chat',
  task text not null default '',
  model text not null default '',
  tokens_in int not null default 0,
  tokens_out int not null default 0,
  images int not null default 0,
  cost_kop numeric(14,4) not null default 0,
  priced boolean not null default false,
  ok boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists kz_ai_usage_org on kz_ai_usage(org_id, created_at desc);
create index if not exists kz_ai_usage_time on kz_ai_usage(created_at desc);

-- Цены списания, изменённые администратором (поверх значений по умолчанию из кода).
create table if not exists kz_price_overrides (
  key text primary key,
  kop int not null check (kop >= 0 and kop <= 10000000),
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);

-- Что именно списано: код действия (для разбора «действие → выручка и затраты»).
alter table kz_wallet_tx add column if not exists action text;

-- Безлимит на срок (для тестирования): до этого момента списаний нет.
alter table kz_orgs add column if not exists unlimited_until timestamptz;

-- 028_expenses_losses.sql
-- Прибыль и потери: прочие расходы бизнеса и пометка вызовов нейросети, которые не принесли денег.

-- Дополнительные расходы (сервер, домены, подписки…): разовые или ежемесячные (тогда считаются по дням, пока не указана дата окончания).
create table if not exists kz_expenses (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null default 'other',
  amount_kop bigint not null check (amount_kop >= 0),
  spent_on date not null,
  recurring text not null default 'once' check (recurring in ('once','monthly')),
  end_on date,
  note text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists kz_expenses_date on kz_expenses(spent_on);

-- Вызов нейросети, за который мы ничего не получили: 'free' — безлимит или пробный доступ, 'refunded' — генерация не удалась и деньги вернулись клиенту.
alter table kz_ai_usage add column if not exists no_revenue text;

-- 029_bonus_funds.sql
-- Бонусные и подарочные деньги: списания за них — не выручка. Подарочный остаток считается по журналу: подарки (бонус при регистрации, подарки администратора) минус уже потраченные из них.

alter table kz_wallet_tx add column if not exists credit_kind text;                   -- у пополнений: bonus (регистрация), gift (подарок администратора), paid (оплата)
alter table kz_wallet_tx add column if not exists bonus_part bigint not null default 0; -- у списания и возврата: какая часть суммы — подарочные деньги (у возврата со знаком минус)
alter table kz_ai_usage add column if not exists bonus_share real not null default 0;  -- доля вызова, оплаченная подарочными деньгами (0..1)

-- Разметка уже сделанных пополнений.
update kz_wallet_tx set credit_kind='bonus' where credit_kind is null and amount_kop>0 and reason='Бонус при регистрации';
update kz_wallet_tx set credit_kind='paid' where credit_kind is null and amount_kop>0 and reason like 'Пополнение администратором%';

-- История: подарочные деньги тратятся первыми, по порядку списаний (с учётом возвратов).
with t as (
  select id, org_id, -amount_kop s,
         sum(-amount_kop) over (partition by org_id order by created_at, id rows between unbounded preceding and current row) cum
    from kz_wallet_tx
   where (amount_kop<0 and reason not like '%администратором%') or (amount_kop>0 and reason like 'Возврат:%')
), b as (
  select org_id, sum(amount_kop) b from kz_wallet_tx where credit_kind in ('bonus','gift') group by org_id
)
update kz_wallet_tx w set bonus_part = least(b.b, greatest(0, t.cum)) - least(b.b, greatest(0, t.cum - t.s))
  from t join b on b.org_id=t.org_id where w.id=t.id;

-- Расходы: помимо «разовый» и «каждый месяц» добавлены «каждую неделю», «каждый квартал» и «каждый год».
alter table kz_expenses drop constraint if exists kz_expenses_recurring_check;
alter table kz_expenses add constraint kz_expenses_recurring_check check (recurring in ('once','weekly','monthly','quarterly','yearly')) not valid;

-- 030_guest_links.sql
-- Гостевые ссылки: просмотр кабинета без регистрации. За каждой ссылкой стоит служебный пользователь с ролью «наблюдатель»,
-- поэтому все ограничения для этой роли работают без отдельного кода. Удаление ссылки удаляет и служебного пользователя.
create table if not exists kz_guest_links (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  user_id uuid not null references kz_users(id) on delete cascade,
  label text not null default '',
  token_hash text not null unique,
  expires_at timestamptz,
  created_by uuid references kz_users(id) on delete set null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index if not exists kz_guest_links_org on kz_guest_links(org_id);
create index if not exists kz_guest_links_user on kz_guest_links(user_id);

-- 031_platform_settings.sql
-- Настройки платформы, которые задаёт администратор в кабинете (почта SMTP и т.п.). Секреты лежат зашифрованными.
create table if not exists kz_platform_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 032_chat_threads_versions.sql
-- Диалоги чата, стоимость ответов, версии материалов.
create table if not exists kz_chat_threads (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  user_id uuid not null references kz_users(id) on delete cascade,
  title text not null default 'Новый диалог',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists kz_chat_threads_user on kz_chat_threads(org_id, user_id, updated_at desc);

alter table kz_chat_messages add column if not exists thread_id uuid references kz_chat_threads(id) on delete cascade;
alter table kz_chat_messages add column if not exists cost_kop int not null default 0;
create index if not exists kz_chat_thread on kz_chat_messages(thread_id, created_at);

-- Прежняя общая лента каждого пользователя становится одним диалогом.
insert into kz_chat_threads(org_id,user_id,title,created_at,updated_at)
  select org_id,user_id,'Прежний диалог',min(created_at),max(created_at) from kz_chat_messages where thread_id is null group by org_id,user_id;
update kz_chat_messages m set thread_id=t.id from kz_chat_threads t where m.thread_id is null and t.org_id=m.org_id and t.user_id=m.user_id and t.title='Прежний диалог';

-- Версии материала: текст и картинка до очередной правки; вернуть можно любую.
create table if not exists kz_item_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  item_id uuid not null references kz_content_items(id) on delete cascade,
  body text not null default '',
  image_id uuid references kz_assets(id) on delete set null,
  note text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists kz_item_versions_item on kz_item_versions(item_id, created_at desc);

-- 033_support_notifications.sql
-- Поддержка (обращения клиентов и ответы) и уведомления в колокольчике.
create table if not exists kz_tickets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  user_id uuid not null references kz_users(id) on delete cascade,
  subject text not null,
  category text not null default 'other',
  status text not null default 'open' check (status in ('open','answered','closed')),
  page text not null default '',
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  staff_replied_at timestamptz,      -- когда поддержка отвечала в последний раз
  client_replied_at timestamptz,     -- когда клиент писал в последний раз
  client_read_at timestamptz,        -- когда клиент в последний раз открывал обращение
  staff_read_at timestamptz          -- когда поддержка в последний раз открывала обращение
);
create index if not exists kz_tickets_org on kz_tickets(org_id, updated_at desc);
create index if not exists kz_tickets_user on kz_tickets(user_id, updated_at desc);
create index if not exists kz_tickets_status on kz_tickets(status, updated_at desc);

create table if not exists kz_ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references kz_tickets(id) on delete cascade,
  author_id uuid references kz_users(id) on delete set null,
  staff boolean not null default false,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists kz_ticket_messages_ticket on kz_ticket_messages(ticket_id, created_at);

create table if not exists kz_notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  user_id uuid not null references kz_users(id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null default '',
  href text not null default '',
  dedupe text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists kz_notifications_user on kz_notifications(user_id, created_at desc);
create unique index if not exists kz_notifications_dedupe on kz_notifications(user_id, dedupe) where dedupe is not null;

-- 034_perf_indexes.sql
-- Индексы под тяжёлые выборки: список плана завода, счётчики «что горит», лента новостей.
create index if not exists items_factory_planned on kz_content_items(factory_id, planned_for);
create index if not exists pubs_org_status on kz_publications(org_id, status, created_at desc);
create index if not exists kz_feed_org_published on kz_feed_items(org_id, published_at desc);

-- 035_creator_presets.sql
-- Пресеты студии контента: сохранённый стиль серии, модель, качество и структура слайдов, чтобы повторять подачу на новую тему.
create table if not exists kz_creator_presets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  brand_id uuid references kz_brands(id) on delete set null,
  kind text not null default 'carousel',
  name text not null,
  settings jsonb not null default '{}'::jsonb,
  sample_asset_id uuid references kz_assets(id) on delete set null,
  created_by uuid references kz_users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists creator_presets_org on kz_creator_presets(org_id, kind, created_at desc);

-- 036_payments_tokens.sql
-- Legacy wallet integers retain their value: 100 units become 1 product token.
-- Real payment amounts and revenue are recorded independently, in kopecks.
alter table kz_orgs add column if not exists token_value_kop bigint;
alter table kz_orgs add column if not exists plan_until timestamptz;
alter table kz_orgs add column if not exists plan_terms jsonb;
alter table kz_wallet_tx add column if not exists revenue_kop bigint;
alter table kz_wallet_tx add column if not exists nominal_units bigint not null default 0;
alter table kz_wallet_tx add column if not exists refunded_units bigint not null default 0;
alter table kz_wallet_tx add column if not exists refund_of uuid references kz_wallet_tx(id);
update kz_wallet_tx set revenue_kop=case when amount_kop<0 then amount_kop+bonus_part when reason like 'Возврат:%' then amount_kop+bonus_part else 0 end where revenue_kop is null;
update kz_orgs o set token_value_kop=greatest(0,balance_kop-greatest(0,coalesce((select sum(case when credit_kind in ('bonus','gift') then amount_kop else 0 end)-sum(bonus_part) from kz_wallet_tx w where w.org_id=o.id),0))) where token_value_kop is null;
alter table kz_orgs alter column token_value_kop set default 0;
alter table kz_orgs alter column token_value_kop set not null;
create table if not exists kz_payment_orders (
 id uuid primary key default gen_random_uuid(),
 org_id uuid not null references kz_orgs(id) on delete cascade,
 user_id uuid not null references kz_users(id),
 request_key uuid not null unique,
 provider_id text unique,
 shop_id text not null,
 test_mode boolean not null,
 amount_kop bigint not null check(amount_kop>0),
 plan_key text not null,
 terms jsonb not null,
 receipt_email text not null,
 request_body jsonb not null,
 status text not null default 'created' check(status in ('created','pending','waiting_for_capture','succeeded','canceled')),
 confirmation_url text,
 credited_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists kz_payment_orders_org_idx on kz_payment_orders(org_id,created_at desc);

-- 037_competitor_media.sql
alter table kz_competitors add column if not exists avatar text;
alter table kz_competitor_posts add column if not exists images text[] not null default '{}';

-- 038_channel_connections.sql
-- Short lived, account-bound connections. Provider credentials and PKCE are encrypted.
create table if not exists kz_channel_connections (
 id uuid primary key default gen_random_uuid(),
 org_id uuid not null references kz_orgs(id) on delete cascade,
 user_id uuid not null references kz_users(id) on delete cascade,
 brand_id uuid not null references kz_brands(id) on delete cascade,
 factory_id uuid references kz_factories(id) on delete cascade,
 provider text not null check(provider in ('vk','telegram')),
 external_user_id bigint,
 request_id integer,
 state_hash text not null unique,
 status text not null default 'pending' check(status in ('pending','exchanging','ready','used','failed')),
 payload jsonb not null default '{}',
 error text,
 expires_at timestamptz not null default now() + interval '15 minutes',
 created_at timestamptz not null default now()
);
create index if not exists channel_connections_owner on kz_channel_connections(org_id,user_id);

-- 039_external_post_images.sql
alter table kz_external_posts add column if not exists images text[] not null default '{}';
alter table kz_external_posts add column if not exists media_checked_at timestamptz;

-- 040_trends.sql
create table if not exists kz_trend_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references kz_orgs(id) on delete cascade,
  factory_id uuid not null references kz_factories(id) on delete cascade,
  query text not null,
  days int not null check (days in (7,30)),
  result jsonb not null,
  context_hash text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists trend_runs_scope on kz_trend_runs(org_id,factory_id,created_at desc);
create table if not exists kz_trend_materials (
  org_id uuid not null references kz_orgs(id) on delete cascade,
  run_id uuid not null references kz_trend_runs(id) on delete cascade,
  idea_id text not null,
  item_id uuid not null references kz_content_items(id) on delete cascade,
  primary key (org_id,run_id,idea_id)
);

create table if not exists kz_trend_topics (
  org_id uuid not null references kz_orgs(id) on delete cascade,
  factory_id uuid not null references kz_factories(id) on delete cascade,
  context_hash text not null,
  topics jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (org_id,factory_id)
);

-- 041_publishing_platforms.sql
alter table kz_channels drop constraint if exists kz_channels_kind_check;
alter table kz_channels add constraint kz_channels_kind_check check (kind in (
  'telegram','vk','dzen','site','webhook','wordpress','max',
  'discord','telegraph','facebook','instagram','threads','pinterest',
  'tiktok','youtube','reddit','ok','rutube','x','tumblr','linkedin'
)) not valid;

-- 042_social_oauth.sql
-- Preserve existing external OK workflows, with a distinct kind for the new native API.
alter table kz_channels drop constraint if exists kz_channels_kind_check;
alter table kz_channels add constraint kz_channels_kind_check check (kind in (
  'telegram','vk','dzen','site','webhook','wordpress','max',
  'discord','telegraph','facebook','instagram','threads','pinterest','ok','ok_connector',
  'tiktok','youtube','reddit','rutube','x','tumblr','linkedin'
)) not valid;
create table if not exists kz_migrations(name text primary key, at timestamptz default now());
update kz_channels set kind='ok_connector' where kind='ok' and not exists(select 1 from kz_migrations where name='042_social_oauth.sql');
alter table kz_channel_connections drop constraint if exists kz_channel_connections_provider_check;
alter table kz_channel_connections add constraint kz_channel_connections_provider_check check (provider in ('vk','telegram','pinterest','ok','facebook','instagram','threads')) not valid;

-- 043_delivery_safety.sql
alter table kz_publications drop constraint if exists kz_publications_status_check;
alter table kz_publications add constraint kz_publications_status_check check(status in ('queued','sending','published','failed','unknown')) not valid;
alter table kz_publications add column if not exists external_id text;
create index if not exists publication_unresolved on kz_publications(org_id,updated_at) where status='unknown';
-- Preserve the receipt of an in-flight generation started by the previous release.
update kz_content_items i set meta=i.meta||jsonb_build_object('generationChargeId',w.id::text,'generationUnits',w.nominal_units::text)
from kz_wallet_tx w where i.status='generating' and not(i.meta?'generationChargeId') and w.id=(select w2.id from kz_wallet_tx w2 where w2.org_id=i.org_id and w2.ref=i.id and w2.nominal_units>w2.refunded_units and w2.created_at>=i.updated_at-interval '1 minute' and w2.reason like '%Генерация:%' order by w2.created_at desc limit 1);

-- 044_editorial.sql
alter table kz_brand_kb add column if not exists style_manual jsonb not null default '{}'::jsonb;
create table if not exists kz_editorial_runs(
 id uuid primary key default gen_random_uuid(),org_id uuid not null references kz_orgs(id) on delete cascade,
 brand_id uuid not null references kz_brands(id) on delete cascade,item_id uuid references kz_content_items(id) on delete set null,
 operation text not null check(operation in ('create','edit')),status text not null,
 input_hash text not null,output_hash text not null,context_hash text not null,
 checks int not null default 0,repairs int not null default 0,units int not null default 0,
 feedback text check(feedback in ('accepted','edited','rejected')),report jsonb not null default '{}',
 created_at timestamptz not null default now(),decided_at timestamptz);
create index if not exists editorial_runs_org on kz_editorial_runs(org_id,created_at desc);
create table if not exists kz_editorial_examples(
 id uuid primary key default gen_random_uuid(),org_id uuid not null references kz_orgs(id) on delete cascade,
 brand_id uuid not null references kz_brands(id) on delete cascade,item_id uuid references kz_content_items(id) on delete set null,
 body text not null,body_hash text not null,created_at timestamptz not null default now(),
 unique(org_id,brand_id,body_hash));
create index if not exists editorial_runs_item on kz_editorial_runs(org_id,item_id,output_hash,created_at desc);

create table if not exists kz_migrations(name text primary key, at timestamptz default now());
insert into kz_migrations(name) values ('001_init.sql'),('002_pipeline.sql'),('003_unlimited.sql'),('004_oauth.sql'),('005_monitoring.sql'),('006_brandkit_images.sql'),('007_team_stats.sql'),('008_seo.sql'),('009_studio_max_security.sql'),('010_admin_reset_legal.sql'),('011_theme.sql'),('012_carousel_assets.sql'),('013_share_learning.sql'),('014_signature_api.sql'),('015_formats_comments_links_competitors.sql'),('016_whitelabel_email_guide.sql'),('017_max_source.sql'),('018_flows.sql'),('019_feed_fulltext_fit.sql'),('020_brand_kb.sql'),('021_chat.sql'),('022_max_bot.sql'),('023_user_avatars.sql'),('024_competitor_sites.sql'),('025_competitor_groups.sql'),('026_external_posts.sql'),('027_ai_billing.sql'),('028_expenses_losses.sql'),('029_bonus_funds.sql'),('030_guest_links.sql'),('031_platform_settings.sql'),('032_chat_threads_versions.sql'),('033_support_notifications.sql'),('034_perf_indexes.sql'),('035_creator_presets.sql'),('036_payments_tokens.sql'),('037_competitor_media.sql'),('038_channel_connections.sql'),('039_external_post_images.sql'),('040_trends.sql'),('041_publishing_platforms.sql'),('042_social_oauth.sql'),('043_delivery_safety.sql'),('044_editorial.sql') on conflict do nothing;
