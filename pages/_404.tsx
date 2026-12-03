import { Plaza } from "@/components/Site";

export const head = { title: "Not on this square · piazza" };

export default function NotFound() {
  return (
    <Plaza>
      <p className="eyebrow">404</p>
      <h1>No such street</h1>
      <p className="lead">This address leads nowhere on the square. It may have been a room that closed, or a link somebody mistyped.</p>
      <p>
        <a className="button" href="/app">
          Back to your workspaces
        </a>
      </p>
    </Plaza>
  );
}
