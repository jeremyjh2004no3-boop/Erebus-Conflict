import { X } from 'lucide-react';

interface TutorialModalProps {
  onClose: () => void;
}

export function TutorialModal({ onClose }: TutorialModalProps) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4">
      <div className="hud-panel-strong max-w-2xl w-full p-6 text-slate-200 max-h-[85vh] overflow-y-auto hud-scroll">
        <div className="flex items-center justify-between border-b border-slate-700/70 pb-3 mb-4">
          <h2 className="text-lg font-bold uppercase tracking-wider text-slate-50">
            Command Reference
          </h2>
          <button
            type="button"
            aria-label="Close tutorial"
            onClick={onClose}
            className="hud-btn p-1.5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs leading-relaxed">
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-widest text-amber-300">
              System Map Controls (Select vs. Move)
            </h3>
            <p className="text-slate-300">
              <strong>Click planet or moon:</strong> Inspects only — never moves a fleet automatically.<br />
              <strong>Double-click planet:</strong> Zooms close to inspect bound moons.<br />
              <strong>Move Fleet:</strong> Select a fleet marker (or from the sidebar), optionally uncheck ships to split your fleet, click <strong>Move Fleet</strong>, choose a highlighted destination to preview the route &amp; ETA, then press <strong>Confirm Move</strong> (Esc cancels).<br />
              <strong>Recall Fleet:</strong> Reverses an in-transit fleet mid-lane.
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-widest text-sky-300">
              Naval Tactics &amp; Fire Arcs
            </h3>
            <p className="text-slate-300">
              Selected warships display <strong>weapon range</strong>, <strong>sensor range</strong>, <strong>broadside</strong> &amp; <strong>spinal fire arcs</strong>, and their vulnerable aft engine blind spot.<br />
              <strong>Formations:</strong> Line of Battle (broadside power), Wedge (breakthrough), Screen (escorts ring carriers). Fleets cruise at the slowest ship&apos;s speed.<br />
              <strong>Crossing the T:</strong> Broadsiding an enemy column&apos;s bow gives full fire while they can only return forward guns. Rear hits cripple engines.<br />
              <strong>Sensors:</strong> Distant contacts appear as <strong>?</strong> until scouts identify them for long-range firing.
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-widest text-emerald-300">
              Moons, Economy &amp; Tech Tree
            </h3>
            <p className="text-slate-300">
              Every planet has <strong>1–3 bound moons</strong> (Mining, Habitat, Refinery, Listening Post, Shipwright). Raiding or capturing a moon strips that bonus from its parent world.<br />
              All fleets consume <strong>Upkeep</strong> and require <strong>Credits + Alloys</strong>. Treasury never drops below 0 — construction pauses if upkeep outpaces income.<br />
              Advanced cruisers, destroyers, carriers, and dreadnoughts start <strong>locked</strong> inside the <strong>Tech Tree</strong>.
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-widest text-slate-200">
              Tactical Battle Controls
            </h3>
            <p className="text-slate-300">
              <strong>Left-click / Drag:</strong> Select ships or drag-box a fleet.<br />
              <strong>Right-click:</strong> Move in formation slots or focus-attack an enemy.<br />
              <strong>Right-drag / Wheel:</strong> Orbit and zoom 3D battlefield.<br />
              <strong>Hotkeys:</strong> WASD/Arrows Pan · 1 Move · 2 Attack · 3 Defend · 4 Escort · 5 Retreat · 6 Wings · 7–9 Formations · F Focus · Space Pause · Ctrl+1–9 / Shift+1–9 Groups.
            </p>
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-slate-800 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="hud-btn px-5 py-2 text-xs font-semibold uppercase tracking-wider cursor-pointer"
          >
            Resume Command
          </button>
        </div>
      </div>
    </div>
  );
}
