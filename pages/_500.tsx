import { Plaza } from "@/components/Site";

export const head = { title: "Something broke · piazza" };

export default function ServerError() {
  return (
    <Plaza>
      <p className="eyebrow">500</p>
      <h1>The bell cracked</h1>
      <p className="lead">Something failed on our side while answering. Nothing you wrote was lost by reloading; try again in a moment.</p>
      <p>
        <a className="button" href="/app">
          Back to your workspaces
        </a>
      </p>
    </Plaza>
  );
}
