-- BiblioScan: schema dell'archivio ISBN
-- Da eseguire una volta nel SQL Editor di Supabase (o con la migrazione).

create extension if not exists pg_trgm with schema extensions;

create table if not exists public.books (
  isbn               text primary key,          -- ISBN-13 normalizzato (solo cifre)
  title              text not null,
  subtitle           text,
  authors            text,
  publisher          text,
  year               text,
  language           text,
  page_count         integer,
  categories         text,
  description        text,
  cover_url          text,
  source             text,                      -- google_books | open_library | manual | import
  new_price          numeric(10,2),             -- prezzo di listino, se noto
  new_price_currency text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index if not exists books_title_trgm   on public.books using gin (title   extensions.gin_trgm_ops);
create index if not exists books_authors_trgm on public.books using gin (authors extensions.gin_trgm_ops);
create index if not exists books_updated_idx  on public.books (updated_at desc);

-- Storico dei controlli prezzo (uno per ogni volta che si cerca il prezzo di un libro)
create table if not exists public.price_snapshots (
  id            bigserial primary key,
  isbn          text not null references public.books(isbn) on delete cascade,
  source        text not null default 'ebay',
  n_used        integer,
  n_new         integer,
  min_used      numeric(10,2),
  median_used   numeric(10,2),
  max_used      numeric(10,2),
  median_new    numeric(10,2),
  currency      text,
  checked_at    timestamptz not null default now()
);

create index if not exists price_snapshots_isbn_idx on public.price_snapshots (isbn, checked_at desc);

-- Sicurezza: RLS attiva e nessuna policy => l'accesso pubblico (chiave anon) è bloccato.
-- Le funzioni serverless usano la service role key, che bypassa la RLS.
alter table public.books           enable row level security;
alter table public.price_snapshots enable row level security;
