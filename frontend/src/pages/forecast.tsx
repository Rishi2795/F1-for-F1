import { Link } from "react-router-dom";
import { PageHead } from "../components/ui/pagehead";
import { pct } from "../lib/forecast";
import { useApi } from "../hooks/useApi";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { ErrorState, Skeleton } from "../components/ui/states";
import { JumpNav } from "../components/ui/jumpnav";
import { Block } from "../components/race/detail/block";
import { Accuracy } from "../components/forecast/accuracy";
import { RacePanel } from "../components/forecast/racepanel";
import { PossibleStandings } from "../components/forecast/possiblestandings";
import { TitlePanel } from "../components/forecast/titlepanel";
import { TrackRecord } from "../components/forecast/trackrecord";
import type { ForecastModelCard, ForecastReviewRow, NextForecasts, TitleForecast } from "../types/api";

export default function Forecast() {
  useDocumentTitle("Forecast: who wins next?");
  const next = useApi<NextForecasts>("/predictions/next");
  const title = useApi<TitleForecast>("/predictions/championship");
  const review = useApi<ForecastReviewRow[]>("/predictions/review");
  const card = useApi<ForecastModelCard>("/predictions/model");

  const upcoming = next.data?.races[0];
  const favourite = upcoming?.drivers[0];
  const over = next.data !== null && !upcoming; // between seasons: the title is the story, and there is no next race
  const no = (n: number) => `0${over ? (n === 2 ? 1 : n - 2) : n}`; // two sections are not there between seasons
  const champion = title.data?.drivers.find((d) => d.code === title.data?.clinched_driver);

  return (
    <div className="min-h-screen pb-32 pt-10 md:pt-12 text-zinc-300">
      <div className="page space-y-10">
        <PageHead
          align="split"
          kicker="Predict"
          title={over ? "How did the" : "Who wins"}
          accent={over ? "forecast do?" : "next?"}
          intro={over ? "The season is over, so here is how our forecasts did, misses included. New odds appear with the next calendar." : "Odds for every race to come and for both championships, from a model we score in public."}
          aside={
            <div>
              <p className="text-sm text-zinc-400">{upcoming ? upcoming.event_name : champion ? `${title.data?.season} world champion` : "Between seasons"}</p>
              <p className="mt-3 font-serif text-5xl text-white">{favourite ? pct(favourite.win) : champion ? champion.name : "No race yet"}</p>
              <p className="mt-1 text-sm text-zinc-300">{favourite ? `${favourite.name} is the favourite` : "The next forecast appears with the new calendar"}</p>
              <p className="mt-4 text-xs text-zinc-500">
                {next.data && `After round ${next.data.as_of_round} of ${next.data.as_of_season}. `}Probabilities, not promises, and not betting advice.{" "}
                <Link to="/methodology#forecast" className="text-zinc-300 underline underline-offset-4 hover:text-white">How it works</Link>
              </p>
            </div>
          }
        />

        <JumpNav items={[...(over ? [] : [{ id: "next-h", label: "Next race" }]), { id: "title-h", label: over ? "Final table" : "Title race" }, ...(!over && title.data?.drivers.some((d) => d.positions?.length) ? [{ id: "final-h", label: "Final standings" }] : []), { id: "record-h", label: "Track record" }, { id: "accuracy-h", label: "How accurate" }]} />

        {!over && (
        <Block id="next-h" n="01" title="Next" accent="race">
          {next.loading ? <Skeleton className="h-[420px]" /> : next.data ? <RacePanel data={next.data} /> : <ErrorState error={next.error} onRetry={next.reload} subject="forecast" />}
        </Block>
        )}

        <Block id="title-h" n={no(2)} title={over ? "Final" : "Title"} accent={over ? "table" : "race"}>
          {title.loading ? <Skeleton className="h-[420px]" /> : title.data ? <TitlePanel data={title.data} /> : <ErrorState error={title.error} onRetry={title.reload} subject="championship forecast" />}
        </Block>

        {!over && title.data && title.data.drivers.some((d) => d.positions?.length) && (
          <Block id="final-h" n="03" title="Final" accent="standings">
            <PossibleStandings data={title.data} />
          </Block>
        )}

        <Block id="record-h" n={no(4)} title="Track" accent="record">
          {review.loading ? <Skeleton className="h-64" /> : review.data ? <TrackRecord rows={review.data} /> : null}
        </Block>

        <section id="accuracy" className="scroll-mt-20">
          <Block id="accuracy-h" n={no(5)} title="How" accent="accurate">
            {card.loading ? <Skeleton className="h-64" /> : card.data ? <Accuracy card={card.data} /> : null}
          </Block>
        </section>
      </div>
    </div>
  );
}
