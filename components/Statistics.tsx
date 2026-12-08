import type { ReactNode } from "react";
import type { Statistics, StatsPoint } from "@/.borgo/api-types";
import { Icon } from "@/components/bits";
import { fileSize } from "@/lib/format";
import { useLocale, useT, type Translate } from "@/lib/i18n";

// The numbers of a workspace, or of the whole instance, drawn with nothing
// but SVG: each chart is a figure that says what it shows, and the same
// numbers are a table beside it for whoever does not read a picture. A
// count held back - too few people to hide anybody - is drawn as a dashed
// stub and written "fewer than 3", never as a number.

type Scope = "workspace" | "instance";

const W = 640;
const H = 200;
const PAD = { top: 12, right: 12, bottom: 28, left: 52 };

// a round number at or above the largest value: the top line of the chart
function ceiling(n: number) {
  if (n <= 0) return 1;
  const step = 10 ** Math.floor(Math.log10(n));
  for (const f of [1, 2, 2.5, 5, 10]) if (f * step >= n) return f * step;
  return 10 * step;
}

function dayLabel(iso: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

type Series = { label: string; values: (number | null)[]; format: (n: number) => string; kind: "bars" | "line" };

function Chart({ title, note, points, series, least, t }: { title: string; note?: string; points: StatsPoint[]; series: Series; least: string; t: Translate }) {
  const locale = useLocale();
  const values = series.values;
  const top = ceiling(Math.max(0, ...values.map((v) => v ?? 0)));
  const iw = W - PAD.left - PAD.right;
  const ih = H - PAD.top - PAD.bottom;
  const n = Math.max(1, values.length);
  const slot = iw / n;
  const y = (v: number) => PAD.top + ih - (v / top) * ih;
  const x = (i: number) => PAD.left + slot * i + slot / 2;
  const shown = values.filter((v): v is number => v !== null);
  const held = values.filter((v) => v === null).length;
  const sum = shown.reduce((a, b) => a + b, 0);
  const last = shown.length ? shown[shown.length - 1] : 0;
  // what a screen reader is told instead of the picture: the table follows
  const summary =
    series.kind === "line"
      ? t("{title}: {last} at the end of the range, at most {most}.", { title, last: series.format(last), most: series.format(Math.max(0, ...shown)) })
      : t("{title}: {sum} over {n} periods, at most {most} in one.", { title, sum: series.format(sum), n: values.length, most: series.format(Math.max(0, ...shown)) });
  const ticks = [0, top / 2, top];
  const labelEvery = Math.max(1, Math.ceil(n / 6));
  const line = values
    .map((v, i) => (v === null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`))
    .filter(Boolean)
    .join(" ");
  return (
    <figure className="chart">
      <figcaption>
        <strong>{title}</strong>
        {note && <span className="quiet"> · {note}</span>}
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary}>
        {ticks.map((v) => (
          <g key={v} className="chart-grid">
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} />
            <text x={PAD.left - 6} y={y(v) + 4} textAnchor="end">
              {series.format(v)}
            </text>
          </g>
        ))}
        {series.kind === "bars"
          ? values.map((v, i) =>
              v === null ? (
                <rect key={i} className="chart-held" x={x(i) - Math.max(1, slot * 0.35)} y={PAD.top + ih - 3} width={Math.max(2, slot * 0.7)} height={3}>
                  <title>{`${points[i].starts}: ${t("fewer than {n}", { n: least })}`}</title>
                </rect>
              ) : (
                <rect key={i} className="chart-bar" x={x(i) - Math.max(1, slot * 0.35)} y={y(v)} width={Math.max(2, slot * 0.7)} height={Math.max(0, PAD.top + ih - y(v))}>
                  <title>{`${points[i].starts}: ${series.format(v)}`}</title>
                </rect>
              ),
            )
          : line && <polyline className="chart-line" points={line} fill="none" />}
        {values.map((_, i) =>
          i % labelEvery === 0 || i === n - 1 ? (
            <text key={i} className="chart-x" x={x(i)} y={H - 8} textAnchor="middle">
              {dayLabel(points[i].starts, locale)}
            </text>
          ) : null,
        )}
      </svg>
      {held > 0 && <p className="quiet chart-held-note">{t("Dashed: fewer than {n}, held back so that nobody can be picked out.", { n: least })}</p>}
    </figure>
  );
}

export function StatisticsView({ stats, scope, page, exportUrl, keep = {} }: { stats: Statistics; scope: Scope; page: string; exportUrl: string; keep?: Record<string, string> }) {
  const t = useT();
  const locale = useLocale();
  const points = stats.points ?? [];
  const number = (n: number) => new Intl.NumberFormat(locale).format(Math.round(n));
  const bytes = (n: number) => fileSize(Math.round(n));
  const least = String(stats.minCount);
  const shown = (n: number | null | undefined, format = number) => (n === null || n === undefined ? t("fewer than {n}", { n: least }) : format(n));
  const query = (more: Record<string, string>) => new URLSearchParams({ ...keep, from: stats.from, to: stats.to, by: stats.by, ...more }).toString();
  const today = stats.to;
  const back = (days: number) => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - days + 1);
    return d.toISOString().slice(0, 10);
  };
  const presets: [string, string, string][] = [
    [t("30 days"), back(30), "day"],
    [t("90 days"), back(90), "week"],
    [t("A year"), back(365), "week"],
  ];
  const last = points[points.length - 1];
  const people = scope === "instance" ? t("Accounts") : t("Members");
  const charts: { title: string; note?: string; series: Series }[] = [
    { title: t("Messages"), series: { label: t("Messages"), values: points.map((p) => p.messages ?? null), format: number, kind: "bars" } },
    {
      title: t("People who wrote"),
      note: scope === "instance" ? t("each person once, in however many workspaces") : undefined,
      series: { label: t("People who wrote"), values: points.map((p) => p.active ?? null), format: number, kind: "bars" },
    },
    { title: people, series: { label: people, values: points.map((p) => p.members), format: number, kind: "line" } },
    { title: t("Files sent"), series: { label: t("Files sent"), values: points.map((p) => p.files ?? null), format: number, kind: "bars" } },
    { title: t("Size of all files sent"), series: { label: t("Size of all files sent"), values: points.map((p) => p.storageBytes), format: bytes, kind: "line" } },
    { title: t("Voice messages"), series: { label: t("Voice messages"), values: points.map((p) => p.voiceMessages ?? null), format: number, kind: "bars" } },
    { title: t("Calls"), series: { label: t("Calls"), values: points.map((p) => p.calls ?? null), format: number, kind: "bars" } },
  ];
  const tiles: [string, ReactNode][] = [
    [t("Messages"), shown(stats.totals.messages)],
    [t("Files sent"), shown(stats.totals.files)],
    [t("Voice messages"), shown(stats.totals.voiceMessages)],
    [t("Calls"), shown(stats.totals.calls)],
    [people, last ? number(last.members) : "0"],
    [t("Size of all files sent"), last ? bytes(last.storageBytes) : "0 B"],
  ];
  return (
    <div className="statistics">
      {/* keyed by the range shown: a link to another range is a client navigation, and the fields follow it */}
      <form method="get" action={page} className="stats-range" key={`${stats.from}/${stats.to}/${stats.by}`}>
        {Object.entries(keep).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <label className="field">
          <span>{t("From")}</span>
          <input type="date" name="from" defaultValue={stats.from} max={stats.to} required />
        </label>
        <label className="field">
          <span>{t("To")}</span>
          <input type="date" name="to" defaultValue={stats.to} required />
        </label>
        <label className="field">
          <span>{t("By")}</span>
          <select name="by" defaultValue={stats.by}>
            <option value="day">{t("day")}</option>
            <option value="week">{t("week")}</option>
          </select>
        </label>
        <button type="submit" className="button small">
          {t("Show")}
        </button>
        <div className="stats-presets">
          {presets.map(([label, from, by]) => (
            <a key={label} className="ghost" href={`${page}?${new URLSearchParams({ ...keep, from, to: today, by }).toString()}`}>
              {label}
            </a>
          ))}
        </div>
      </form>

      <p className="quiet">
        {t("Counts only: nobody's own messages, no list of who wrote most, nothing that was said. Where fewer than {n} people wrote in a room on a day, nothing of what happened there is shown, and it is left out of every total. Days are in UTC, and counted every hour.", { n: least })}
      </p>

      <dl className="stats-tiles">
        {tiles.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      {points.length === 0 ? (
        <p className="quiet pad">{t("Nothing counted in this range yet. The first count is made within an hour of the start.")}</p>
      ) : (
        <div className="stats-charts">
          {charts.map((c) => (
            <Chart key={c.title} title={c.title} note={c.note} points={points} series={c.series} least={least} t={t} />
          ))}
        </div>
      )}

      {points.length > 0 && (
        <details className="fold stats-table">
          <summary>{t("The same numbers as a table")}</summary>
          <div className="table-wrap">
            <table>
              <caption className="sr-only">{t("By {period}", { period: stats.by === "week" ? t("week") : t("day") })}</caption>
              <thead>
                <tr>
                  <th scope="col">{stats.by === "week" ? t("Week of") : t("Day")}</th>
                  <th scope="col">{t("Messages")}</th>
                  <th scope="col">{t("People who wrote")}</th>
                  <th scope="col">{t("Files sent")}</th>
                  <th scope="col">{t("Voice messages")}</th>
                  <th scope="col">{t("Calls")}</th>
                  <th scope="col">{people}</th>
                  <th scope="col">{scope === "instance" ? t("New accounts") : t("Joined")}</th>
                  <th scope="col">{t("Size of all files sent")}</th>
                </tr>
              </thead>
              <tbody>
                {points.map((p) => (
                  <tr key={p.starts}>
                    <th scope="row">{p.starts}</th>
                    <td>{shown(p.messages)}</td>
                    <td>{shown(p.active)}</td>
                    <td>{shown(p.files)}</td>
                    <td>{shown(p.voiceMessages)}</td>
                    <td>{shown(p.calls)}</td>
                    <td>{number(p.members)}</td>
                    <td>{number(p.joined)}</td>
                    <td>{bytes(p.storageBytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      <section className="panel">
        <h2>{scope === "instance" ? t("By workspace") : t("By room")}</h2>
        <p className="quiet">
          {scope === "instance"
            ? t("The workspaces where something was written in the range, the busiest first.")
            : t("Public rooms by name. Private rooms are counted together, and so are conversations: none of them is named here.")}
        </p>
        {(stats.rooms ?? []).length === 0 ? (
          <p className="quiet">{t("Nothing was written in the range.")}</p>
        ) : (
          <div className="table-wrap">
            <table className="stats-rooms">
              <thead>
                <tr>
                  <th scope="col">{scope === "instance" ? t("Workspace") : t("Room")}</th>
                  <th scope="col">{t("Messages")}</th>
                  <th scope="col">{t("Files sent")}</th>
                </tr>
              </thead>
              <tbody>
                {(stats.rooms ?? []).map((r) => (
                  <tr key={r.id}>
                    <th scope="row">
                      {r.kind === "public" ? `#${r.name || t("a room since deleted")}` : r.kind === "private" ? t("Private rooms, together") : r.kind === "dm" ? t("Conversations, together") : r.name}
                    </th>
                    <td>{shown(r.messages)}</td>
                    <td>{shown(r.files)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="stats-export">
        <a className="button small quiet-button" href={`${exportUrl}?${query({ table: "periods" })}`} download>
          <Icon name="download" size={16} /> {t("Download as CSV")}
        </a>
        <a className="button small quiet-button" href={`${exportUrl}?${query({ table: "rooms" })}`} download>
          <Icon name="download" size={16} /> {scope === "instance" ? t("The workspaces as CSV") : t("The rooms as CSV")}
        </a>
      </p>
    </div>
  );
}
