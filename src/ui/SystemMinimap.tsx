import type { CampaignState } from '../data/types';
import { GALAXY_SECTORS, getSectorSystemPos, SECTOR_BY_ID } from '../data/galaxy';

interface SystemMinimapProps {
  campaign: CampaignState;
  targetingFleetId: string | null;
  onFocusSector: (sectorId: string) => void;
}

const SIZE = 168;
const PAD = 14;
const WORLD_SPAN = 555; // covers roughly -520..+520 across all 46 worlds

function mapCoord(x: number, z: number) {
  const half = (SIZE - PAD * 2) / 2;
  const cx = SIZE / 2 + (x / WORLD_SPAN) * half;
  const cy = SIZE / 2 + (z / WORLD_SPAN) * half;
  return { cx, cy };
}

export function SystemMinimap({ campaign, targetingFleetId, onFocusSector }: SystemMinimapProps) {
  const pf = campaign.playerFaction;
  const drawnEdges = new Set<string>();

  const targetFleet = targetingFleetId
    ? campaign.fleets.find((f) => f.id === targetingFleetId)
    : null;
  const targetOriginNeighbors = targetFleet && !targetFleet.movingToSectorId
    ? new Set(SECTOR_BY_ID[targetFleet.sectorId]?.neighbors ?? [])
    : new Set<string>();

  return (
    <div className="border border-slate-700/80 bg-[#060b14]/90 p-1.5 select-none">
      <svg
        width={SIZE}
        height={SIZE}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="block"
        aria-label="Star system minimap"
      >
        {/* Orbital rings */}
        {[28, 52, 72].map((r) => (
          <circle
            key={r}
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={r}
            fill="none"
            stroke="rgba(100,116,139,0.2)"
            strokeWidth={0.75}
            strokeDasharray="2 3"
          />
        ))}

        {/* Hyperlane edges */}
        {GALAXY_SECTORS.map((sec) => {
          const p1 = getSectorSystemPos(sec.id);
          const a = mapCoord(p1.x, p1.z);
          return sec.neighbors.map((nid) => {
            const key = sec.id < nid ? `${sec.id}_${nid}` : `${nid}_${sec.id}`;
            if (drawnEdges.has(key)) return null;
            drawnEdges.add(key);
            const p2 = getSectorSystemPos(nid);
            const b = mapCoord(p2.x, p2.z);
            const isHighlighted =
              targetFleet &&
              ((targetFleet.sectorId === sec.id && targetOriginNeighbors.has(nid)) ||
                (targetFleet.sectorId === nid && targetOriginNeighbors.has(sec.id)));
            return (
              <line
                key={key}
                x1={a.cx}
                y1={a.cy}
                x2={b.cx}
                y2={b.cy}
                stroke={isHighlighted ? '#34d399' : 'rgba(100,116,139,0.38)'}
                strokeWidth={isHighlighted ? 1.6 : 0.85}
              />
            );
          });
        })}

        {/* Central Star */}
        <circle cx={SIZE / 2} cy={SIZE / 2} r={4.2} fill="#ffd57a" />
        <circle cx={SIZE / 2} cy={SIZE / 2} r={7.5} fill="rgba(255,196,90,0.2)" />

        {/* Sector Nodes */}
        {GALAXY_SECTORS.map((sec) => {
          const pos = getSectorSystemPos(sec.id);
          const { cx, cy } = mapCoord(pos.x, pos.z);
          const state = campaign.sectors[sec.id];
          const isSelected = campaign.selectedSectorId === sec.id;
          const isValidTarget = targetOriginNeighbors.has(sec.id);
          const color =
            state?.owner === 'thanaric'
              ? '#e05a47'
              : state?.owner === 'vantex'
                ? '#38bdf8'
                : '#64748b';
          const hasPlayerFleet = campaign.fleets.some(
            (f) => f.faction === pf && f.sectorId === sec.id && !f.movingToSectorId && f.ships.length > 0
          );
          const hasEnemyFleet = campaign.fleets.some(
            (f) => f.faction !== pf && f.sectorId === sec.id && !f.movingToSectorId && f.ships.length > 0
          );
          return (
            <g
              key={sec.id}
              onClick={() => onFocusSector(sec.id)}
              className="cursor-pointer"
            >
              {isSelected && (
                <circle cx={cx} cy={cy} r={5.0} fill="none" stroke="#ffffff" strokeWidth={1.1} />
              )}
              {isValidTarget && (
                <circle cx={cx} cy={cy} r={4.4} fill="none" stroke="#34d399" strokeWidth={1.0} />
              )}
              <circle cx={cx} cy={cy} r={2.35} fill={color} stroke="#0a0f18" strokeWidth={0.65} />
              {hasPlayerFleet && (
                <circle cx={cx - 3.2} cy={cy - 3.2} r={1.45} fill="#fde047" />
              )}
              {hasEnemyFleet && (
                <circle cx={cx + 3.2} cy={cy - 3.2} r={1.45} fill="#f87171" />
              )}
            </g>
          );
        })}

        {/* Moving Fleet Markers */}
        {campaign.fleets
          .filter((f) => Boolean(f.movingToSectorId))
          .map((f) => {
            const origin = getSectorSystemPos(f.originSectorId ?? f.sectorId);
            const dest = getSectorSystemPos(f.movingToSectorId!);
            const t = Math.max(0, Math.min(1, f.travelProgress));
            const mx = origin.x + (dest.x - origin.x) * t;
            const mz = origin.z + (dest.z - origin.z) * t;
            const { cx, cy } = mapCoord(mx, mz);
            return (
              <rect
                key={f.id}
                x={cx - 2}
                y={cy - 2}
                width={4}
                height={4}
                transform={`rotate(45 ${cx} ${cy})`}
                fill={f.faction === pf ? '#fde047' : '#ef4444'}
                stroke="#000"
                strokeWidth={0.5}
              />
            );
          })}
      </svg>
      <div className="flex items-center justify-between px-1 pt-1 text-[9px] font-mono-hud uppercase tracking-wider text-slate-400">
        <span>System Map</span>
        <span>Click to focus</span>
      </div>
    </div>
  );
}
