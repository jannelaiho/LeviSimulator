import { defineFeature } from "../features/context";
import { mountTitleStyles } from "./titleStyles";

export default defineFeature("titleStyles", {
  after: ["title", "profiles"],
  mount: (ctx) => mountTitleStyles(ctx.get("title").slot),
});
