# Forecasting: how it is trained, tested and deployed

## What it predicts

- **Race odds** (win, podium, points finish, retirement) for every race still to come.
- **Championship odds** for drivers and constructors, by simulating the races still to come.
- Before qualifying and after qualifying: once a race weekend's qualifying is in (`python -m f1data enrich`), the
  forecast for that race switches to the variant that also uses the grid and the qualifying gap.

## The model

1. **Strengths.** Each driver gets a strength from: the rating engine's driver skill plus car strength; the team's recent
   race pace (the "current car condition"); recent form; and, after qualifying, the grid slot and qualifying gap.
2. **Odds.** A Plackett-Luce model turns strengths into finishing-order odds. Weights are fitted by maximum likelihood on
   past finishing orders. One temperature scale, chosen on the top three places of training races only, sharpens the front.
3. **Retirements.** A per-driver chance from the driver's and the team's recent record, shrunk towards a 10% prior.
4. **Simulation.** Each race is simulated 20,000 times (Gumbel noise on strengths, which is exactly Plackett-Luce).
5. **Title odds.** The remaining races are simulated with one shared shift per team and per driver, so cars can change
   between rounds. The size of that shift is chosen on the tuning seasons.

## How it is tested

- Settings (memory lengths, title uncertainty) are chosen on **2021 to 2023 only**.
- The model is scored on **2024 onward**. Each test season's forecast uses weights fitted on earlier seasons only
  (an expanding window), so nothing from the future leaks in. A unit test checks that features never see their own race.
- Variants are compared on the same races: ratings only, plus recent pace, plus recent form, grid only, and so on.
- Scores: winner log loss (against a random pick), podium Brier score, retirement Brier score, a calibration table,
  and title forecasts against "the points leader wins".

## Retraining and deploying

```bash
cd pipeline && python -m f1data predict      # fit, backtest, publish (about 35 s)
python -m f1data validate                    # probabilities add up, files complete
```

`predict` writes `predictions/{next,championship,review,model}.json`. The scheduled refresh retrains after every new
race. The model card (`model.json`) holds the weights, the settings, the fingerprint of the training data and the scores.

## Honest limits

Retirements are close to unpredictable. Upgrades and damage are invisible until they show up in a race. Sprint points
are not simulated. Weather, safety cars and strategy are part of the uncertainty. The test set is small (about 70 races).

## What the forecast knows, and when

| Published | Uses |
|---|---|
| Before practice (`before_practice`) | ratings, recent race pace and results, championship points, recent qualifying |
| After practice (`after_practice`) | ratings, **this weekend's one-lap pace**, the latest practice session, championship points, recent qualifying |
| After qualifying (`everything_with_quali`) | ratings, grid, qualifying gap, recent race pace and results |

One-lap pace is sprint qualifying when the weekend has one, otherwise each driver's best three practice sectors put
together. `python -m f1data practice` writes it (`practice/{season}_{round}.json`). Inputs were chosen on 2021 to 2023 only.
On 71 test races (2024 to 2026) the forecast after practice picks the winner 34% of the time (28% before this change, 30%
for "the championship leader wins"). After qualifying, extra inputs, recency weighting and fitting on the podium alone were
all tried and made no measurable difference: it picks the winner about as often as "pole wins" (59%), with better odds.

## Driver and car ratings

Two versions, on purpose. `f1data/ratings/model.py` updates race by race and feeds the forecasts. `f1data/ratings/skill.py`
makes the ratings the site shows: one penalised fit over every qualifying session and race, recent ones counting most.

* **Settings** (memory, pull to average, weight of qualifying) are chosen on 2021 to 2023, on teammate battles in races not
  yet seen. Where memory lengths are within one standard error of the best, the shortest is used.
* **Result** on 562 teammate battles from 2024 on: log loss 0.600 (0.619 for the race-by-race version), 67% called right. Over
  every pair of drivers 0.451 against 0.460. On 2026 teammates alone the older version did better.
* **Tried and dropped**: a shared learning curve for rookies made no difference on 2021 to 2023.
* **Ranges**: the fit is repeated on 200 redraws of the races; the site shows the middle 80% of each driver's rank.

## The mystery race

`f1data/predict/rewind.py` writes `predictions/rewind.json`: each race since 2024 as it looked before the start, with the podium
that would have scored most on average under the after-qualifying model (weights from earlier seasons only). It holds no results.

## The simulator against real races

* **Car pace** (`f1data/simpace.py`, `frontend/src/lib/sim/pace.ts`): recent races weigh most, race pace and qualifying are
  mixed, and once a weekend has qualified half of the pace comes from that.
* **Strategies** (`simpace.usual_plans`): what teams ran, weighted towards the circuit, recent seasons and the podium. The
  usual moment of a stop is learned from normal stops only: about a third of stops are taken under a safety car, which nobody
  can plan. Normal stops then come within about 4 laps of it (it was 7 for all stops before).
* **Check**: `cd frontend && npm run sim:backtest` replays real dry races, fits the pace spread, traffic cost and overtaking
  threshold on 2024 (one setting for before and after qualifying), scores 2025 to 2026, and writes
  `src/lib/sim/validation.json`. Copy the fitted numbers into the constants at the top of `src/lib/sim/race.ts`. Set
  `SIM_DATA` to test another published bundle.
* **Safety cars** (`race.ts`, `SC_STOP`): whether a rival takes the cheap stop follows what teams did in all 58 dry-race
  safety cars since 2019, by how worn the tyre was; the field takes about three laps to close up.
* **Sample size** (`montecarlo.ts`, `RUNS`): every panel uses the same number of races and the same luck, so one plan always
  shows one number. Average finish counts only runs the car finished; the retirement chance is shown separately.
* **Result** on 39 races: finishing order off by 2.0 places (2.3 for "finish where you start"), winner picked 67% of the time
  (56% on recent form alone, 72% for pole). With 39 races these shares can move by about 8 points by chance. Circuit tyre
  figures still come from a fit that includes the replayed races, which flatters it slightly.

## The pit window

`f1data/pitwall.py` learns, from the real gaps between cars, what a stop costs at each circuit and when an undercut works;
`frontend/src/lib/pitwindow.ts` uses both in the race lab. Judged on 707 normal stops in 2025 and 2026 with what was known
before each season, the place a car rejoins in is exact 72% of the time and within one place 91%. Under a safety car it was
right one time in five, so those laps are left out. The figures are in `simulator/model.json` (`card.pit_check`).

## Rain

`f1data/weather.py` asks Open-Meteo for the rain over the hours of a race in its last week. The chance shown is the record of
73 races from 2024 to 2026: wet tyres were needed after 5% of forecasts under 0.5 mm, and after most forecasts over 2 mm. It
sets the simulator's chance of rain. It does **not** move the winner odds: flattening them for wet races was tried and made
them slightly worse on unseen races. Open-Meteo is free for non-commercial use and must be credited (it is, in the footer).
A site that earns money needs their paid plan or another source.
