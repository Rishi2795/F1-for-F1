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

## The simulator against real races

* **Car pace** (`f1data/simpace.py`, `frontend/src/lib/sim/pace.ts`): recent races weigh most, race pace and qualifying are
  mixed, and once a weekend has qualified half of the pace comes from that.
* **Strategies** (`simpace.usual_plans`): what teams ran, weighted towards the circuit, recent seasons and the podium. The
  timing of a stop is the usual one; it is no more accurate than an even split (about 7 laps off), so it is a starting point.
* **Check**: `cd frontend && npm run sim:backtest` replays real dry races, fits the pace spread, traffic cost and overtaking
  threshold on 2024 (one setting for before and after qualifying), scores 2025 to 2026, and writes
  `src/lib/sim/validation.json`. Copy the fitted numbers into the constants at the top of `src/lib/sim/race.ts`. Set
  `SIM_DATA` to test another published bundle.
* **Result** on 39 races: finishing order off by 2.0 places (2.3 for "finish where you start"), winner picked 67% of the time
  (62% on recent form alone, 72% for pole). With 39 races these shares can move by about 8 points by chance. Circuit tyre
  figures still come from a fit that includes the replayed races, which flatters it slightly.
