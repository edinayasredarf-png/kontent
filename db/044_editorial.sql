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
