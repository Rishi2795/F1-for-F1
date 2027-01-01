import type { SimModel } from "../../lib/sim/types";
import { DNF_P } from "../../lib/sim/race";
import checked from "../../lib/sim/validation.json";

/** What the simulator is made of: what was measured from real laps, and what is an explicit assumption. */
export function ModelCard({ model }: { model: SimModel }) {
  const c = model.card;
  const gain = c.circuit_terms_gain_pct;
  return (
    <div className="grid gap-8 text-zinc-300 lg:grid-cols-2">
      <div className="space-y-4">
        <h3 className="font-mono text-[11px] uppercase tracking-[0.1em] text-zinc-300">Measured from real races</h3>
        <ul className="list-disc space-y-2 pl-5 text-sm">
          <li>Fitted on <b className="text-white">{c.laps.toLocaleString()}</b> clean green-flag laps from <b className="text-white">{c.races}</b> dry races ({c.seasons[0]}–{c.seasons[c.seasons.length - 1]}) at <b className="text-white">{c.circuits}</b> circuits.</li>
          <li>Each lap is compared with other cars on the same lap of the same race, so fuel burn, track rubbering-in and the car's own pace cancel out. What remains is the tyre: how much a fresh soft or hard gains or loses against a medium, and how many tenths each lap of age costs. Heat is a separate term.</li>
          <li>Each circuit's tyre numbers are pulled toward the all-circuit average with a ridge penalty, so a track with little data does not chase noise.</li>
          <li>Car and driver pace come from recent races and qualifying, the latest counting most. Once a race weekend has qualified, its real grid and the pace it showed are used. Pit-lane loss, safety-car history, rain history and how hard it is to pass come from every published race at the circuit.</li>
          <li>Tested on {c.holdout_races} races held out of the fit: typical error <b className="text-white">{c.rmse_circuit_s.toFixed(2)} s</b> a lap, against {c.rmse_without_tyre_effects_s.toFixed(2)} s with no tyre effects at all{gain != null && gain > 0 ? `; the circuit-specific terms cut it a further ${gain.toFixed(1)}%` : ""}. The rest is traffic and driver noise, which the race adds back as randomness.</li>
          <li>Calibration: with this randomness the fastest driver wins about four races in ten, close to how often it happened in 2026.</li>
        </ul>
      </div>
      <div className="space-y-4">
        <h3 className="font-mono text-[11px] uppercase tracking-[0.1em] text-amber-300">Assumed, not measured</h3>
        <ul className="list-disc space-y-2 pl-5 text-sm">
          <li><b className="text-white">Engine modes.</b> Push is {Math.abs(model.modes_assumed.push.pace_s)} s a lap quicker and wears tyres {Math.round((model.modes_assumed.push.wear - 1) * 100)}% faster; Conserve is {model.modes_assumed.conserve.pace_s} s slower and {Math.round((1 - model.modes_assumed.conserve.wear) * 100)}% gentler. Lap times cannot show this.</li>
          <li><b className="text-white">Beyond the longest run ever seen.</b> {model.cliff_assumed.note}.</li>
          <li><b className="text-white">Rain.</b> Intermediates are measured at about +{Math.round((model.wet.intermediate_penalty ?? 0) * 100)}% a lap from {model.wet.intermediate_races} wet races. Full wets, and how fast each tyre fades as the track dries, are assumed.</li>
          <li><b className="text-white">Traffic and safety cars.</b> Following within 1.5 s costs time and a car must be clearly quicker to get past, more so at circuits where passing is rare; how strong both effects are is fitted against real races. Behind a safety car the field closes to about a second apart over three laps. A stop then costs about 55% of a normal one, or 70% under a virtual safety car, close to what real stops cost.</li>
          <li><b className="text-white">Red flags.</b> The cars line up in running order 0.4 s apart, everyone fits fresh tyres for free, and the restart is a standing start (+2.5 s on the first lap). How often one happens at each circuit comes from its history.</li>
          <li><b className="text-white">The pit wall.</b> It is not a separate trained network. At each lap it copies the live race and plays out the rest of it 28 times for every option (stay out, box for each tyre, or the free change under a red flag), using the same random futures for each option so they compare fairly. Its advice is only as good as this model, and it does not know what will really happen: retirements, safety cars and rain are re-drawn in every try.</li>
          <li><b className="text-white">Other cars</b> follow sensible plans for the circuit and react to rain. Whether they stop under a safety car follows what teams did in every dry-race safety car since 2019, by how worn the tyre was. Retirements are random ({(DNF_P * 100).toFixed(0)}% a car, the {checked.tune_season} rate).</li>
        </ul>
        <h3 className="pt-2 font-mono text-[11px] uppercase tracking-[0.1em] text-zinc-300">Checked against real races</h3>
        <p className="text-sm">
          {checked.after.races} dry races from {checked.test_seasons.join(" and ")} were replayed with their real grids and tyre strategies; car pace came from earlier races and that weekend's qualifying, never from the race itself. The finishing order was off by <b className="text-white">{checked.after.places.toFixed(1)} places</b> a driver; assuming everyone finishes where they started is off by {checked.after.grid_places.toFixed(1)}. It picked the winner <b className="text-white">{Math.round(checked.after.winner_picked * 100)}%</b> of the time ({Math.round(checked.before_qualifying.winner_picked * 100)}% on recent form alone), while the pole sitter won {Math.round(checked.after.pole_won * 100)}%. Use it to compare strategies, not to call results.
        </p>
        {c.plans_check && (
          <p className="text-sm">
            The strategies suggested first are the ones teams really run at each circuit. Predicting {c.plans_check.races} recent dry races from the races before them, the first suggestion used the same tyre types as the winner <b className="text-white">{Math.round(c.plans_check.same_tyres * 100)}%</b> of the time{c.plans_check.stop_laps_off != null && `, and normal stops came within about ${c.plans_check.stop_laps_off.toFixed(0)} laps of the usual moment`}. Stops under a safety car, about a third of all stops, cannot be planned.
          </p>
        )}
        <p className="text-sm text-zinc-400">This is a model for learning how strategy trades off, not a prediction of any real race.</p>
      </div>
    </div>
  );
}
