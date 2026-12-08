import { defineCard } from "borgo-framework";
import { serif } from "@/fonts";
import { seeded } from "@/lib/format";

// The picture a link to this instance shows where it is pasted: the square
// at noon, its name, and the address it is reached at. borgo draws it at
// /og.png, on this server, with fonts.ts's Fraunces, and names it in the
// head of the landing page. Only for an instance lib/origin.ts finds an
// origin for.

const SKY_TOP = "#7fb9d6";
const SKY_BOTTOM = "#d9ecee";
const INK = "#3a2d23";
const ACCENT = "#a44f2b";

// the skyline of components/Skyline.tsx, coloured in place: a card has no
// stylesheet, so every fill is written on its shape
function Village() {
  const ground = 148;
  const count = 22;
  const span = 520 / Math.ceil(count / 2);
  const lit = new Set([0, 1, 3, 4, 7, 8, 12, 15, 18]);
  const houses = Array.from({ length: count }, (_, i) => {
    const next = seeded(i * 7919 + 13);
    const slot = Math.floor(i / 2);
    const center = i % 2 === 0 ? 560 - slot * span - span / 2 : 640 + slot * span + span / 2;
    const w = Math.min(span - 4, 30 + (next() % 24));
    const h = 30 + (next() % 44);
    const roof = 10 + (next() % 10);
    return { i, x: Math.round(center - w / 2), w: Math.round(w), h, roof, tone: next() % 3, tree: next() % 4 === 0 };
  });
  const walls = ["#f1e4cc", "#ead9bc", "#f6ecda"];
  return (
    <svg width="1200" height="160" viewBox="0 0 1200 160">
      <ellipse cx="260" cy="170" rx="420" ry="74" fill="#a9bf9b" />
      <ellipse cx="980" cy="176" rx="460" ry="82" fill="#a9bf9b" />
      <ellipse cx="600" cy="196" rx="760" ry="70" fill="#8ca97f" />
      <rect x="0" y="140" width="1200" height="20" fill="#8ca97f" />
      {houses.map((house) => {
        const top = ground - house.h;
        const cx = Math.round(house.x + house.w / 2 - 4);
        return (
          <g key={house.i}>
            {house.tree && <ellipse cx={house.x - 5.5} cy={ground - 30} rx="6" ry="22" fill="#5f7d54" />}
            <rect x={house.x} y={top} width={house.w} height={house.h} fill={walls[house.tone]} />
            <path d={`M${house.x - 3} ${top + 1} L${house.x + house.w / 2} ${top - house.roof} L${house.x + house.w + 3} ${top + 1} Z`} fill={house.tone === 1 ? "#b4603c" : "#c06b45"} />
            <rect x={cx} y={top + 9} width="8" height="11" rx="1.5" fill={lit.has(house.i) ? "#ffcf6b" : "#7a5643"} />
          </g>
        );
      })}
      <rect x="582" y="40" width="36" height={ground - 40} fill="#f6ecda" />
      <path d="M576 42 L600 8 L624 42 Z" fill="#c06b45" />
      <path d="M591 76 V60 A9 9 0 0 1 609 60 V76 Z" fill="#7a5643" />
      <path d="M595 71 Q595 61 600 61 Q605 61 605 71 Z" fill="#eac15e" />
      <rect x="578" y="80" width="44" height="5" fill="#ead9bc" />
      <circle cx="600" cy="103" r="9.5" fill="#fffcf5" stroke="#7a5643" strokeWidth="2" />
      <path d="M594 148 V132 A6 6 0 0 1 606 132 V148 Z" fill="#7a5643" />
      <rect x="0" y={ground} width="1200" height="12" fill="#d9c9a8" />
    </svg>
  );
}

export function landingCard(origin: string | null) {
  if (!origin) return undefined;
  const host = new URL(origin).host;
  return defineCard({
    origin,
    fonts: [serif],
    alt: `piazza at ${host}: workspace chat you host yourself`,
    render: () => (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          position: "relative",
          backgroundImage: `linear-gradient(${SKY_TOP}, ${SKY_BOTTOM})`,
          fontFamily: serif.family,
          color: INK,
        }}
      >
        <div style={{ position: "absolute", left: 1010, top: 150, width: 92, height: 92, borderRadius: 46, backgroundColor: "#f3c85c", boxShadow: "0 0 70px 30px rgba(243, 200, 92, 0.55)" }} />
        <div style={{ display: "flex", alignItems: "center", padding: "56px 72px 0", fontSize: 34, gap: 16 }}>
          <img src="/logo.svg" width={52} height={52} style={{ borderRadius: 26 }} />
          <span>piazza</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", padding: "40px 72px 0" }}>
          <div style={{ display: "flex", fontSize: 96, lineHeight: 1.02, letterSpacing: -2 }}>Where the village</div>
          <div style={{ display: "flex", fontSize: 96, lineHeight: 1.1, letterSpacing: -2 }}>
            <span style={{ color: ACCENT }}>talks</span>
            <span>.</span>
          </div>
          <div style={{ display: "flex", marginTop: 22, fontSize: 30, color: "#5b4a3d" }}>{host}</div>
        </div>
        <div style={{ position: "absolute", left: 0, bottom: 0, display: "flex" }}>
          <Village />
        </div>
      </div>
    ),
  });
}
