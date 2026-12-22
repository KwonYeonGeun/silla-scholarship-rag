create table if not exists rag_settings (
  id integer primary key,
  top_k_preset text not null default 'recommended',
  chunk_preset text not null default 'recommended',
  order_preset text not null default 'lost-in-middle',
  updated_at timestamptz not null default now()
);

insert into rag_settings (id, top_k_preset, chunk_preset, order_preset)
values (1, 'recommended', 'recommended', 'lost-in-middle')
on conflict (id) do nothing;

create table if not exists rag_documents (
  id text primary key,
  title text not null,
  category text not null,
  body text not null,
  source_url text not null default '',
  writer text not null default '',
  doc_date text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists rag_chunks (
  id text primary key,
  doc_id text not null references rag_documents (id) on delete cascade,
  chunk_index integer not null,
  total_chunks integer not null,
  content text not null,
  embedded_text text not null,
  embedding jsonb not null
);

create index if not exists rag_chunks_doc_id_idx on rag_chunks (doc_id);

create table if not exists rag_meta (
  key text primary key,
  value text not null
);
