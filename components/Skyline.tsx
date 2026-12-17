import { seeded } from "@/lib/format";

export type Villager = { id: number; name: string; online: boolean };

const WIDTH = 1200;
const GROUND = 148;
const MIN_HOUSES = 12;
const MAX_HOUSES = 28;

// The borgo on the horizon of every page: one house per person, and the
// window is lit while they are here. Drawn from integers alone, so the server
// and the browser draw the same village.
export function Skyline({ people, ringing = false }: { people: Villager[]; ringing?: boolean }) {
  const count = Math.min(MAX_HOUSES, Math.max(MIN_HOUSES, people.length));
  const perSide = Math.ceil(count / 2);
  const span = 520 / perSide;
  const houses = Array.from({ length: count }, (_, i) => {
    const next = seeded(i * 7919 + 13);
    const side = i % 2;
    const slot = Math.floor(i / 2);
    // nearest the campanile first, so a small workspace gathers around it
    const center = side === 0 ? 560 - slot * span - span / 2 : 640 + slot * span + span / 2;
    const w = Math.min(span - 4, 30 + (next() % 24));
    const h = 30 + (next() % 44);
    const roof = 10 + (next() % 10);
    return { i, x: Math.round(center - w / 2), w: Math.round(w), h, roof, tone: next() % 3, tree: next() % 4 === 0, person: people[i] };
  });

  return (
    <svg
      className={ringing ? "skyline ringing" : "skyline"}
      viewBox={`0 0 ${WIDTH} 160`}
      preserveAspectRatio="xMidYMax meet"
      // a picture of what the page says in words beside it ("{n} in the
      // square"): a screen reader is not read a village of houses
      aria-hidden="true"
      focusable="false"
    >
      {/* wider than the viewBox on purpose: on a screen wider than the village the land goes on */}
      <ellipse className="hill hill-far" cx="-900" cy="182" rx="700" ry="80" />
      <ellipse className="hill hill-far" cx="260" cy="170" rx="420" ry="74" />
      <ellipse className="hill hill-far" cx="980" cy="176" rx="460" ry="82" />
      <ellipse className="hill hill-far" cx="2100" cy="182" rx="700" ry="84" />
      <ellipse className="hill hill-near" cx="600" cy="196" rx="760" ry="70" />
      <rect className="hill hill-near" x="-4000" y="140" width="9200" height="20" />

      {houses.map((house) => {
        const top = GROUND - house.h;
        const lit = house.person?.online ?? false;
        return (
          <g key={house.i} className={`house tone-${house.tone}`}>
            {house.tree && (
              <>
                <rect className="trunk" x={house.x - 7} y={GROUND - 10} width="3" height="10" />
                <ellipse className="cypress" cx={house.x - 5.5} cy={GROUND - 30} rx="6" ry="22" />
              </>
            )}
            <rect className="wall" x={house.x} y={top} width={house.w} height={house.h} />
            <path className="roof" d={`M${house.x - 3} ${top + 1} L${house.x + house.w / 2} ${top - house.roof} L${house.x + house.w + 3} ${top + 1} Z`} />
            <rect
              className={lit ? "window lit" : house.person ? "window" : "window empty"}
              x={Math.round(house.x + house.w / 2 - 4)}
              y={top + 9}
              width="8"
              height="11"
              rx="1.5"
            >
              {house.person && <title>{`${house.person.name}${lit ? " is here" : ""}`}</title>}
            </rect>
            {house.h > 52 && <rect className="window empty" x={Math.round(house.x + house.w / 2 - 4)} y={top + 30} width="8" height="11" rx="1.5" />}
          </g>
        );
      })}

      <g className="campanile">
        <rect className="wall" x="582" y="40" width="36" height={GROUND - 40} />
        <path className="roof" d="M576 42 L600 8 L624 42 Z" />
        <path className="belfry" d="M591 76 V60 A9 9 0 0 1 609 60 V76 Z" />
        <g className="bell">
          <path d="M595 71 Q595 61 600 61 Q605 61 605 71 Z" />
          <circle cx="600" cy="72.5" r="1.6" />
        </g>
        <rect className="ledge" x="578" y="80" width="44" height="5" />
        <circle className="clock" cx="600" cy="103" r="9.5" />
        <line className="hand hand-hour" x1="600" y1="103" x2="600" y2="97.5" />
        <line className="hand hand-minute" x1="600" y1="103" x2="600" y2="95" />
        <path className="door" d="M594 148 V132 A6 6 0 0 1 606 132 V148 Z" />
      </g>

      <rect className="ground" x="-4000" y={GROUND} width="9200" height="12" />
    </svg>
  );
}

// the sky behind it: the sun or the moon rides the arc phase.js computes
export function Sky() {
  return (
    <div className="sky" aria-hidden="true">
      <div className="stars" />
      <div className="orb" />
      <div className="cloud cloud-a" />
      <div className="cloud cloud-b" />
    </div>
  );
}
