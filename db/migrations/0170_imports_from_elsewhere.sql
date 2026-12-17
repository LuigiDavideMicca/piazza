-- 0.9: a workspace brought in from Mattermost's bulk export or from
-- DiscordChatExporter's JSON, beside piazza's own archive and Slack's export
-- (api/import.go). An export of either may hold several teams or servers:
-- team is the one its owner named, '' for the first (Mattermost) or the one
-- with the most channels (Discord).
alter table transfers drop constraint transfers_kind_check;
alter table transfers add constraint transfers_kind_check check (kind in ('export', 'import', 'slack', 'mattermost', 'discord'));
alter table transfers add column team text not null default '' check (char_length(team) <= 80);
