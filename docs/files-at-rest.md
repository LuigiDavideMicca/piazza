# Files at rest

From 0.8, an instance with a `DATA_KEY` keeps its files sealed where they are kept, on the disk or in the bucket: whoever gets hold of the volume, a snapshot of the machine, the bucket or a tarball of the files, and not the key, has random bytes and their sizes. This page says what is sealed, how, how to turn it on and change the key, and - as plainly - what it does not hide.

## What is sealed

Everything piazza keeps in `UPLOAD_DIR` or in the bucket:

- attachments, voice messages included, and the small copies of pictures;
- faces (profile pictures) and a workspace's emoji;
- the files a [legal hold](retention-and-holds.md) keeps after their message was deleted;
- the words read out of pdfs, documents and text files for [search inside files](search.md#inside-files), which are in the database: kept sealed there, and indexed by blind numbers (below).

A file is sealed as it is written and opened as it is read; nobody who uses piazza sees any difference, and a download, a range of a video, a picture and an export are what they were.

## How

Envelope encryption, with the constructions age and Tink use, and the key derivation piazza already used for the [secrets in the database](configuration.md#the-key-to-what-the-database-keeps-sealed):

- **A key for each file.** Every file is sealed with a key of its own, 256 random bits, made when the file is written and kept only at the head of the file, itself sealed.
- **Under a key derived from `DATA_KEY`.** The file's key is sealed with AES-256-GCM under a key derived from `DATA_KEY` with HKDF-SHA256 (RFC 5869), under a label of its own: it is not the key the database's secrets are sealed with, nor the key of the words' index. The name the file is kept under is sealed with it, so a file copied over another one's name does not open there.
- **In pieces of 64 KiB.** The file itself is sealed with its key, AES-256-GCM, a piece at a time, in the STREAM construction (Hoang, Reyhanitabar, Rogaway and Vizár, 2015): each piece's nonce is its number and whether it is the last. A piece changed, moved, dropped or repeated does not open, and neither does a file cut short. A range - a video skipped through - reads and opens only the pieces it touches.
- **Random nonces under `DATA_KEY`'s key, one for each file**: NIST SP 800-38D (§8.3) bounds a key used with random 96-bit nonces to 2^32 of them, four billion files. A file's own key seals that file and nothing else, so its counter never repeats.

A file kept as it came, from before 0.8, is read as it is: the two kinds sit side by side while one becomes the other. `sealed/files.go` is the whole format, `storage/sealed.go` the store in front of the disk or the bucket.

**A plain file is never taken for a sealed one.** A sealed file begins with eight bytes of its own, and anybody can upload a file that begins with them too - a sealed file copied from another server, or one made to. From 0.9, a file written plain that begins with them is written behind a head of nine bytes that says it is plain, and read back without it: whether a file is sealed is decided by what the store wrote, never guessed from what somebody sent. Such a file reads, downloads and plays as it was sent on a server without a key, and is sealed by the pass like any other when a key is set. One written plain by 0.8 that happened to begin with those bytes cannot be told from a sealed one, as it could not then, and is the only file it breaks.

**Only a `DATA_KEY` seals files**, set in `.env` or read from a file (below). The key piazza derives from `SESSION_SECRET` on an instance without one seals the database's secrets and never a file: it is replaced when the cookies' key is, and the files would go with it. Such an instance keeps its files as they come and says so in the log at each start, and in `/admin`.

## Turning it on

A new instance from `deploy/install.sh` has a `DATA_KEY` already, and seals from its first file.

On one that runs without, add the key and start again:

```bash
echo "DATA_KEY=$(openssl rand -base64 32)" >> .env
docker compose up -d
```

Nothing stops. New files are sealed at once; the ones already there are sealed by a pass that runs behind the app, as a job on the work queue (kind `seal-files`, one at a time, 25 files a run): each file is read, sealed, and written back under its name, whole or not at all. The app reads each file whichever way it is kept, so nobody waits for the pass. The log says where it got to - `piazza: files at rest: attachments done for key 1a2b3c4d: 1532 sealed that were kept as they came ...` - for each kind of file, and `/admin` says *Files at rest: sealed with key 1a2b3c4d*, and *what was kept before is being sealed* until the pass is through. A stop in the middle is taken up where it was at the next start. A start without the key writes files plain again, and forgets how far the pass got: the next start with a key looks at every file once more.

**Keep the key with the backups' key, not with the backups.** From now on the files open with it and with nothing else: lose `DATA_KEY` and the files are lost, as the database's secrets are. Copy `.env` (or the key file) to where the backups are not, once and whenever it changes.

## The key in a file

`.env` is read into the app's environment, and an environment is shown by `docker inspect`, kept by a crash report, and given to every process the app starts. OWASP's advice is to keep a key out of it. `DATA_KEY_FILE` names a file instead: a secret mounted into the container, read once at start.

```yaml
# docker-compose.override.yml, beside docker-compose.yml
services:
  app:
    environment:
      DATA_KEY_FILE: /run/secrets/piazza_data_key
    secrets:
      - piazza_data_key
secrets:
  piazza_data_key:
    file: ./secrets/piazza_data_key
```

```bash
mkdir -p secrets && openssl rand -base64 32 > secrets/piazza_data_key
# the container runs as uid 1000: the file is its to read, and nobody else's
sudo chown 1000 secrets/piazza_data_key && chmod 400 secrets/piazza_data_key
```

Move an existing `DATA_KEY` into the file and take it out of `.env`: both set stops the boot, so that which one seals is never a guess. The file's first line is the key; each line after it is a previous key, as `DATA_KEY_PREVIOUS` is. A file other accounts of the machine may read is said in the log, not refused. A file mounted this way is still on the server's disk: it keeps the key out of the environment, not out of the machine.

## Changing the key

Because it leaked, because somebody who knew it left, or because it is time:

1. Make a new one: `openssl rand -base64 32`.
2. In one change, move the current key to `DATA_KEY_PREVIOUS` (or to the second line of the key file) and set the new one.
3. `docker compose up -d`. The database's secrets are sealed again with the new key as the app starts; the files by the pass, behind it, as above. Each file is opened with the old key and **sealed anew**: a new key of its own, under the new `DATA_KEY` - not only its key wrapped again, so that a file's key that was read while the old one was known is no use on what is kept now.
4. Take the previous key out once `/admin` says *sealed with key ...* without *being sealed* - the security log says *every file kept before is sealed now* - and no line of the log says a file `cannot be opened`. Backups taken before step 3 still need the old key: keep it for as long as you keep them.

A key that leaked together with a copy of the files has given those files away: changing the key does not take that back.

Each of these is a line of the [security log](security-log.md), read by the instance's admins: sealing turned on, with the key's name; the key changed, from which to which; the pass through for a key, with how many files it sealed, sealed again and could not open - the moment the previous key may go; and files kept plain again. Never a key, only its eight-digit name.

## Going back

`piazza unseal-files` writes every sealed file back as it came, and keeps the words read out of files readable again, as an instance without a key keeps them, so that the key can be dropped without a backup from before 0.8:

1. In one change of `.env`, move `DATA_KEY` to `DATA_KEY_PREVIOUS` - with a key file, take `DATA_KEY_FILE` out and put its lines, comma separated, in `DATA_KEY_PREVIOUS`, since the first line of a key file always seals: the key then opens what it sealed and seals nothing new. `docker compose up -d`. The app writes new files plain from now on, and reads both kinds.
2. `docker compose run --rm app ./dist/api unseal-files`. Each file is opened and written back whole or not at all, while the app goes on working; one already plain is passed over, and one no key opens is named in the output and left as it is. At the end the database's secrets are sealed again with the key derived from `SESSION_SECRET`, as the app's start would, and the security log says it was done. Run it again as often as needed: it ends with *nothing kept here needs DATA_KEY any more* when nothing does.
3. Take the key out of `DATA_KEY_PREVIOUS` at the next change of `.env`. Backups taken while it sealed still need it: keep it for as long as you keep them.

Refused while a `DATA_KEY` still seals - the app beside it would seal every file again - and without any `DATA_KEY` to open them with. An older piazza, before 0.8, then reads every file; one that was uploaded beginning with the eight bytes a sealed file begins with is the exception (above), and reads with its nine-byte head in front.

## Moving the files to a bucket

`piazza move-files` copies the files as they are kept: sealed ones stay sealed, under the same names, and open in the bucket with the same key. [Files in a bucket](self-hosting.md#files-in-a-bucket).

## What the server still sees

Sealing at rest protects files where they lie. It does not hide them from the server that serves them, and it does not reach everything:

- **The running server holds the key.** It opens a file to send it to whoever may see it, so the server - and whoever controls it: the operator, somebody who breaks into it, a host that reads its memory - can read every file. This is not end-to-end encryption, and piazza does not say it is.
- **The database is not sealed by this.** Message bodies, file names, their types, sizes, the size of a picture and the wave of a voice message, who sent what, where and when, are rows in Postgres, as they were. PostgreSQL 18 has no encryption of its own for the data at rest; that is the disk's to do (LUKS, or the provider's encrypted volumes), and the [database's secrets](configuration.md#the-key-to-what-the-database-keeps-sealed) are sealed one by one.
- **Sizes.** A sealed file is 73 bytes and 16 bytes for each 64 KiB longer than the file: its size is all but told. A bucket's provider sees the sizes, when each file is written and how often it is read.
- **The words' index.** The words read out of a file are kept sealed, but search must find them without opening every file, so the index keeps, for each character and each pair of neighbouring characters, a number made with a key: HMAC-SHA256 under a key derived from `DATA_KEY`, cut to 32 bits. It is a blind index, not encryption. The same pair is the same number in every file: somebody with the database can count the numbers, see which files share them, and, from how often each comes, guess pairs and then words, as the research on searchable encryption shows (Islam, Kuzu and Kantarcioglu, NDSS 2012; Cash, Grubbs, Perry and Ristenpart, CCS 2015; Naveed, Kamara and Wright, CCS 2015). It keeps the words out of a dump read as it is, and no more. `FILE_SEARCH=off` keeps no words and no index at all.
- **In flight, briefly.** An upload of more than 8 MB is held in the system's temporary folder while it is received (borgo's form reader spills it there), before it is sealed; a workspace archive being imported waits in the transfers' folder as it was uploaded until it is read, and its files are unpacked into the temporary folder one at a time; and while the pass seals a file kept as it came, it copies it there first. Each is removed when it is done, in seconds. An export, once prepared, waits as a plain zip in the transfers' folder until it is downloaded, for a day at most.
- **The nightly profile's copies.** `docker compose --profile backup` writes a dump and a tarball into `./backups` on the same machine. From 0.9 they are sealed, as `deploy/backup.sh` [seals both](self-hosting.md#backups), where `BACKUP_RECIPIENTS` or `BACKUP_PASSPHRASE_FILE` is set; without either the dump is as plain as the database and the files in the tarball as sealed as they are on the volume. The plain copies the profile wrote before 0.9 stay until they are deleted by hand.
- **An older piazza does not read them.** A version before 0.8 started on sealed files shows none of them. Going back is `piazza unseal-files` first ([above](#going-back)), or a backup from before.

## What it costs

AES-GCM, with the instructions processors have for it: on one core of a laptop of 2021, sealing runs at some 800 MB a second and opening at 1.1 GB (`go test ./sealed -bench .`), more than a disk or a network gives a chat server. A sealed file is 0.03% larger. The pass reads and writes every file once, a few at a time, when it is turned on and when the key changes.
