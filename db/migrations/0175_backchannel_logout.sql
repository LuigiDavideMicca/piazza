-- 0.9, on borgo 1.5.0: back-channel logout (api/backchannel.go). The
-- provider's session a browser was signed in with - the id token's sid -
-- kept beside the browser's own, so that a logout token naming that
-- session signs out that browser and not every one of the person's. Null
-- for a browser signed in any other way, or by a provider that names none.
alter table sessions add column provider_session text;
create index sessions_provider_session on sessions (provider_session) where provider_session is not null;

-- The logout tokens already taken: one seen again before it runs out is
-- somebody replaying it. Kept in the database, as the SAML assertions
-- are, so that every piazza on it and a restart refuse it; each row goes
-- once its token has run out.
create table oidc_logouts_seen (
    id    text primary key,
    until timestamptz not null
);
create index oidc_logouts_seen_until on oidc_logouts_seen (until);
