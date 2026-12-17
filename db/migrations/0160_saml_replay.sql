-- 0.9: the assertions of a SAML identity provider already used to sign
-- somebody in (api/saml.go). An assertion is good once: one seen again
-- before it runs out is somebody replaying it. Kept in the database, not in
-- the process, so that a restart does not forget them; each row goes once
-- its assertion has run out, since none can be used after that anyway.
create table saml_assertions_seen (
    id    text primary key,
    until timestamptz not null
);
create index saml_assertions_seen_until on saml_assertions_seen (until);

-- An answer of the provider that checked out, waiting for the browser that
-- asked for it. The provider posts the answer from its own page, and a
-- browser sends no cookie of piazza's with a post from another site: the
-- answer is checked and kept here, under a random token, and the browser is
-- sent on to piazza's own address with it, where its cookie says whether
-- it is the browser that began the sign-in. Five minutes, and once.
create table saml_pending (
    token      text primary key,
    request_id text not null,
    person     jsonb not null,
    expires_at timestamptz not null
);
create index saml_pending_expires on saml_pending (expires_at);
