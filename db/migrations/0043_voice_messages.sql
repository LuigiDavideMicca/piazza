-- 0.7: a message said into the microphone is a file like any other - kept
-- where the files are, held to MAX_UPLOAD_MB and MAX_STORAGE_MB, swept by
-- retention, read by whoever may read its room - and two things more,
-- written by the browser that recorded it and checked by the api
-- (api/voicemessages.go):
--
-- voice_ms is how long it lasts, in milliseconds: what the player says
-- before a byte of it is loaded, since a recording made in a browser often
-- does not say it itself. Not null is what makes a file a voice message.
--
-- wave is its shape: up to 64 bars, each a letter of base64url standing for
-- a loudness from 0 to 63. Not a byte of the sound is in it.
alter table attachments
    add column voice_ms integer check (voice_ms > 0 and voice_ms <= 1800000 + 5000),
    add column wave     text check (wave ~ '^[A-Za-z0-9_-]{1,64}$'),
    add constraint attachments_wave_voice check (wave is null or voice_ms is not null);
