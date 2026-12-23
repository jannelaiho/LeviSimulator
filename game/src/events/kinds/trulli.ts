import { season } from "../../season";
import { END_H, START_H } from "../../trulli/rules";
import { registerKind } from "./registry";

declare module "./registry" {
  interface RegisteredKinds {
    trulli: true;
  }
}

registerKind({
  kind: "trulli",
  hideBeaconWhenDone: true,
  plan: ({ P, add }) => {
    if (!season().easter) return;
    add("trulli", "🌿", "Easter witches", "at the village square", "a blessing with a willow twig (E): €2 or something to eat", P.santa, START_H, END_H, 40);
  },
});
