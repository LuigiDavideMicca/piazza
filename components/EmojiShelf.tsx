import { apiFetch, revalidate } from "borgo-framework";
import { useState } from "react";
import { ConfirmButton } from "@/components/bits";
import { useFrame } from "@/components/Shell";
import { parts, refused, useT } from "@/lib/i18n";

// The workspace's own emoji, kept by its admins, or by every member where
// the workspace says so: a small picture and the name it is typed by. An
// admin removes any; whoever else may add them takes back their own.
export function EmojiShelf() {
  const t = useT();
  const { view, me } = useFrame();
  const admin = view.workspace.role === "owner" || view.workspace.role === "admin";
  const [name, setName] = useState("");
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const base = `/api/w/${view.workspace.slug}/emoji`;
  const pictures = view.emoji ?? [];

  const add = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setSaid("");
    const form = new FormData();
    form.set("name", name.trim().toLowerCase());
    form.set("file", file);
    try {
      const res = await apiFetch(base, { method: "POST", body: form });
      if (res.ok) {
        setName("");
        revalidate();
      } else setSaid((await res.json().catch(() => null))?.error ?? (res.status === 413 ? "that picture is over 256 KB" : "that did not work"));
    } catch {
      setSaid("the connection dropped");
    }
    setBusy(false);
  };
  const remove = async (which: string) => {
    const res = await apiFetch(`${base}/${encodeURIComponent(which)}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) revalidate();
    else setSaid("could not remove it");
  };

  return (
    <section className="panel">
      <h2>{t("Its own emoji")}</h2>
      <p className="quiet">
        {parts(t("Small pictures this workspace types as {name} in a message. Up to 200, each a png, jpeg, webp or gif under 256 KB."), { name: <code>:name:</code> })}
      </p>
      {pictures.length > 0 && (
        <ul className="emoji-shelf">
          {pictures.map((e) => (
            <li key={e.name}>
              <img src={e.url} alt="" width={28} height={28} loading="lazy" /> <code>:{e.name}:</code>
              {(admin || e.by === me.userId) && (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    remove(e.name);
                  }}
                >
                  <ConfirmButton sure={t("yes, remove {name}", { name: `:${e.name}:` })}>{t("remove")}</ConfirmButton>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="stack inline">
        <label className="field">
          <span>{t("Name")}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="shipit" maxLength={30} pattern="[a-z0-9][a-z0-9_+\-]{1,29}" />
        </label>
        <label className={`button${name.trim().length < 2 || busy ? " disabled" : ""}`}>
          {busy ? t("adding…") : t("Choose its picture")}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            hidden
            disabled={name.trim().length < 2 || busy}
            onChange={(e) => {
              add(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {said && (
        <p className="error" role="alert">
          {refused(t, said)}
        </p>
      )}
    </section>
  );
}
