/**
 * Board app entry. Kept tiny on purpose: the framing check must run before any app
 * module is evaluated, so everything else is loaded with a dynamic import after it.
 */
import { framedBySameOrigin } from "../security/framing";

const root = document.getElementById("root")!;
if (framedBySameOrigin()) {
  // A web embed that navigated back to us: never run the board inside our own board.
  root.textContent = "This board can't open inside another board. Open it in its own tab.";
} else {
  import("./boot").then(
    ({ boot }) => boot(root),
    () => {
      root.textContent = "The board could not load. Reload the page to try again.";
    },
  );
}
